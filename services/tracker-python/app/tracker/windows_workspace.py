"""Windows foreground-activity capture (Phase 1 spike).

Design doc: ``docs/plans/2026-08-17-windows-port-phase1-design.md``.

Capture layers:

1. ``GetForegroundWindow`` -> HWND, title, owning PID (pure ctypes, no
   third-party dependencies, mirroring the stdlib-only sidecar rule).
2. Process identity via ``QueryFullProcessImageNameW``.
3. UWP hosts (``ApplicationFrameHost.exe``): resolve the hosted app by walking
   child windows for a different-PID ``Windows.UI.Core.CoreWindow``, then read
   that process's AUMID via ``GetApplicationUserModelId``. The host executable
   must never become the recorded identity; unresolved hosts are marked
   explicitly (gate W1-G2).
4. Session honesty: a capture from a non-interactive session (session 0 /
   no desktop) reports ``frontmost_capture_source="unavailable"`` with a typed
   error instead of fabricating a snapshot (gate W1-G6).

Identity model under test (§4.2): ``bundle_id`` carries the AUMID for packaged
apps and the lowercased executable path otherwise, so downstream identity keys
(`app_identity_key`) stay unique without schema changes.

Allowlisted browser URLs are read from the focused window's top-level Document
ValuePattern through a resident UI Automation host. A fresh extension bridge
is considered only when it matches the same foreground Document. Windows
does not infer a foreground URL from a separate browser-history profile.

With the Content context setting on, bounded visible page clues are read from
that same just-validated Document and bound to this window's raw title.
"""

from __future__ import annotations

import ctypes
import os
import sys
import time
from dataclasses import dataclass, replace
from typing import Callable

from app.tracker.browser_automation import BrowserMetadata, normalize_domain, youtube_ids
from app.tracker.browser_content import content_excluded_url, normalize_context
from app.tracker.browser_description import MAX_DESCRIPTION_UTF16, clip_description
from app.tracker.browser_content_policy import policy_snapshot
from app.text_safety import replace_lone_surrogates, without_nul_window_title
from app.tracker.capture_contract import (
    WINDOWS_INPUT_DESKTOP_ELSEWHERE, WINDOWS_SESSION_LOCKED, Snapshot, utc_now_iso,
)
from app.tracker.adaptive_context import AdaptiveContextCaptureInput, adaptive_content_context_for_capture
from app.tracker.windows_app_names import exe_display_name, is_windows_browser_app
from app.tracker.windows_browser_uia import WindowsBrowserCluesResult, WindowsBrowserUiaResult
from app.tracker.windows_browser_capture import (
    _URL_SAMPLE_BUDGET_SECONDS,
    read_browser_clues_with_budget,
    read_browser_url_with_budget,
    read_public_description_with_budget,
)
from app.tracker.windows_browser_bridge import read_browser_bridge_metadata


_APPLICATION_FRAME_HOST = "applicationframehost.exe"
_APPLICATION_FRAME_WINDOW_CLASS = "ApplicationFrameWindow"
_CORE_WINDOW_CLASS = "Windows.UI.Core.CoreWindow"
_TITLE_MAX = 512
_AUMID_MAX = 1024
_PATH_MAX = 32767

_PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
_APPMODEL_ERROR_NO_APPLICATION = 15703
_WTS_SESSION_INFO_EX = 25
_WTS_SESSIONSTATE_LOCK = 0
_NO_FOREGROUND_WINDOW = "GetForegroundWindow returned no window."
_HUNG_WINDOW_UNRESOLVED = "The app behind a not-responding window could not be found."
_WINDOW_WITHOUT_PROCESS = "The foreground window has no owning process."
# Why the latest foreground read found no window; the sampling thread is its only user.
_missing_window_error = _NO_FOREGROUND_WINDOW
_GHOST_WINDOW_CLASS = "Ghost"
_UOI_IO = 6
_SYSTEM_PROCESS_ID_INFORMATION = 88
_CONSENT_PROMPT = "\\system32\\consent.exe"
# Windows' own surfaces also refuse a handle. They are not apps a person opens.
_WINDOWS_SURFACES = ("\\system32\\csrss.exe", "\\system32\\dwm.exe", "\\system32\\winlogon.exe")
# Windows' own permission question ("Let this app ...?"). It shades the whole
# desktop, and no app receives a click or a key until it is answered.
_PERMISSION_PROMPT_CLASS = "Shell_SystemDialog"
_PERMISSION_PROMPT_HOST = "\\system32\\pickerhost.exe"
_DWMWA_CLOAKED = 14
_LIVE_UIA_CONFIDENCE = 0.8
# The Windows port's steady-state capture budget is 1.5s. A longer retry
# could credit the first window's elapsed tracking interval to a new app.
_FOREGROUND_RETRY_BUDGET_SECONDS = 1.5
# Leave room for the final HWND/PID/title check inside the same whole-capture
# budget. Identity capture itself still has the original 1.5s acceptance gate.
_FOREGROUND_CHECK_RESERVE_SECONDS = 0.05
# Edge labels its private windows in the window title. Chrome, Brave and
# Opera do not; the UIA host refuses their clues by the parenthesized mode
# label on the browser root view (any measured UI language) or the profile
# button's name.
_EDGE_PRIVATE_TITLE_LABEL = "[InPrivate]"
_EDGE_PRIVATE_TITLE_SUFFIXES = (
    f" - {_EDGE_PRIVATE_TITLE_LABEL} - Microsoft Edge",
    f" - {_EDGE_PRIVATE_TITLE_LABEL} - Microsoft\u200b Edge",
)
# Leave time after the optional description lookup for the caller's checks.
_DESCRIPTION_RESERVE_SECONDS = 0.03
_CLUE_BUDGET_UTF16 = 240


def _utf16_length(value: str) -> int:
    return len(value.encode("utf-16-le")) // 2


@dataclass(frozen=True)
class ForegroundWindow:
    hwnd: int
    title: str | None
    pid: int
    has_edge_private_label: bool = False


@dataclass(frozen=True)
class ProcessIdentity:
    exe_path: str | None
    exe_name: str | None
    aumid: str | None
    # The process refused access, so only its app name is kept, not its title or page.
    access_denied: bool = False


class _WtsSessionInfoPrefix(ctypes.Structure):
    _fields_ = [("session_id", ctypes.c_uint32), ("state", ctypes.c_int32), ("flags", ctypes.c_int32)]


class _WtsSessionInfoData(ctypes.Union):
    # The omitted portion of WTSINFOEX_LEVEL1_W contains LARGE_INTEGERs.
    _fields_ = [("session", _WtsSessionInfoPrefix), ("alignment", ctypes.c_int64)]


class _WtsSessionInfoEx(ctypes.Structure):
    _fields_ = [("level", ctypes.c_uint32), ("data", _WtsSessionInfoData)]


def _session_is_locked(session_id: int) -> bool:
    """Use the native lock flag for this session. An unknown state remains a normal foreground probe."""
    try:
        wts = ctypes.windll.wtsapi32
        query = wts.WTSQuerySessionInformationW
        query.argtypes = (ctypes.c_void_p, ctypes.c_uint32, ctypes.c_int,
                          ctypes.POINTER(ctypes.c_void_p), ctypes.POINTER(ctypes.c_uint32))
        query.restype = ctypes.c_int
        wts.WTSFreeMemory.argtypes = (ctypes.c_void_p,)
        wts.WTSFreeMemory.restype = None
        buffer, size = ctypes.c_void_p(), ctypes.c_uint32()
        if not query(None, session_id, _WTS_SESSION_INFO_EX, ctypes.byref(buffer), ctypes.byref(size)):
            return False
        if not buffer.value:
            return False
        try:
            if size.value < ctypes.sizeof(_WtsSessionInfoEx):
                return False
            info = ctypes.cast(buffer, ctypes.POINTER(_WtsSessionInfoEx)).contents
            return (info.level == 1 and info.data.session.session_id == session_id
                    and info.data.session.flags == _WTS_SESSIONSTATE_LOCK)
        finally:
            wts.WTSFreeMemory(buffer)
    except (AttributeError, OSError):
        return False


def _input_is_on_another_desktop() -> bool:
    """True only when Windows confirms this desktop is not receiving input."""
    try:
        user32, kernel32 = ctypes.windll.user32, ctypes.windll.kernel32
        user32.GetThreadDesktop.argtypes = (ctypes.c_uint32,)
        user32.GetThreadDesktop.restype = ctypes.c_void_p
        query = user32.GetUserObjectInformationW
        query.argtypes = (ctypes.c_void_p, ctypes.c_int, ctypes.c_void_p,
                          ctypes.c_uint32, ctypes.POINTER(ctypes.c_uint32))
        query.restype = ctypes.c_int
        desktop = user32.GetThreadDesktop(kernel32.GetCurrentThreadId())
        receives_input, size = ctypes.c_int(1), ctypes.c_uint32()
        if not desktop or not query(desktop, _UOI_IO, ctypes.byref(receives_input),
                                    ctypes.sizeof(receives_input), ctypes.byref(size)):
            return False
        return size.value == ctypes.sizeof(receives_input) and receives_input.value == 0
    except (AttributeError, OSError):
        return False


def _permission_prompt_covers_desktop() -> bool:
    """True only when a Windows permission prompt is on screen on this desktop.

    A click on its shade leaves no foreground window at all. The shade covers
    every virtual desktop. A hidden or cloaked prompt is not on screen.
    """
    try:
        user32, dwmapi = ctypes.windll.user32, ctypes.windll.dwmapi
        find = user32.FindWindowExW
        find.argtypes = (ctypes.c_void_p, ctypes.c_void_p, ctypes.c_wchar_p, ctypes.c_wchar_p)
        find.restype = ctypes.c_void_p
        user32.IsWindowVisible.argtypes = (ctypes.c_void_p,)
        user32.GetWindowThreadProcessId.argtypes = (ctypes.c_void_p, ctypes.POINTER(ctypes.c_ulong))
        cloak = dwmapi.DwmGetWindowAttribute
        cloak.argtypes = (ctypes.c_void_p, ctypes.c_uint32, ctypes.c_void_p, ctypes.c_uint32)
        cloak.restype = ctypes.c_int32
        hwnd = find(None, None, _PERMISSION_PROMPT_CLASS, None)
        if not hwnd or not user32.IsWindowVisible(hwnd):
            return False
        cloaked = ctypes.c_uint32(1)
        if cloak(hwnd, _DWMWA_CLOAKED, ctypes.byref(cloaked), ctypes.sizeof(cloaked)) != 0 or cloaked.value:
            return False
        pid = ctypes.c_ulong()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        return (read_process_exe_path(pid.value) or "").lower().endswith(_PERMISSION_PROMPT_HOST)
    except (AttributeError, OSError):
        return False


def _user32() -> ctypes.WinDLL:  # pragma: no cover - trivial accessor
    return ctypes.windll.user32


def _kernel32() -> ctypes.WinDLL:  # pragma: no cover - trivial accessor
    return ctypes.windll.kernel32


def is_windows() -> bool:
    return sys.platform == "win32"


def process_session_id(pid: int | None = None) -> int | None:
    """Session id of ``pid`` (default: this process). ``None`` when unknown."""
    if not is_windows():  # pragma: no cover - exercised on Windows only
        return None
    kernel32 = _kernel32()
    if pid is None:
        pid = kernel32.GetCurrentProcessId()
    session = ctypes.c_ulong()
    if not kernel32.ProcessIdToSessionId(ctypes.c_ulong(pid), ctypes.byref(session)):
        return None
    return session.value


def read_foreground_window() -> ForegroundWindow | None:  # pragma: no cover - Win32 boundary
    global _missing_window_error
    user32 = _user32()
    hwnd = user32.GetForegroundWindow()
    _missing_window_error = _NO_FOREGROUND_WINDOW
    if not hwnd:
        return None
    if _window_class_name(user32, hwnd) == _GHOST_WINDOW_CLASS:
        _missing_window_error = _HUNG_WINDOW_UNRESOLVED
        return _read_not_responding_window(user32, hwnd)
    buffer = ctypes.create_unicode_buffer(_TITLE_MAX)
    length = user32.GetWindowTextW(hwnd, buffer, _TITLE_MAX)
    title = buffer.value if length > 0 else None
    pid = ctypes.c_ulong()
    user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    if pid.value == 0:
        _missing_window_error = _WINDOW_WITHOUT_PROCESS
        return None
    return ForegroundWindow(hwnd=int(hwnd), title=title, pid=pid.value)


def _read_not_responding_window(user32: ctypes.WinDLL, ghost: int) -> ForegroundWindow | None:
    """The app behind the "(Not Responding)" stand-in Windows draws for it.

    The stand-in belongs to dwm.exe, so its own process is never the app.
    Never pass through the title. Retain only the presence of Edge's private
    label so it can suppress recording once the process identity is verified.
    """
    try:
        resolve = user32.HungWindowFromGhostWindow
    except AttributeError:
        return None
    resolve.argtypes = (ctypes.c_void_p,)
    resolve.restype = ctypes.c_void_p
    hwnd = resolve(ghost)
    if not hwnd:
        return None
    pid = ctypes.c_ulong()
    user32.GetWindowThreadProcessId(ctypes.c_void_p(hwnd), ctypes.byref(pid))
    if pid.value == 0:
        return None
    buffer = ctypes.create_unicode_buffer(_TITLE_MAX)
    user32.GetWindowTextW(ctypes.c_void_p(hwnd), buffer, _TITLE_MAX)
    return ForegroundWindow(hwnd=int(hwnd), title=None, pid=pid.value,
                            has_edge_private_label=buffer.value.endswith(_EDGE_PRIVATE_TITLE_SUFFIXES))


class _UnicodeString(ctypes.Structure):
    _fields_ = [("length", ctypes.c_uint16), ("maximum_length", ctypes.c_uint16),
                ("buffer", ctypes.c_void_p)]


class _SystemProcessIdInformation(ctypes.Structure):
    _fields_ = [("process_id", ctypes.c_void_p), ("image_name", _UnicodeString)]


def dos_path_from_device_path(path: str, drives: dict[str, str]) -> str | None:
    """Map ``\\Device\\HarddiskVolume3\\...`` to its drive letter, or None."""
    for device, drive in drives.items():
        if device and path.lower().startswith(device.lower() + "\\"):
            return drive + path[len(device):]
    return None


def protected_app_path(device_path: str, drives: dict[str, str]) -> str | None:
    path = dos_path_from_device_path(device_path, drives)
    return None if path and path.lower().endswith(_WINDOWS_SURFACES) else path


def _device_drives() -> dict[str, str]:  # pragma: no cover - Win32 boundary
    kernel32 = _kernel32()
    drives: dict[str, str] = {}
    mask = kernel32.GetLogicalDrives()
    for index in range(26):
        if mask & (1 << index):
            drive = f"{chr(65 + index)}:"
            buffer = ctypes.create_unicode_buffer(1024)
            if kernel32.QueryDosDeviceW(drive, buffer, len(buffer)):
                drives[buffer.value] = drive
    return drives


def _read_protected_process_exe_path(pid: int) -> str | None:  # pragma: no cover - Win32 boundary
    """Executable path of a process that refuses even a limited query handle.

    Games with anti-cheat and apps running as another user deny OpenProcess.
    Windows still names their image by process id, with no handle or privilege.
    """
    try:
        query = ctypes.windll.ntdll.NtQuerySystemInformation
        query.argtypes = (ctypes.c_int, ctypes.c_void_p, ctypes.c_uint32, ctypes.c_void_p)
        query.restype = ctypes.c_int32
        buffer = ctypes.create_unicode_buffer(_PATH_MAX)
        info = _SystemProcessIdInformation(
            pid, _UnicodeString(0, ctypes.sizeof(buffer) - 2, ctypes.addressof(buffer)))
        if query(_SYSTEM_PROCESS_ID_INFORMATION, ctypes.byref(info), ctypes.sizeof(info), None) != 0:
            return None
        return protected_app_path(buffer.value, _device_drives())
    except (AttributeError, OSError):
        return None


def read_process_exe_path(pid: int) -> str | None:  # pragma: no cover - Win32 boundary
    kernel32 = _kernel32()
    handle = kernel32.OpenProcess(_PROCESS_QUERY_LIMITED_INFORMATION, False, ctypes.c_ulong(pid))
    if not handle:
        return None
    try:
        size = ctypes.c_ulong(_PATH_MAX)
        buffer = ctypes.create_unicode_buffer(_PATH_MAX)
        if kernel32.QueryFullProcessImageNameW(handle, 0, buffer, ctypes.byref(size)):
            return buffer.value or None
        return None
    finally:
        kernel32.CloseHandle(handle)


def read_process_aumid(pid: int) -> str | None:  # pragma: no cover - Win32 boundary
    """AUMID for a packaged (UWP/MSIX) process; ``None`` for classic Win32."""
    kernel32 = _kernel32()
    handle = kernel32.OpenProcess(_PROCESS_QUERY_LIMITED_INFORMATION, False, ctypes.c_ulong(pid))
    if not handle:
        return None
    try:
        length = ctypes.c_uint32(_AUMID_MAX)
        buffer = ctypes.create_unicode_buffer(_AUMID_MAX)
        result = kernel32.GetApplicationUserModelId(handle, ctypes.byref(length), buffer)
        if result == 0:
            return buffer.value or None
        if result == _APPMODEL_ERROR_NO_APPLICATION:
            return None
        return None
    finally:
        kernel32.CloseHandle(handle)


def _window_class_name(user32: ctypes.WinDLL, hwnd: int) -> str:  # pragma: no cover
    buffer = ctypes.create_unicode_buffer(256)
    user32.GetClassNameW(hwnd, buffer, 256)
    return buffer.value


def resolve_uwp_hosted_pid(frame_hwnd: int, host_pid: int) -> int | None:  # pragma: no cover
    """PID of the app hosted inside an ApplicationFrameHost frame window.

    The hosted app parents a ``Windows.UI.Core.CoreWindow`` under the frame
    window, owned by a different process than the host.
    """
    user32 = _user32()
    found: list[int] = []

    callback_type = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)

    def on_child(child_hwnd: ctypes.c_void_p, _lparam: ctypes.c_void_p) -> bool:
        child = int(ctypes.cast(child_hwnd, ctypes.c_void_p).value or 0)
        if not child:
            return True
        if _window_class_name(user32, child) != _CORE_WINDOW_CLASS:
            return True
        child_pid = ctypes.c_ulong()
        user32.GetWindowThreadProcessId(child, ctypes.byref(child_pid))
        if child_pid.value and child_pid.value != host_pid:
            found.append(child_pid.value)
            return False
        return True

    user32.EnumChildWindows(frame_hwnd, callback_type(on_child), None)
    return found[0] if found else None


def identity_key_for(exe_path: str | None, aumid: str | None) -> str | None:
    """Stable identity carried in the Snapshot ``bundle_id`` field (§4.2)."""
    if aumid:
        return aumid
    if exe_path:
        return exe_path.lower()
    return None


def aumid_display_name(aumid: str) -> str | None:
    """Best-effort readable name from an AUMID (``PackageFamily!AppId``)."""
    package_family, _, app_id = aumid.partition("!")
    package_name = package_family.split("_", 1)[0]
    label = package_name.rsplit(".", 1)[-1] if package_name else None
    if label and label.lower() not in {"app", app_id.lower()}:
        return label
    return app_id or label or None


def build_snapshot(
    window: ForegroundWindow | None,
    identity: ProcessIdentity | None,
    observed_at: str | None = None,
    capture_error: str | None = None,
) -> Snapshot:
    """Assemble the shared Snapshot shape from Windows capture results.

    Pure function so unit tests cover the mapping rules on any platform.
    """
    observed = observed_at or utc_now_iso()
    # A window title (or even an executable basename) cannot identify the
    # owning app when both stable process identifiers are unreadable. Treat it
    # as a failed capture so callers do not show it as live foreground work.
    if (
        window is None
        or identity is None
        or identity_key_for(identity.exe_path, identity.aumid) is None
    ):
        return Snapshot(
            observed_at=observed,
            app_name="Unavailable",
            bundle_id=None,
            window_title=None,
            source="unknown",
            frontmost_capture_source="unavailable",
            frontmost_capture_error=capture_error or (
                "Foreground process identity unavailable."
                if window is not None else "No foreground window available."
            ),
        )

    app_name = None
    if identity.aumid:
        app_name = aumid_display_name(identity.aumid)
    if not app_name:
        app_name = exe_display_name(identity.exe_path) or identity.exe_name
    if not app_name:
        app_name = "Unavailable"

    # GetWindowTextW truncates at _TITLE_MAX UTF-16 units and can split an emoji.
    raw_title = None if identity.access_denied else window.title
    window_title = replace_lone_surrogates(raw_title or "").strip() or None
    has_edge_private_label = window.has_edge_private_label or (
        identity.access_denied
        and (without_nul_window_title(window.title) or "").endswith(_EDGE_PRIVATE_TITLE_SUFFIXES)
    )
    bundle_id = identity_key_for(identity.exe_path, identity.aumid)
    return Snapshot(
        observed_at=observed,
        app_name=app_name,
        bundle_id=bundle_id,
        window_title=window_title,
        private_window=True if (
            has_edge_private_label and app_name == "Microsoft Edge"
            and exe_display_name(bundle_id) == "Microsoft Edge"
        ) else None,
        source="win32-foreground" if window_title else "win32-foreground-untitled",
        capture_confidence=1.0,
        # Name the mechanism that actually produced this read. Reporting a
        # macOS value here made Windows captures indistinguishable from
        # AppleScript reads in diagnostics, which is the kind of quiet
        # falsehood that survives into support tickets.
        frontmost_capture_source=(
            "uwp-frame-host" if identity.aumid else "win32-foreground"
        ),
        frontmost_capture_error=capture_error,
    )


def _browser_metadata_from_live_uia(
    app_name: str,
    result: WindowsBrowserUiaResult,
) -> BrowserMetadata:
    if not result.url:
        return BrowserMetadata(
            browser_name=app_name,
            browser_automation_status="unavailable",
            browser_automation_error=result.error or "Windows UIA Document URL unavailable.",
        )
    video_id, playlist_id, is_shorts = youtube_ids(result.url)
    return BrowserMetadata(
        browser_name=app_name,
        site_domain=normalize_domain(result.url),
        site_url=result.url,
        youtube_video_id=video_id,
        youtube_playlist_id=playlist_id,
        youtube_is_shorts=is_shorts,
        match_state="windows-uia-document",
        browser_automation_status="granted",
    )


def enrich_browser_snapshot(
    snapshot: Snapshot,
    hwnd: int,
    live_reader: Callable[[int, str | None], WindowsBrowserUiaResult] | None = None,
    bridge_reader: Callable[[str, str | None], BrowserMetadata | None] = read_browser_bridge_metadata,
    *,
    url_timeout_seconds: float = _URL_SAMPLE_BUDGET_SECONDS,
    app_name_only: bool = False,
) -> Snapshot:
    """Use a bridge URL only when it matches this foreground window's Document.

    ``app_name_only`` keeps the private-window signal but never the page.
    """
    # Every named Windows browser gets browser_name even when its UIA URL is
    # unavailable, so an automatic close refuses its tab instead of treating
    # the whole browser as an app.
    if not is_windows_browser_app(snapshot.app_name):
        return snapshot

    # Explicit provider injections keep their two-argument contract. Production
    # reads additionally obey the foreground observation's remaining budget.
    live_result = (
        live_reader(hwnd, snapshot.app_name) if live_reader is not None else
        read_browser_url_with_budget(hwnd, snapshot.app_name, timeout_seconds=url_timeout_seconds)
    )
    if app_name_only:
        live_result = replace(live_result, url=None)
    # Keep the URL reader's confirmed private signal for every browser. The
    # title fallback is only Edge's measured trailing mode label, on an Edge
    # process; ordinary page titles in any browser can mention "[InPrivate]".
    title_for_privacy = without_nul_window_title(snapshot.window_title)
    if live_result.privacy_state == "private" or (
        snapshot.app_name == "Microsoft Edge"
        and exe_display_name(snapshot.bundle_id) == "Microsoft Edge"
        and title_for_privacy
        and title_for_privacy.endswith(_EDGE_PRIVATE_TITLE_SUFFIXES)
    ):
        snapshot.private_window = True
    live = _browser_metadata_from_live_uia(snapshot.app_name, live_result)
    # Opera's measured Document provides its own HWND-local URL. The v1
    # Chromium bridge has no Opera product/HWND binding, so even a same-URL
    # message cannot add trustworthy information about this Opera window.
    bridge = None if app_name_only or snapshot.app_name == "Opera" else bridge_reader(snapshot.app_name, live_result.url)
    # Keep this guard at the caller as well: injected readers and future bridge
    # versions must not bypass the exact HWND-local foreground proof.
    if bridge is not None and bridge.site_url != live_result.url:
        bridge = None
    # A v1 bridge message has no HWND, PID, or product identity. Even after its
    # URL matches this window, another tab at the same URL could supply a
    # different title or other dynamic page data. Derive all page fields from
    # the HWND-local Document; the bridge is only an exact-URL corroboration.
    # Even a normal browser can have multiple pages with the same title. A
    # recent normal-history entry is not proof of this foreground HWND's page,
    # and a failed UIA read cannot reliably distinguish private windows. Keep
    # browser app time and the diagnostic without guessing a site.

    snapshot.browser_name = snapshot.app_name
    snapshot.site_domain = live.site_domain
    snapshot.site_title = live.site_title
    snapshot.site_url = live.site_url
    snapshot.youtube_video_id = live.youtube_video_id
    snapshot.youtube_playlist_id = live.youtube_playlist_id
    snapshot.youtube_is_shorts = live.youtube_is_shorts
    snapshot.site_source = "windows-uia-document" if live.site_url else None
    # An exact URL match is not proof that the v1 bridge sender is this HWND.
    # Its source, confidence, and diagnostics must not replace the live read.
    if live.site_url:
        snapshot.capture_confidence = _LIVE_UIA_CONFIDENCE
    snapshot.browser_automation_status = live.browser_automation_status
    snapshot.browser_automation_error = live.browser_automation_error
    return snapshot


def capture_windows_browser_content(
    snapshot: Snapshot,
    hwnd: int,
    *,
    timeout_seconds: float,
    clue_reader: Callable[[int, str | None, float], WindowsBrowserCluesResult] | None = None,
    describer: Callable[[str, float], str | None] | None = None,
) -> dict[str, object] | None:
    """Bounded visible page clues for this foreground window, or None.

    Only a Document URL read from this exact HWND qualifies; the host inspects
    that same Document once. The clues are bound to the raw window title,
    which must begin with the Document's own name, and are discarded when the
    Content context setting changes during the read. Unavailable optional
    context never affects tracking.

    As on macOS, admitted clues on an HTTPS page may also carry one anonymous
    public description (D) that shares the headings' 240-character budget.
    """
    window_title = snapshot.window_title
    if (os.environ.get("DRIFTY_BROWSER_CONTENT_CONTEXT") != "1" or timeout_seconds <= 0
            or snapshot.site_source != "windows-uia-document" or not snapshot.site_url
            or not window_title or _EDGE_PRIVATE_TITLE_LABEL in window_title
            or content_excluded_url(snapshot.site_url)):
        return None
    policy = policy_snapshot()
    if policy is None:
        return None
    started = time.monotonic()
    result = (
        clue_reader(hwnd, snapshot.app_name, timeout_seconds) if clue_reader is not None
        else read_browser_clues_with_budget(hwnd, snapshot.app_name, timeout_seconds)
    )
    if (result.error or not result.clues or result.url != snapshot.site_url or not result.title
            or not (window_title == result.title or window_title.startswith(result.title + " "))):
        return None
    clues = dict(result.clues)
    description_cap = min(MAX_DESCRIPTION_UTF16,
                          _CLUE_BUDGET_UTF16 - sum(_utf16_length(h) for h in clues.get("headings", [])))
    remaining = timeout_seconds - (time.monotonic() - started) - _DESCRIPTION_RESERVE_SECONDS
    if description_cap > 0 and snapshot.site_url.startswith("https://"):
        text = (describer(snapshot.site_url, remaining) if describer is not None
                else read_public_description_with_budget(snapshot.site_url, remaining))
        description = clip_description(text, description_cap) if isinstance(text, str) else ""
        if description:
            clues["description"] = description
    if policy_snapshot() != policy:
        return None
    return normalize_context({
        "version": 1, "collectedAt": snapshot.observed_at, "pageUrl": snapshot.site_url,
        "pageTitle": window_title, **clues,
    })


def resolve_identity(
    window: ForegroundWindow,
    read_exe_path: Callable[[int], str | None] | None = None,
    read_aumid: Callable[[int], str | None] | None = None,
    resolve_hosted_pid: Callable[[int, int], int | None] | None = None,
    read_window_class: Callable[[int], str] | None = None,
    read_protected_exe_path: Callable[[int], str | None] | None = None,
) -> tuple[ProcessIdentity, str | None]:
    """Resolve process identity, unwrapping UWP frame hosts.

    Returns the identity plus an optional diagnostic when a UWP host could not
    be unwrapped (gate W1-G2 requires the host never to pose as the app).
    """
    exe_reader = read_exe_path or read_process_exe_path
    aumid_reader = read_aumid or read_process_aumid
    hosted_resolver = resolve_hosted_pid or resolve_uwp_hosted_pid
    class_reader = read_window_class or (lambda hwnd: _window_class_name(_user32(), hwnd))

    exe_path = exe_reader(window.pid)
    access_denied = False
    if exe_path is None and (read_exe_path is None or read_protected_exe_path is not None):
        exe_path = (read_protected_exe_path or _read_protected_process_exe_path)(window.pid)
        access_denied = exe_path is not None
    exe_name = exe_display_name(exe_path)
    diagnostic = None

    # With the secure desktop turned off, the UAC prompt is an ordinary
    # foreground window. It is the same prompt, not an app the user opened.
    if exe_path and exe_path.lower().endswith(_CONSENT_PROMPT):
        return ProcessIdentity(None, None, None), WINDOWS_INPUT_DESKTOP_ELSEWHERE

    is_frame_host = bool(exe_path) and exe_path.replace("\\", "/").rsplit("/", 1)[-1].lower() == _APPLICATION_FRAME_HOST
    # The host executable itself can be temporarily unreadable even though
    # its foreground frame and the packaged child process remain accessible.
    # A class name alone is not an app identity: accept this fallback only
    # after the child supplies a packaged AUMID, never as the frame host.
    unreadable_frame_host = (
        exe_path is None and class_reader(window.hwnd) == _APPLICATION_FRAME_WINDOW_CLASS
    )
    if is_frame_host or unreadable_frame_host:
        hosted_pid = hosted_resolver(window.hwnd, window.pid)
        if hosted_pid:
            hosted_exe = exe_reader(hosted_pid)
            hosted_aumid = aumid_reader(hosted_pid)
            if hosted_aumid or (is_frame_host and hosted_exe):
                return (
                    ProcessIdentity(
                        exe_path=hosted_exe,
                        exe_name=exe_display_name(hosted_exe),
                        aumid=hosted_aumid,
                    ),
                    None,
                )
        # W1-G2: never report the frame host as the app identity.
        return (
            ProcessIdentity(exe_path=None, exe_name="unresolved-uwp", aumid=None),
            "ApplicationFrameHost child window did not resolve to a hosted app.",
        )

    aumid = aumid_reader(window.pid)
    return ProcessIdentity(
        exe_path=exe_path, exe_name=exe_name, aumid=aumid, access_denied=access_denied,
    ), diagnostic


def _foreground_change_kind(previous: ForegroundWindow, current: ForegroundWindow | None) -> str:
    """Describe a capture race without recording window titles or process IDs."""
    if current is None:
        return "missing"
    if current.hwnd != previous.hwnd:
        return "handle"
    if current.pid != previous.pid:
        return "process"
    if current.title != previous.title:
        return "title"
    return "unknown"


def current_snapshot() -> Snapshot:  # pragma: no cover - composed Win32 boundary
    observed = utc_now_iso()
    if not is_windows():
        return build_snapshot(None, None, observed, "windows_workspace requires Windows.")

    session = process_session_id()
    if session in (None, 0):
        return build_snapshot(
            None,
            None,
            observed,
            "Capture refused: Windows session is unknown or has no interactive desktop.",
        )
    if _session_is_locked(session):
        return build_snapshot(None, None, observed, WINDOWS_SESSION_LOCKED)
    snapshot = _read_interactive_snapshot(observed)
    # Foreground and browser reads can cross a lock transition.
    if _session_is_locked(session):
        return build_snapshot(None, None, observed, WINDOWS_SESSION_LOCKED)
    # Asked only when there was no window at all, so it never hides another failure.
    if snapshot.frontmost_capture_error == _NO_FOREGROUND_WINDOW and _input_is_on_another_desktop():
        return build_snapshot(None, None, observed, WINDOWS_INPUT_DESKTOP_ELSEWHERE)
    if snapshot.frontmost_capture_error == _NO_FOREGROUND_WINDOW:
        snapshot.frontmost_capture_error = _missing_window_error
        # Like the UAC prompt: nothing else can be used, so nothing is missed.
        if _missing_window_error == _NO_FOREGROUND_WINDOW and _permission_prompt_covers_desktop():
            return build_snapshot(None, None, observed, WINDOWS_INPUT_DESKTOP_ELSEWHERE)
    return snapshot


def _read_interactive_snapshot(observed: str) -> Snapshot:
    # A tab switch or a new foreground window can race either process identity
    # or the slower browser URL read. Re-sample the *new* foreground once;
    # never reuse the first attempt's identity, title, or URL for that window.
    # URL reads have their own short, single-flight deadline. A late URL becomes
    # app-only context without stalling this observation; the remaining whole
    # capture budget still refuses slow identity capture or a delayed retry.
    capture_started = time.monotonic()
    for attempt in range(2):
        if attempt:
            if time.monotonic() - capture_started > _FOREGROUND_RETRY_BUDGET_SECONDS:
                return failed
            observed = utc_now_iso()
        window = read_foreground_window()
        if window is None:
            failed = build_snapshot(None, None, observed, _NO_FOREGROUND_WINDOW)
        else:
            identity, diagnostic = resolve_identity(window)
            identity_window = read_foreground_window()
            if identity_window != window:
                failed = build_snapshot(
                    None, None, observed,
                    f"Foreground window changed during identity capture ({_foreground_change_kind(window, identity_window)}).",
                )
            else:
                snapshot = build_snapshot(window, identity, observed, diagnostic)
                if snapshot.frontmost_capture_source == "unavailable":
                    failed = snapshot
                else:
                    remaining = _FOREGROUND_RETRY_BUDGET_SECONDS - (time.monotonic() - capture_started)
                    if remaining < 0:
                        return build_snapshot(None, None, observed, "Foreground capture exceeded time budget.")
                    enriched = enrich_browser_snapshot(
                        snapshot, window.hwnd,
                        url_timeout_seconds=min(
                            _URL_SAMPLE_BUDGET_SECONDS,
                            max(0.0, remaining - _FOREGROUND_CHECK_RESERVE_SECONDS),
                        ),
                        app_name_only=identity.access_denied,
                    )
                    # Optional page clues use only what is left of this capture's
                    # budget; the final foreground check below still covers them.
                    if os.environ.get("DRIFTY_BROWSER_CONTENT_CONTEXT") == "1" and enriched.site_url:
                        enriched.browser_content_context = capture_windows_browser_content(
                            enriched, window.hwnd,
                            timeout_seconds=(
                                _FOREGROUND_RETRY_BUDGET_SECONDS - (time.monotonic() - capture_started)
                                - _FOREGROUND_CHECK_RESERVE_SECONDS
                            ),
                        )
                    # URL/bridge reads may outlive the observation.
                    # Discard the whole candidate if its context changed.
                    enriched_window = read_foreground_window()
                    if enriched_window == window:
                        # Even a stable HWND/title cannot prove that its tab or
                        # content stayed put during a slow first UIA read. Do
                        # not credit that entire interval to a late result.
                        if time.monotonic() - capture_started > _FOREGROUND_RETRY_BUDGET_SECONDS:
                            return build_snapshot(
                                None, None, observed,
                                "Foreground capture exceeded time budget.",
                            )
                        # Derive bounded metadata only after the final HWND/PID/title
                        # freshness check. No body/UIA text or extra browser read.
                        enriched.window_title = without_nul_window_title(enriched.window_title)
                        enriched.adaptive_content_context = adaptive_content_context_for_capture(
                            AdaptiveContextCaptureInput(
                                observed_at=enriched.observed_at,
                                app_name=enriched.app_name,
                                bundle_id=enriched.bundle_id,
                                window_title=enriched.window_title,
                                browser_name=enriched.browser_name,
                                site_domain=enriched.site_domain,
                                site_title=enriched.site_title,
                                site_url=enriched.site_url,
                                allow_local_file_read=False,
                            )
                        )
                        return enriched
                    failed = build_snapshot(
                        None, None, observed,
                        f"Foreground window changed during browser capture ({_foreground_change_kind(window, enriched_window)}).",
                    )
        if attempt:
            return failed
    raise AssertionError("Foreground capture retry exhausted")
