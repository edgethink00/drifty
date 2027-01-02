"""Name the frontmost app from inside this process, without starting a helper.

Every other Mac read starts a process (the packaged helper, osascript,
lsappinfo). macOS refuses that once the user's process limit is reached, and
then the app in front could not be recorded at all.
"""
from __future__ import annotations

import ctypes
import sys
import threading
from collections.abc import Callable

READ_TIMEOUT_SECONDS = 1.0
_UTF8 = 0x08000100
_INT32 = 3
NativeFrontmost = tuple[str, "str | None", int]


class _LaunchServices:
    """The reads behind ``lsappinfo front`` and ``lsappinfo info``.

    ``NSWorkspace`` is not an option here: it only follows app switches on the
    main thread's run loop, and answers with an earlier app everywhere else.
    """

    _SESSION = -2  # The login session this process belongs to.

    def __init__(self) -> None:
        self._cf = cf = ctypes.CDLL("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
        self._ls = ls = ctypes.CDLL(
            "/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/LaunchServices")
        pointer = ctypes.c_void_p
        for library, name, arguments, result in (
            (cf, "CFRelease", [pointer], None),
            (cf, "CFGetTypeID", [pointer], ctypes.c_ulong),
            (cf, "CFStringGetTypeID", [], ctypes.c_ulong),
            (cf, "CFNumberGetTypeID", [], ctypes.c_ulong),
            (cf, "CFStringCreateWithCString", [pointer, ctypes.c_char_p, ctypes.c_uint32], pointer),
            (cf, "CFStringGetCString", [pointer, ctypes.c_char_p, ctypes.c_long, ctypes.c_uint32], ctypes.c_ubyte),
            (cf, "CFNumberGetValue", [pointer, ctypes.c_long, pointer], ctypes.c_ubyte),
            (ls, "_LSCopyFrontApplication", [ctypes.c_int32], pointer),
            (ls, "_LSCopyApplicationInformationItem", [ctypes.c_int32, pointer, pointer], pointer),
        ):
            function = getattr(library, name)
            function.argtypes, function.restype = arguments, result

    def _item(self, app: int, name: bytes) -> str | int | None:
        key = self._cf.CFStringCreateWithCString(None, name, _UTF8)
        if not key:
            return None
        value = self._ls._LSCopyApplicationInformationItem(self._SESSION, app, key)
        self._cf.CFRelease(key)
        if not value:
            return None
        try:
            kind = self._cf.CFGetTypeID(value)
            if kind == self._cf.CFNumberGetTypeID():
                number = ctypes.c_int32()
                return number.value if self._cf.CFNumberGetValue(value, _INT32, ctypes.byref(number)) else None
            buffer = ctypes.create_string_buffer(4096)
            if kind != self._cf.CFStringGetTypeID() or not self._cf.CFStringGetCString(value, buffer, len(buffer), _UTF8):
                return None
            return buffer.value.decode("utf-8", errors="replace").strip() or None
        finally:
            self._cf.CFRelease(value)

    def read(self) -> NativeFrontmost | None:
        app = self._ls._LSCopyFrontApplication(self._SESSION)
        if not app:
            return None
        try:
            # The executable name first, as the packaged helper reports it.
            path, label = self._item(app, b"CFBundleExecutablePath"), self._item(app, b"LSDisplayName")
            bundle, pid = self._item(app, b"CFBundleIdentifier"), self._item(app, b"pid")
        finally:
            self._cf.CFRelease(app)
        name = path.rsplit("/", 1)[-1] if isinstance(path, str) else label
        if not isinstance(name, str) or not name or not isinstance(pid, int) or pid <= 0:
            return None
        return name, bundle if isinstance(bundle, str) else None, pid


class NativeFrontmostReader:
    """Bound each read, so a system service that never answers cannot stop sampling."""

    def __init__(self, source: Callable[[], _LaunchServices] = _LaunchServices) -> None:
        self._source = source
        self._wanted = threading.Semaphore(0)
        self._lock = threading.Lock()
        self._thread: threading.Thread | None = None
        self._pending: _Read | None = None

    def read(self, timeout: float = READ_TIMEOUT_SECONDS) -> NativeFrontmost | None:
        with self._lock:
            # A read that is still stuck is not joined by a second one.
            if self._pending is not None:
                return None
            if self._thread is None:
                thread = threading.Thread(target=self._run, name="Drifty-Mac-Frontmost", daemon=True)
                try:
                    thread.start()
                except RuntimeError:
                    return None
                self._thread = thread
            request = self._pending = _Read()
        self._wanted.release()
        return request.result if request.done.wait(timeout) else None

    def _run(self) -> None:
        source = None
        while True:
            self._wanted.acquire()
            request = self._pending
            try:
                source = source or self._source()
                request.result = source.read()
            except (OSError, AttributeError, ValueError):
                pass
            finally:
                with self._lock:
                    self._pending = None
                request.done.set()


class _Read:
    def __init__(self) -> None:
        self.done = threading.Event()
        self.result: NativeFrontmost | None = None


_reader = NativeFrontmostReader()


def read_native_frontmost() -> NativeFrontmost | None:
    return _reader.read() if sys.platform == "darwin" else None
