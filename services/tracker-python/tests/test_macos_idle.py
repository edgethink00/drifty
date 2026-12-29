from __future__ import annotations

import sys
import types
import unittest
from unittest.mock import patch

from app.tracker import idle

_COMBINED = 0
_HID = 1
_ANY = 0xFFFFFFFF


class _FakeFunction:
    """Stands in for the ctypes function, which takes argtypes and restype."""

    def __init__(self, seconds: dict[int, float]) -> None:
        self.seconds = seconds

    def __call__(self, state: int, event_type: int) -> float:
        assert event_type == _ANY
        return self.seconds[state]


def _quartz_reader(seconds: dict[int, float]):
    core_graphics = types.ModuleType("Quartz.CoreGraphics")
    core_graphics.CGEventSourceSecondsSinceLastEventType = _FakeFunction(seconds)
    core_graphics.kCGAnyInputEventType = _ANY
    core_graphics.kCGEventSourceStateCombinedSessionState = _COMBINED
    core_graphics.kCGEventSourceStateHIDSystemState = _HID
    quartz = types.ModuleType("Quartz")
    quartz.CoreGraphics = core_graphics
    with patch.dict(sys.modules, {"Quartz": quartz, "Quartz.CoreGraphics": core_graphics}):
        return idle._make_quartz_reader()


def _ctypes_reader(seconds: dict[int, float]):
    library = types.SimpleNamespace(CGEventSourceSecondsSinceLastEventType=_FakeFunction(seconds))
    with (
        patch.object(idle.sys, "platform", "darwin"),
        patch.object(idle.ctypes, "CDLL", return_value=library),
    ):
        return idle._make_ctypes_reader()


class MacIdleReaderTests(unittest.TestCase):
    def _assert_idle(self, *, hid: float, combined: float, expected: float | None) -> None:
        for make_reader in (_quartz_reader, _ctypes_reader):
            with self.subTest(reader=make_reader.__name__, hid=hid, combined=combined):
                reader = make_reader({_HID: hid, _COMBINED: combined})
                with (
                    patch.object(idle, "_reader", reader),
                    patch.object(idle, "_reader_initialized", True),
                ):
                    self.assertEqual(idle.seconds_since_last_input(), expected)

    def test_remote_input_counts_when_the_hardware_clock_misses_it(self) -> None:
        self._assert_idle(hid=7_770.0, combined=4.0, expected=4.0)

    def test_hardware_input_counts_when_the_session_clock_is_older(self) -> None:
        self._assert_idle(hid=3.0, combined=5_000.0, expected=3.0)

    def test_an_unattended_mac_is_still_idle(self) -> None:
        self._assert_idle(hid=600.0, combined=600.0, expected=600.0)

    def test_an_invalid_clock_does_not_hide_the_valid_one(self) -> None:
        for invalid in (float("nan"), float("inf"), -1.0):
            self._assert_idle(hid=200.0, combined=invalid, expected=200.0)
            self._assert_idle(hid=invalid, combined=200.0, expected=200.0)

    def test_no_reading_when_both_clocks_are_invalid(self) -> None:
        self._assert_idle(hid=float("nan"), combined=-1.0, expected=None)


if __name__ == "__main__":
    unittest.main()
