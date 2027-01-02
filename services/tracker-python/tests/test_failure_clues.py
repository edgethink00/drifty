"""Each injected failure leaves its own fixed clue, and never private text."""
from __future__ import annotations

import json
import os
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import capture_health, main, sentry_setup
from app.storage.db import TRACKER_REQUEST_FILE_UNAVAILABLE, TrackerRequestFileUnavailable
from app.storage.timeline_response import encode_dashboard_week_rows


@unittest.skipIf(sys.platform == "win32", "Unix process inspection")
class ProcessCheckClueTests(unittest.TestCase):
    def setUp(self):
        self.lock = threading.Lock()
        for name, value in (("_BOUND_MACOS_SERVE_PS", True), ("_MACOS_PS_IN_FLIGHT", self.lock),
                            ("_PS_FAILURE", None), ("_PS_PENDING", None)):
            patcher = patch.object(main, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def clue(self):
        return main._process_check_clue(TrackerRequestFileUnavailable(TRACKER_REQUEST_FILE_UNAVAILABLE))

    def query(self, seconds=0.4):
        return main._run_unix_ps(["-axww"], time.monotonic() + seconds)

    def released(self):
        self.assertTrue(self.lock.acquire(timeout=5))
        self.lock.release()

    def test_start_errors_exit_codes_and_timeouts_are_told_apart(self):
        ps = subprocess.CompletedProcess(["ps"], 1, "private output", "private error")
        for bound in (True, False):
            for behaviour, expected in (
                (OSError(35, "private text"), {"process_check": "start_failed", "process_check_errno": 35}),
                (subprocess.TimeoutExpired("private command", 3), {"process_check": "timed_out"}),
                (ValueError("private text"), {"process_check": "failed"}),
                ([ps], {"process_check": "exited", "process_check_exit": 1}),
            ):
                with self.subTest(bound=bound, expected=expected), patch.object(
                        main, "_BOUND_MACOS_SERVE_PS", bound), patch.object(
                        main.subprocess, "run", side_effect=behaviour):
                    self.query()
                    clue = self.clue()
                    self.assertGreaterEqual(clue.pop("process_check_ms"), 0)
                    self.assertEqual(clue, expected)
                if bound:
                    self.released()

    def test_a_success_clears_the_clue_and_other_errors_never_carry_it(self):
        with patch.object(main.subprocess, "run", side_effect=OSError(35, "")):
            self.query()
        self.released()
        self.assertEqual(main._process_check_clue(sqlite3.OperationalError("locked")), {})
        with patch.object(main.subprocess, "run", return_value=subprocess.CompletedProcess(["ps"], 0, "1 a", "")):
            self.assertIsNotNone(self.query(3))
        self.assertEqual(self.clue(), {})

    def test_names_whether_the_unfinished_query_is_starting_running_or_being_reaped(self):
        # A real child process each time; only the system call that stalls is replaced.
        real_run, real_read, real_wait = subprocess.run, os.read, subprocess.Popen._wait
        for step in ("start", "run", "reap"):
            release = threading.Event()

            def read(*args):
                if step == "start" and sys._getframe(1).f_code.co_name == "_execute_child":
                    release.wait(10)
                return real_read(*args)

            def wait(process, timeout):
                if step == "reap" and timeout is None:
                    release.wait(10)
                return real_wait(process, timeout)

            def run(_args, **kwargs):
                if step == "run":
                    kwargs["timeout"] = 1.5
                # A bare name like "ps": with a path, Linux uses posix_spawn and never reads.
                return real_run(["sleep", "30"], **kwargs)

            with self.subTest(step=step), patch.object(os, "read", read), patch.object(
                    subprocess.Popen, "_wait", wait), patch.object(main.subprocess, "run", side_effect=run):
                try:
                    self.assertIsNone(self.query())
                    first = self.clue()
                    time.sleep(0.2)
                    self.assertIsNone(self.query())
                    second = self.clue()
                finally:
                    release.set()
                    self.released()
                self.assertEqual(first["process_check"], "unfinished")
                self.assertEqual((second["process_check"], second["process_check_blocked"]),
                                 ("previous_unfinished", step))
                self.assertGreaterEqual(second["process_check_pending_awake_ms"], 500)
                self.assertGreaterEqual(second["process_check_pending_wall_ms"], 500)

    def test_a_failing_clue_does_not_change_the_result(self):
        with patch.object(main, "_ps_blocked_step", side_effect=RuntimeError), patch.object(
                main.subprocess, "run", side_effect=lambda *a, **k: time.sleep(0.8) or subprocess.CompletedProcess(["ps"], 0, "", "")):
            self.assertIsNone(self.query(0.2))
            self.assertEqual(self.clue(), {})
            self.released()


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

    def test_mac_gap_codes_name_how_both_reads_failed_without_their_text(self):
        from app.tracker import macos_workspace as mac
        denied = "73:130: execution error: Not authorized to send Apple events to Jane's Editor. (-1743)"
        busy = BlockingIOError(35, "private")
        late = subprocess.TimeoutExpired("private", 3)
        answers = {
            "mac_no_process_then_no_process": busy,
            "mac_timed_out_then_timed_out": late,
            "mac_not_permitted_then_failed": [subprocess.CompletedProcess([], 1, "", denied),
                                              subprocess.CompletedProcess([], 1, "", "Jane's Editor")],
            "mac_not_permitted_then_no_app": [subprocess.CompletedProcess([], 1, "", denied),
                                              subprocess.CompletedProcess([], 0, "[ NULL ]", "")],
            "mac_no_app_then_timed_out": [subprocess.CompletedProcess([], 0, "", ""), late],
        }
        for code, effect in answers.items():
            with self.subTest(code=code), patch.object(mac, "read_frontmost_application", return_value=None), \
                    patch.object(mac, "read_native_frontmost", return_value=None, create=True), \
                    patch.object(mac.subprocess, "run", side_effect=effect):
                snapshot = mac.current_snapshot(include_system_transient=False)
            self.assertEqual(capture_health.gap_cause(
                snapshot.frontmost_capture_error, snapshot.frontmost_fallback_error), code)
            self.assertRegex(code, r"\A[a-z_]{1,40}\Z")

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
