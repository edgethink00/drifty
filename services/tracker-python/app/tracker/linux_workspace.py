"""Linux foreground-activity capture.

Two backends, chosen from the session environment:

1. Hyprland (Wayland): ``hyprctl -j activewindow`` while
   ``HYPRLAND_INSTANCE_SIGNATURE`` is set.
2. X11: the EWMH ``_NET_ACTIVE_WINDOW`` window read through libxcb (ctypes),
   while ``DISPLAY`` is set.

Anything else reports ``frontmost_capture_source="unavailable"`` with a typed
error instead of borrowing the macOS capture. libxcb and hyprctl are the only
boundaries: identity parsing, title decoding and snapshot assembly stay pure so
they are covered on any platform.
"""

from __future__ import annotations

import ctypes
import json
import os
import subprocess
import sys
from dataclasses import dataclass
from typing import Callable, Literal, Mapping

from app.text_safety import replace_lone_surrogates
from app.tracker.browser_automation import private_window_from_title
from app.tracker.capture_contract import Snapshot, utc_now_iso

HYPRCTL_TIMEOUT_SECONDS = 1.0
_X11_MAX_PROPERTY_WORDS = 1024

CaptureSource = Literal["hyprland", "x11-ewmh"]


@dataclass(frozen=True)
class LinuxWindow:
    """One foreground observation from a Linux backend."""

    app_name: str
    window_title: str | None
    pid: int | None
    source: CaptureSource


# Desktop-file style window classes of the browsers this repository names
# elsewhere. An unknown class stays an ordinary app instead of being guessed.
_LINUX_BROWSER_NAMES = {
    "firefox": "Firefox",
    "firefox-esr": "Firefox",
    "librewolf": "LibreWolf",
    "google-chrome": "Google Chrome",
    "com.google.chrome": "Google Chrome",
    "chromium": "Chromium",
    "org.chromium.chromium": "Chromium",
    "ungoogled-chromium": "Chromium",
    "brave": "Brave",
    "brave-browser": "Brave",
    "com.brave.browser": "Brave",
    "microsoft-edge": "Microsoft Edge",
    "com.microsoft.edge": "Microsoft Edge",
    "vivaldi": "Vivaldi",
    "com.vivaldi.vivaldi": "Vivaldi",
    "opera": "Opera",
    "com.opera.opera": "Opera",
    "zen": "Zen",
    "zen-browser": "Zen",
}
# Packages add these to the class of the same browser ("google-chrome-beta").
_BROWSER_CLASS_SUFFIXES = (
    "-stable", "-beta", "-unstable", "-dev", "-developer", "-canary", "-nightly", "-snapshot", "-browser",
)
# Only the Firefox family marks a private window in its Linux title. Chromium
# browsers title an incognito window like any other, so their titles are not
# kept until something else can tell the two apart.
_PRIVATE_LABELED_BROWSERS = frozenset({"Firefox", "LibreWolf", "Zen"})


def select_backend(env: Mapping[str, str] | None = None) -> Literal["hyprland", "x11", "unavailable"]:
    """Which capture backend this session supports, from its environment."""
    values = os.environ if env is None else env
    if values.get("HYPRLAND_INSTANCE_SIGNATURE"):
        return "hyprland"
    if values.get("DISPLAY"):
        return "x11"
    return "unavailable"


def browser_display_name(app_name: str | None) -> str | None:
    """The browser product name for a Linux window class, when it is one."""
    if not app_name:
        return None
    name = app_name.strip().casefold()
    for suffix in _BROWSER_CLASS_SUFFIXES:
        if name not in _LINUX_BROWSER_NAMES:
            name = name.removesuffix(suffix)
    return _LINUX_BROWSER_NAMES.get(name)


def process_name(pid: int | None) -> str | None:
    """The executable name of a process, from /proc; None when unreadable."""
    if not pid or pid <= 0:
        return None
    try:
        with open(f"/proc/{pid}/comm", encoding="utf-8", errors="replace") as handle:
            name = handle.read().strip()
    except OSError:
        return None
    return name or None


def parse_hyprland_activewindow(payload: object) -> LinuxWindow | None:
    """Map one `hyprctl -j activewindow` object onto the shared window shape."""
    if not isinstance(payload, dict):
        return None
    app_name = _clean_text(payload.get("class")) or _clean_text(payload.get("initialClass"))
    title = _clean_text(payload.get("title"))
    pid = payload.get("pid")
    if not isinstance(pid, int) or isinstance(pid, bool) or pid <= 0:
        pid = None
    if not app_name:
        app_name = process_name(pid)
    if not app_name:
        return None
    return LinuxWindow(app_name=app_name, window_title=title, pid=pid, source="hyprland")


def read_hyprland_window(
    run: Callable[..., subprocess.CompletedProcess[str]] = subprocess.run,
) -> tuple[LinuxWindow | None, str | None]:
    """Ask Hyprland for its active window; returns (window, capture error)."""
    try:
        result = run(
            ["hyprctl", "-j", "activewindow"],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            check=False,
            timeout=HYPRCTL_TIMEOUT_SECONDS,
        )
    except (OSError, subprocess.TimeoutExpired):
        return None, "hyprctl is unavailable for this Hyprland session."
    if result.returncode != 0:
        return None, f"hyprctl exited with {result.returncode}."
    try:
        payload = json.loads(result.stdout)
    except (TypeError, ValueError):
        return None, "hyprctl returned unreadable JSON."
    window = parse_hyprland_activewindow(payload)
    if window is None:
        return None, "Hyprland reported no readable active window."
    return window, None


def parse_wm_class(raw: bytes | None) -> str | None:
    """The stable class from WM_CLASS (instance\\0class\\0), not the instance."""
    if not raw:
        return None
    parts = [part.decode("utf-8", "replace").strip() for part in raw.split(b"\x00") if part.strip()]
    if not parts:
        return None
    return parts[1] if len(parts) > 1 else parts[0]


def parse_x11_text(raw: bytes | None) -> str | None:
    """Decode a NUL-terminated X11 text property."""
    if not raw:
        return None
    text = raw.rstrip(b"\x00").decode("utf-8", "replace").strip()
    return text or None


class _XcbCookie(ctypes.Structure):
    _fields_ = [("sequence", ctypes.c_uint)]


class _XcbScreenIterator(ctypes.Structure):
    _fields_ = [("data", ctypes.POINTER(ctypes.c_uint32)), ("rem", ctypes.c_int), ("index", ctypes.c_int)]


class _XcbAtomReply(ctypes.Structure):
    _fields_ = [("response_type", ctypes.c_uint8), ("pad", ctypes.c_uint8),
                ("sequence", ctypes.c_uint16), ("length", ctypes.c_uint32), ("atom", ctypes.c_uint32)]


class _XcbPropertyReply(ctypes.Structure):
    _fields_ = [("response_type", ctypes.c_uint8), ("format", ctypes.c_uint8),
                ("sequence", ctypes.c_uint16), ("length", ctypes.c_uint32)]


class _X11Display:
    """Read checked X11 replies so a disappearing window cannot kill the tracker."""

    def __init__(self) -> None:
        xcb = ctypes.CDLL("libxcb.so.1")

        def bind(name, result, *args):
            function = getattr(xcb, f"xcb_{name}")
            function.argtypes = args
            function.restype = result
            return function

        ptr, u32 = ctypes.c_void_p, ctypes.c_uint32
        self._disconnect = bind("disconnect", None, ptr)
        connect = bind("connect", ptr, ctypes.c_char_p, ctypes.POINTER(ctypes.c_int))
        has_error = bind("connection_has_error", ctypes.c_int, ptr)
        get_setup = bind("get_setup", ptr, ptr)
        screens = bind("setup_roots_iterator", _XcbScreenIterator, ptr)
        next_screen = bind("screen_next", None, ctypes.POINTER(_XcbScreenIterator))
        error_ptr = ctypes.POINTER(ptr)
        self._intern = bind("intern_atom", _XcbCookie, ptr, ctypes.c_uint8, ctypes.c_uint16, ctypes.c_char_p)
        self._intern_reply = bind("intern_atom_reply", ctypes.POINTER(_XcbAtomReply), ptr, _XcbCookie, error_ptr)
        self._get = bind("get_property", _XcbCookie, ptr, ctypes.c_uint8, u32, u32, u32, u32, u32)
        self._get_reply = bind("get_property_reply", ctypes.POINTER(_XcbPropertyReply), ptr, _XcbCookie, error_ptr)
        self._value = bind("get_property_value", ptr, ctypes.POINTER(_XcbPropertyReply))
        self._value_length = bind("get_property_value_length", ctypes.c_int, ctypes.POINTER(_XcbPropertyReply))
        self._free = ctypes.CDLL(None).free
        self._free.argtypes = (ptr,)
        self._free.restype = None

        screen_number = ctypes.c_int()
        self.display = connect(None, ctypes.byref(screen_number))
        try:
            if not self.display or has_error(self.display):
                raise OSError("xcb_connect failed")
            screen = screens(get_setup(self.display))
            for _ in range(screen_number.value):
                if screen.rem < 2:
                    raise OSError("X11 screen is unavailable")
                next_screen(ctypes.byref(screen))
            if not screen.rem or not screen.data:
                raise OSError("X11 screen is unavailable")
            self.root = screen.data[0]  # xcb_screen_t starts with its root window ID.
        except OSError:
            self.close()
            raise

    def _atom(self, name: str) -> int:
        encoded = name.encode("ascii")
        error = ctypes.c_void_p()
        cookie = self._intern(self.display, 1, len(encoded), encoded)  # only_if_exists
        reply = self._intern_reply(self.display, cookie, ctypes.byref(error))
        try:
            return reply.contents.atom if reply and not error.value else 0
        finally:
            self._free(reply)
            self._free(error)

    def _property(self, window: int, name: str, words: int, expected_format: int) -> bytes:
        atom = self._atom(name)
        if not atom:
            return b""
        error = ctypes.c_void_p()
        cookie = self._get(self.display, 0, window, atom, 0, 0, words)
        reply = self._get_reply(self.display, cookie, ctypes.byref(error))
        try:
            if not reply or error.value or reply.contents.format != expected_format:
                return b""
            size = self._value_length(reply)
            return ctypes.string_at(self._value(reply), min(size, words * 4)) if size > 0 else b""
        finally:
            self._free(reply)
            self._free(error)

    def text(self, window: int, name: str) -> bytes | None:
        return self._property(window, name, _X11_MAX_PROPERTY_WORDS, 8) or None

    def cardinals(self, window: int, name: str, count: int = 1) -> list[int]:
        data = self._property(window, name, count, 32)
        return [int.from_bytes(data[i:i+4], sys.byteorder) for i in range(0, len(data) - 3, 4)]

    def close(self) -> None:
        if self.display:
            self._disconnect(self.display)
            self.display = None


def read_x11_window(display: _X11Display | None = None) -> tuple[LinuxWindow | None, str | None]:
    """Read the EWMH active window; returns (window, capture error)."""
    owned = display is None
    if display is None:
        try:
            display = _X11Display()
        except (OSError, AttributeError):
            return None, "The X11 display is unavailable."
    try:
        active = display.cardinals(display.root, "_NET_ACTIVE_WINDOW")
        if not active or active[0] == 0:
            return None, "The window manager reports no active window."
        window_id = active[0]
        app_name = parse_wm_class(display.text(window_id, "WM_CLASS"))
        pids = display.cardinals(window_id, "_NET_WM_PID")
        pid = pids[0] if pids and pids[0] > 0 else None
        if not app_name:
            app_name = process_name(pid)
        title = parse_x11_text(display.text(window_id, "_NET_WM_NAME"))
        if not app_name:
            return None, "The active X11 window has no readable app identity."
        return LinuxWindow(app_name=app_name, window_title=title, pid=pid, source="x11-ewmh"), None
    finally:
        if owned and display is not None:
            display.close()


def build_snapshot(
    window: LinuxWindow | None,
    observed_at: str | None = None,
    capture_error: str | None = None,
) -> Snapshot:
    """Assemble the shared Snapshot shape from Linux capture results."""
    observed = observed_at or utc_now_iso()
    if window is None:
        return Snapshot(
            observed_at=observed,
            app_name="Unavailable",
            bundle_id=None,
            window_title=None,
            source="unknown",
            frontmost_capture_source="unavailable",
            frontmost_capture_error=capture_error or "No Linux foreground capture is available.",
        )
    browser = browser_display_name(window.app_name)
    title_kept = browser is None or browser in _PRIVATE_LABELED_BROWSERS
    return Snapshot(
        observed_at=observed,
        app_name=window.app_name,
        bundle_id=None,
        window_title=window.window_title if title_kept else None,
        source=window.source,
        frontmost_capture_source=window.source,
        browser_name=browser,
        private_window=private_window_from_title(browser, window.window_title),
        browser_automation_status="unavailable" if browser else "not_applicable",
        browser_automation_error="Browser page context is not captured on Linux yet." if browser else None,
    )


def current_snapshot(include_system_transient: bool = True) -> Snapshot:
    """The foreground snapshot for this Linux session.

    ``include_system_transient`` is accepted for dispatcher parity; Linux
    backends do not report macOS-style transient system UI.
    """
    del include_system_transient
    observed_at = utc_now_iso()
    backend = select_backend()
    if backend == "hyprland":
        window, error = read_hyprland_window()
        return build_snapshot(window, observed_at, error)
    if backend == "x11":
        window, error = read_x11_window()
        return build_snapshot(window, observed_at, error)
    return build_snapshot(None, observed_at, "No Hyprland or X11 session detected.")


def _clean_text(value: object) -> str | None:
    if not isinstance(value, str):
        return None
    text = replace_lone_surrogates(value).strip()
    return text or None
