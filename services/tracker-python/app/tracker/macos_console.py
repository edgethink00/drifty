"""Tell whether the person at the Mac is using this login session.

After fast user switching, or at the login window, this session keeps running
without the screen. The hardware input clock is shared by every session, so it
then reports another person's typing as ours. Only this session's own clock
can show that someone still uses it, as over Screen Sharing with its own
virtual display.
"""
from __future__ import annotations

import ctypes
import math
import sys
import time
from collections.abc import Callable
from dataclasses import dataclass

_COMBINED_SESSION_STATE = 0
_ANY_INPUT_EVENT_TYPE = 0xFFFFFFFF
_CF_UTF8 = 0x08000100
# The click that starts the switch can land just as the switch is noticed.
_SWITCH_TOLERANCE_SECONDS = 1.0

# (session owns the screen or None when unknown, seconds since its own input)
SessionReading = tuple["bool | None", float]


@dataclass(frozen=True)
class ConsoleSample:
    off_console: bool = False
    in_use: bool = True
    idle_seconds: float | None = None


class ConsoleSession:
    def __init__(self, read: Callable[[], SessionReading] | None) -> None:
        self._read = read
        self._left_at: float | None = None

    def sample(self, now: float | None = None) -> ConsoleSample:
        try:
            on_console, age = self._read() if self._read is not None else (None, math.nan)
        except Exception:
            on_console, age = None, math.nan
        if on_console is not False:
            # An unknown session keeps the previous behavior.
            self._left_at = None
            return ConsoleSample()
        now = time.monotonic() if now is None else now
        if self._left_at is None:
            self._left_at = now
        # Input from before the switch says nothing about the time after it.
        in_use = math.isfinite(age) and 0 <= age < now - self._left_at - _SWITCH_TOLERANCE_SECONDS
        return ConsoleSample(True, in_use, age if in_use else None)


def _make_reader() -> Callable[[], SessionReading] | None:
    if sys.platform != "darwin":
        return None
    try:
        cg = ctypes.CDLL("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics")
        cf = ctypes.CDLL("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
        for function, args, result in (
            (cg.CGSessionCopyCurrentDictionary, [], ctypes.c_void_p),
            (cg.CGEventSourceSecondsSinceLastEventType, [ctypes.c_int, ctypes.c_uint32], ctypes.c_double),
            (cf.CFStringCreateWithCString, [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_uint32], ctypes.c_void_p),
            (cf.CFDictionaryGetValue, [ctypes.c_void_p, ctypes.c_void_p], ctypes.c_void_p),
            (cf.CFGetTypeID, [ctypes.c_void_p], ctypes.c_ulong),
            (cf.CFBooleanGetTypeID, [], ctypes.c_ulong),
            (cf.CFBooleanGetValue, [ctypes.c_void_p], ctypes.c_ubyte),
            (cf.CFRelease, [ctypes.c_void_p], None),
        ):
            function.argtypes = args
            function.restype = result
        key = cf.CFStringCreateWithCString(None, b"kCGSSessionOnConsoleKey", _CF_UTF8)
    except (OSError, AttributeError):
        return None
    if not key:
        return None

    def read() -> SessionReading:
        session = cg.CGSessionCopyCurrentDictionary()
        if not session:
            return None, math.nan
        try:
            value = cf.CFDictionaryGetValue(session, key)
            if not value or cf.CFGetTypeID(value) != cf.CFBooleanGetTypeID():
                return None, math.nan
            on_console = bool(cf.CFBooleanGetValue(value))
        finally:
            cf.CFRelease(session)
        return on_console, cg.CGEventSourceSecondsSinceLastEventType(
            _COMBINED_SESSION_STATE, _ANY_INPUT_EVENT_TYPE
        )

    return read


_session: ConsoleSession | None = None


def current_console_sample() -> ConsoleSample:
    global _session
    if _session is None:
        _session = ConsoleSession(_make_reader())
    return _session.sample()
