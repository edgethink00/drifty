"""Each injected failure leaves its own fixed clue, and never private text."""
from __future__ import annotations

import json
import os
import sqlite3
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import capture_health, main, sentry_setup
from app.storage.timeline_response import encode_dashboard_week_rows


class CaptureClueTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.database = Path(directory.name) / "tracker.sqlite3"
        (self.database.parent / ".state").mkdir()
        self.health = capture_health.CaptureHealthPublisher(self.database)

    def receipt(self):
        return json.loads(self.health.path.read_text())

    def test_gap_causes_are_codes_and_unknown_text_is_dropped(self):
        for code in capture_health.GAP_CAUSES.values():
            self.assertRegex(code, r"\A[a-z_]{1,40}\Z")
        self.assertEqual(capture_health.gap_cause("GetForegroundWindow returned no window."), "no_window")
        self.assertEqual(capture_health.gap_cause("Jane's private title"), "other")
        self.assertEqual(capture_health.gap_cause(None), "other")
        self.health.outcome("gap", "no_window")
        self.health.publish()
        self.assertEqual(self.receipt()["gapCause"], "no_window")
        self.health.begin_tick()
        self.health.outcome("idle")
        self.health.publish()
        self.assertIsNone(self.receipt()["gapCause"])

    def test_every_windows_gap_message_has_its_own_code(self):
        source = (Path(main.__file__).parent / "tracker" / "windows_workspace.py").read_text(encoding="utf-8")
        for text in capture_health.GAP_CAUSES:
            if "changed during" not in text and "System Events" not in text:
                self.assertIn(text, source)
        from app.tracker import windows_workspace as windows
        self.assertEqual(capture_health.gap_cause(windows.build_snapshot(
            windows.ForegroundWindow(1, "t", 2), None).frontmost_capture_error), "identity_unreadable")

    def test_only_a_late_tracker_writes_its_step_once_and_leaves_the_receipt_alone(self):
        self.health.publish()
        before = self.health.path.read_bytes()
        self.health.step = "foreground"
        self.health.note_stall()
        self.assertFalse(self.health.stall_path.exists())
        self.health._published_at -= capture_health.STALL_NOTE_SECONDS
        self.health.note_stall()
        note = json.loads(self.health.stall_path.read_text())
        self.assertEqual(note, {"version": 1, "runId": self.health.run_id, "sequence": 1, "step": "foreground"})
        with patch.object(self.health, "_write") as write:
            self.health.note_stall()
            write.assert_not_called()
            self.health.step = "save"
            self.health.note_stall()
            write.assert_called_once()
        self.assertEqual(self.health.path.read_bytes(), before)

    def test_a_failing_note_never_stops_the_watchdog(self):
        from app.capture_watchdog import CaptureWatchdog
        checked = threading.Event()
        calls = []

        def broken():
            calls.append(1)
            raise RuntimeError

        with patch("app.capture_watchdog.POLL_SECONDS", 0.01):
            watchdog = CaptureWatchdog(self.database, lambda: True, on_poll=broken)
            with patch.object(watchdog, "check", side_effect=lambda: len(calls) and checked.set()):
                watchdog.start()
                self.assertTrue(checked.wait(5))
                time.sleep(0.05)
                watchdog.close()
        self.assertEqual(len(calls), 1)


class MemoryClueTests(unittest.TestCase):
    def event(self, error, path=Path("hidden.sqlite3")):
        return sentry_setup.scrub_sentry_event(
            {"extra": {"phase": "serve"}}, {"exc_info": (type(error), error, None)}, database_path=path)["extra"]

    def test_response_progress_survives_the_failure_as_two_numbers(self):
        def rows():
            for _ in range(3):
                yield {"title": "private title"}
            raise MemoryError

        with self.assertRaises(MemoryError) as caught:
            encode_dashboard_week_rows(rows())
        with patch.object(sentry_setup.sys, "platform", "darwin"):
            self.assertEqual(self.event(caught.exception), {"phase": "serve", "response_rows": 3, "response_kib": 1})
            self.assertEqual(self.event(MemoryError()), {"phase": "serve"})

    def test_a_failed_windows_probe_keeps_the_event_and_the_other_clues(self):
        error = MemoryError()
        error.response_progress = (3, 5000)
        with patch.object(sentry_setup.sys, "platform", "win32"), patch.dict(
                sys.modules, {"app.windows_failure_probe": None}):
            self.assertEqual(self.event(error), {
                "phase": "serve", "response_rows": 3, "response_kib": 5, "windows_probe_failed": True})

    @unittest.skipUnless(sys.platform == "win32", "Windows file and memory APIs")
    def test_windows_names_the_read_error_and_measures_memory(self):
        import msvcrt
        from app import windows_failure_probe as probe
        memory = probe.memory_context()
        self.assertEqual(len(memory), 4)
        self.assertGreater(memory["memory_process_mib"], 0)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "tracker.sqlite3"
            path.write_bytes(b"x" * 1500000)
            self.assertEqual(probe.unreadable_file_context(path),
                             {
                "windows_db_read_error": 0, "windows_db_read_mib": 2,
                "windows_wal_read_error": 2, "windows_wal_read_mib": 0})
            with path.open("r+b") as locked:
                locked.seek(700000)  # a bad stretch in the middle is found too
                msvcrt.locking(locked.fileno(), msvcrt.LK_NBLCK, 100)
                clue = probe.unreadable_file_context(path)
                self.assertEqual((clue["windows_db_read_error"], clue["windows_db_read_mib"]), (33, 1))
                locked.seek(700000)
                msvcrt.locking(locked.fileno(), msvcrt.LK_UNLCK, 100)
            with patch.object(probe, "_PROBE_SECONDS", 0.1), patch.object(
                    probe, "_read_again", side_effect=lambda *a: time.sleep(1) or (0, 0)):
                self.assertEqual(probe.unreadable_file_context(path), {"windows_read_unfinished": True})
            os.remove(path)


if __name__ == "__main__":
    unittest.main()
