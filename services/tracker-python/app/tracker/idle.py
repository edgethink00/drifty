from __future__ import annotations

import ctypes
import math
import sys
from collections.abc import Callable

IdleReader = Callable[[], float]

_COMBINED_SESSION_STATE = 0
_HID_SYSTEM_STATE = 1
_ANY_INPUT_EVENT_TYPE = 0xFFFFFFFF
_reader: IdleReader | None = None
_reader_initialized = False


def seconds_since_last_input() -> float | None:
    reader = _idle_reader()
    if reader is None:
        return None

    try:
        value = float(reader())
    except Exception:
        return None

    if not math.isfinite(value) or value < 0:
        return None
    return value


def _idle_reader() -> IdleReader | None:
    global _reader, _reader_initialized
    if _reader_initialized:
        return _reader

    _reader = _make_quartz_reader() or _make_ctypes_reader()
    if _reader is None:
        _reader = _make_windows_reader()
    _reader_initialized = True
    return _reader


def _latest_input_age(*ages: float) -> float:
    """Age of the newest input across the macOS clocks.

    The HID clock can miss Screen Sharing input, and the session clock can be
    older than the HID one, so neither is enough alone. Returns NaN, which
    ``seconds_since_last_input`` treats as no reading, when no clock is valid.
    """
    valid = [age for age in ages if math.isfinite(age) and age >= 0]
    return min(valid, default=math.nan)


def _make_quartz_reader() -> IdleReader | None:
    try:
        from Quartz.CoreGraphics import (  # type: ignore[import-not-found]
            CGEventSourceSecondsSinceLastEventType,
            kCGAnyInputEventType,
            kCGEventSourceStateCombinedSessionState,
            kCGEventSourceStateHIDSystemState,
        )
    except Exception:
        return None

    def read() -> float:
        return _latest_input_age(
            CGEventSourceSecondsSinceLastEventType(kCGEventSourceStateHIDSystemState, kCGAnyInputEventType),
            CGEventSourceSecondsSinceLastEventType(kCGEventSourceStateCombinedSessionState, kCGAnyInputEventType),
        )

    return read


def _make_ctypes_reader() -> IdleReader | None:
    if sys.platform != "darwin":
        return None

    try:
        core_graphics = ctypes.CDLL("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics")
        function = core_graphics.CGEventSourceSecondsSinceLastEventType
    except Exception:
        return None

    function.argtypes = [ctypes.c_int, ctypes.c_uint32]
    function.restype = ctypes.c_double

    def read() -> float:
        return _latest_input_age(
            function(_HID_SYSTEM_STATE, _ANY_INPUT_EVENT_TYPE),
            function(_COMBINED_SESSION_STATE, _ANY_INPUT_EVENT_TYPE),
        )

    return read


def _make_windows_reader() -> IdleReader | None:
    """Idle reader backed by GetLastInputInfo.

    Without this the tracker has no idle signal on Windows at all: every
    reader above is macOS-only, ``seconds_since_last_input`` returns None, and
    an unattended machine records as continuously active. The wraparound and
    sleep-gap arithmetic lives in ``windows_idle`` and is unit-tested there.
    """
    if sys.platform != "win32":
        return None

    from app.tracker.windows_idle import read_idle_sample

    def read() -> float:
        sample = read_idle_sample()
        if not sample.available or sample.idle_seconds is None:
            # Signals "no reading" to seconds_since_last_input, which rejects
            # negatives, rather than reporting a fabricated zero.
            return -1.0
        return sample.idle_seconds

    return read
