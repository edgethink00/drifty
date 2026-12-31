"""A start that follows another start must keep the daemon already launched."""
import json
import subprocess
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from app import main as tracker
from app import windows_process_table as process_table
from tests.support_cleanup import temp_dir_closing_databases

DAEMON = 501


class RepeatedStartTests(unittest.TestCase):
    """Real start, cache and command parsing; only processes and time are fake."""

    def setUp(self) -> None:
        tmp = temp_dir_closing_databases()
        root = Path(tmp.__enter__())
        self.addCleanup(tmp.__exit__, None, None, None)
        process_table.invalidate_process_table_cache()
        self.addCleanup(process_table.invalidate_process_table_cache)
        self.now = 100.0
        self.alive: dict[int, str] = {}
        self.launched = []
        self.pid_delay = 0.0
        self.pending_pid: tuple[float, int] | None = None
        self.stopped = []
        for target, name, value in (
            (tracker, "DB_PATH", root / "tracker.sqlite3"),
            (tracker, "_LAUNCHED_DAEMON", None),
            (tracker.sys, "platform", "win32"),
        ):
            self.enterContext(patch.object(target, name, value))
        for target, name, effect in (
            (tracker.time, "monotonic", lambda: self.now),
            (tracker.time, "sleep", self.advance),
            (tracker, "_process_exists", lambda pid: pid in self.alive),
            (tracker, "_stop_verified_tracker_daemon", self.stop),
            (tracker, "accessibility_granted", lambda: True),
            (tracker, "_detached_spawn_kwargs", dict),
            (process_table, "_native_process_table", lambda **_: None),
            (process_table.subprocess, "run", self.query),
            (tracker.subprocess, "Popen", self.launch),
        ):
            self.enterContext(patch.object(target, name, side_effect=effect))
        tracker.database()

    def enterContext(self, context):  # Python 3.9 has no TestCase.enterContext.
        value = context.__enter__()
        self.addCleanup(context.__exit__, None, None, None)
        return value

    def advance(self, seconds: float) -> None:
        self.now += seconds
        if self.pending_pid is not None and self.now >= self.pending_pid[0]:
            tracker._write_tracker_pid(self.pending_pid[1])
            self.pending_pid = None

    def query(self, args, **_kwargs):
        rows = [{"ProcessId": pid, "CommandLine": command} for pid, command in self.alive.items()]
        if args[-1].isdigit():
            rows = [row for row in rows if row["ProcessId"] == int(args[-1])]
        return subprocess.CompletedProcess(args, 0, stdout=json.dumps(rows).encode("utf-16le"))

    def launch(self, command, **_kwargs):
        test, pid = self, DAEMON + len(self.launched)

        class Process:
            def __init__(self) -> None:
                self.pid = pid

            def poll(self):
                return None if pid in test.alive else 1

        self.launched.append(pid)
        self.alive[pid] = subprocess.list2cmdline(command)
        # The daemon publishes its PID well inside the 0.75 s table cache.
        if self.pid_delay:
            self.pending_pid = (self.now + self.pid_delay, pid)
        else:
            tracker._write_tracker_pid(pid)
        return Process()

    def stop(self, pid, **_kwargs):
        self.stopped.append(pid)
        self.alive.pop(pid, None)
        tracker._remove_pid_record_if_owned(pid)
        return "tracker"

    def record_runtime(self, fingerprint: str) -> None:
        tracker.database().set_meta(tracker.TRACKER_RUNTIME_FINGERPRINT_META_KEY, fingerprint)

    def start(self) -> None:
        result = tracker.start_tracking()
        self.assertTrue(result["ok"], result)
        self.assertTrue(result["data"]["running"])

    def test_start_replies_only_after_the_daemon_records_its_pid(self) -> None:
        for delay in (1.2, 6.0):  # After the cached table expires; on a busy PC.
            with self.subTest(delay=delay):
                self.pid_delay = delay
                self.start()
                self.assertEqual(tracker._read_tracker_pid(), self.launched[-1])
                self.stop(self.launched[-1])

    def test_a_slow_pid_record_does_not_fail_a_running_daemon(self) -> None:
        self.pid_delay = 60.0
        self.start()
        self.assertLess(self.now, 100.0 + 15.0)
        self.assertEqual((self.launched, self.stopped), ([DAEMON], []))

    def test_second_start_keeps_the_pid_record_of_a_ready_daemon(self) -> None:
        self.start()
        self.record_runtime(tracker._tracker_runtime_fingerprint())
        self.start()
        self.assertEqual((self.launched, self.stopped), ([DAEMON], []))
        self.assertEqual(tracker._read_tracker_pid(), DAEMON)

    def test_second_start_keeps_a_daemon_that_is_still_preparing(self) -> None:
        self.record_runtime("previous version")
        for elapsed in (0.0, 0.5, 5.0):
            self.start()
            self.advance(elapsed)
        self.assertEqual((self.launched, self.stopped), ([DAEMON], []))
        self.assertEqual(tracker._read_tracker_pid(), DAEMON)

    def test_start_replaces_an_older_runtime_it_did_not_launch(self) -> None:
        self.start()
        self.record_runtime("previous version")
        tracker._LAUNCHED_DAEMON = None
        self.start()
        self.assertEqual((self.launched, self.stopped), ([DAEMON, DAEMON + 1], [DAEMON]))
        self.assertEqual(tracker._read_tracker_pid(), DAEMON + 1)

    def test_start_replaces_its_own_launch_after_the_runtime_changes(self) -> None:
        self.start()
        with patch.object(tracker, "_tracker_runtime_fingerprint", return_value="new version"):
            self.start()
        self.assertEqual((self.launched, self.stopped), ([DAEMON, DAEMON + 1], [DAEMON]))

    def test_start_replaces_its_own_launch_after_it_exits(self) -> None:
        self.start()
        self.alive.clear()
        self.start()
        self.assertEqual((self.launched, self.stopped), ([DAEMON, DAEMON + 1], []))
        self.assertEqual(tracker._read_tracker_pid(), DAEMON + 1)


if __name__ == "__main__":
    unittest.main()
