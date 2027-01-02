from __future__ import annotations

import math
import unittest
from unittest.mock import patch

from app import main
from app.tracker.macos_console import ConsoleSample, ConsoleSession
from tests import test_capture_clock


class ConsoleSessionTests(unittest.TestCase):
    def setUp(self) -> None:
        self.reading = (True, 0.0)
        self.session = ConsoleSession(lambda: self.reading)

    def sample(self, now, on_console, age):
        self.reading = (on_console, age)
        return self.session.sample(now)

    def test_the_session_with_the_screen_keeps_the_normal_input_clock(self) -> None:
        self.assertEqual(self.sample(10, True, 500.0), ConsoleSample())

    def test_input_before_the_switch_does_not_count_after_it(self) -> None:
        for now, age in ((100, 0.0), (105, 5.0), (105, 4.5), (160, 60.0), (900, 800.0)):
            sample = self.sample(now, False, age)
            self.assertEqual((sample.off_console, sample.in_use), (True, False), (now, age))

    def test_input_in_this_session_counts_while_another_has_the_screen(self) -> None:
        self.sample(100, False, 3.0)
        self.assertEqual(self.sample(130, False, 2.0), ConsoleSample(True, True, 2.0))

    def test_returning_to_the_screen_starts_over(self) -> None:
        self.sample(100, False, 3.0)
        self.assertEqual(self.sample(200, True, 1.0), ConsoleSample())
        self.assertFalse(self.sample(300, False, 20.0).in_use)

    def test_an_unreadable_session_keeps_recording(self) -> None:
        def broken():
            raise OSError("fixture")

        for session in (ConsoleSession(None), ConsoleSession(broken), ConsoleSession(lambda: (None, math.nan))):
            self.assertEqual(session.sample(1), ConsoleSample())

    def test_an_invalid_clock_is_not_input(self) -> None:
        self.sample(100, False, 3.0)
        for age in (math.nan, math.inf, -1.0):
            self.assertFalse(self.sample(200, False, age).in_use)


class UserSwitchCaptureTests(unittest.TestCase):
    setUp = test_capture_clock.CaptureClockTests.setUp
    tearDown = test_capture_clock.CaptureClockTests.tearDown
    snapshot = test_capture_clock.CaptureClockTests.snapshot
    capture = test_capture_clock.CaptureClockTests.capture
    rows = test_capture_clock.CaptureClockTests.rows

    def at(self, elapsed, console, *, idle=0):
        with patch.object(main, "current_console_sample", return_value=console):
            return self.capture(elapsed, idle=idle)

    def test_someone_else_typing_adds_no_time(self) -> None:
        here, away = ConsoleSample(), ConsoleSample(True, False)
        for elapsed in range(0, 61, 5):
            self.at(elapsed, here)
        before = self.rows()
        for elapsed in range(65, 126, 5):
            self.assertIsNone(self.at(elapsed, away))
        self.assertEqual(self.rows(), before)
        self.assertEqual(self.db.get_meta("capture_suppressed_reason"), "session_off_console")
        for elapsed in range(130, 141, 5):
            self.at(elapsed, here)
        rows = self.rows()
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0], before[0])
        self.assertLessEqual(rows[1]["duration_seconds"], 15)

    def test_a_session_used_off_screen_keeps_recording_from_its_own_clock(self) -> None:
        for elapsed in range(0, 61, 5):
            self.assertIsNotNone(self.at(elapsed, ConsoleSample(True, True, 2.0), idle=7_000))
        self.assertEqual(len(self.rows()), 1)
        self.assertIsNone(self.at(65, ConsoleSample(True, True, 2_000.0), idle=0))


if __name__ == "__main__":
    unittest.main()
