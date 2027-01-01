import json
import os
from pathlib import Path
import sys
import unittest
from unittest.mock import MagicMock, patch

from app import main as tracker
from app.storage.db import TrackerDatabase, TrackerRequestFileUnavailable
from tests.support_cleanup import temp_dir_closing_databases


REAL_PLATFORM = sys.platform
REAL_AWAKE_SECONDS = tracker._awake_seconds


@unittest.skipIf(sys.platform == "win32", "Mac onefile lifecycle uses POSIX process identities and file modes")
class FrozenDaemonLifecycleTests(unittest.TestCase):
    def setUp(self):
        self.original_db = tracker.DB_PATH
        self.addCleanup(setattr, tracker, "DB_PATH", self.original_db)
        for name, value in (("platform", "darwin"), ("frozen", True),
                            ("executable", "/Applications/drifty.app/Contents/MacOS/drifty-tracker")):
            p = patch.object(sys, name, value, create=True)
            p.start()
            self.addCleanup(p.stop)
        # The real clock exists only on macOS, and these tests run everywhere.
        p = patch.object(tracker, "_awake_seconds", return_value=50.0)
        p.start()
        self.addCleanup(p.stop)

    def commands(self):
        return f"{sys.executable} daemon --db {tracker.DB_PATH}"

    def ready(self, pid=2002, parent=2001, token="b" * 32):
        database_stat = tracker.DB_PATH.stat() if tracker.DB_PATH.exists() else None
        return {"pid": pid, "birth": 222, "parentPid": parent, "parentBirth": 111,
                "fingerprint": "a" * 64, "startToken": token,
                "databasePath": str(tracker.DB_PATH.expanduser().resolve()),
                "databaseDevice": database_stat.st_dev if database_stat else 0,
                "databaseInode": database_stat.st_ino if database_stat else 0}

    def identity(self, pid):
        return {2001: (111, 50), 2002: (222, 2001), 3001: (333, 50),
                3002: (444, 3001)}[pid]

    def test_frozen_mac_daemon_owns_runtime_without_mutating_launcher_environment(self):
        inherited = {"_PYI_APPLICATION_HOME_DIR": "/tmp/_MEIshortlived",
                     "DRIFTY_TRACKER_APP_PID": "99", "DRIFTY_TRACKER_APP_CREATION_TIME": "123",
                     "PYINSTALLER_RESET_ENVIRONMENT": "0"}
        with patch.dict(os.environ, inherited, clear=True):
            kwargs = tracker._detached_spawn_kwargs()
            self.assertEqual(kwargs.get("env", {}).get("PYINSTALLER_RESET_ENVIRONMENT"), "1")
            self.assertEqual(kwargs["env"]["DRIFTY_TRACKER_APP_PID"], "99")
            self.assertEqual(kwargs["env"]["DRIFTY_TRACKER_APP_CREATION_TIME"], "123")
            self.assertEqual(dict(os.environ), inherited)
            self.assertTrue(kwargs["start_new_session"])

    def test_ready_worker_and_its_verified_supervisor_are_one_logical_generation(self):
        with temp_dir_closing_databases() as tmp:
            tracker.DB_PATH = Path(tmp) / "tracker.sqlite3"
            tracker.DB_PATH.touch()
            command = self.commands()
            db = MagicMock()
            db.get_meta.return_value = "a" * 64
            with patch.object(tracker, "_process_table", return_value={2001: command, 2002: command}), \
                    patch.object(tracker, "_process_command", return_value=command), \
                    patch.object(tracker, "_read_tracker_pid", return_value=2002), \
                    patch.object(tracker, "_read_tracker_ready", return_value=self.ready(), create=True), \
                    patch.object(tracker, "_macos_process_identity", side_effect=self.identity, create=True), \
                    patch.object(tracker, "_tracker_runtime_fingerprint", return_value="a" * 64), \
                    patch.object(tracker, "database", return_value=db), \
                    patch.object(tracker, "TrackerDatabase", return_value=db):
                tracker._write_pending_mac_start(2001, "a" * 64, "b" * 32)
                self.assertTrue(tracker.verify_current_runtime_running()["data"])
                with patch.object(tracker, "get_status", return_value={"ok": True, "data": {"running": True}}), \
                        patch.object(tracker, "_stop_tracker_daemons") as stop, \
                        patch.object(tracker.subprocess, "Popen") as spawn:
                    self.assertTrue(tracker.start_tracking()["ok"])
                stop.assert_not_called()
                spawn.assert_not_called()

    def test_unpacking_supervisor_with_stale_fingerprint_is_not_ready(self):
        with temp_dir_closing_databases() as tmp:
            tracker.DB_PATH = Path(tmp) / "tracker.sqlite3"
            db = MagicMock()
            db.get_meta.return_value = "a" * 64
            with patch.object(tracker, "_process_table", return_value={2001: self.commands()}), \
                    patch.object(tracker, "_process_command", return_value=self.commands()), \
                    patch.object(tracker, "_read_tracker_pid", return_value=None), \
                    patch.object(tracker, "_tracker_runtime_fingerprint", return_value="a" * 64), \
                    patch.object(tracker, "database", return_value=db):
                self.assertFalse(tracker.verify_current_runtime_running()["data"])

    def test_runtime_verification_never_initializes_or_maintains_database(self):
        with temp_dir_closing_databases() as tmp:
            tracker.DB_PATH = Path(tmp) / "tracker.sqlite3"
            db = TrackerDatabase(tracker.DB_PATH, perform_maintenance=False)
            db.set_meta(tracker.TRACKER_RUNTIME_FINGERPRINT_META_KEY, "a" * 64)
            db.close()
            real_database = TrackerDatabase

            def read_only_database(path, **kwargs):
                self.assertEqual(kwargs, {"read_only": True})
                return real_database(path, **kwargs)

            with patch.object(tracker, "_process_table", return_value={2002: self.commands()}), \
                    patch.object(tracker, "_process_command", return_value=self.commands()), \
                    patch.object(tracker, "_read_tracker_pid", return_value=2002), \
                    patch.object(tracker, "_read_tracker_ready", return_value=self.ready()), \
                    patch.object(tracker, "_macos_process_identity", side_effect=self.identity), \
                    patch.object(tracker, "_tracker_runtime_fingerprint", return_value="a" * 64), \
                    patch.object(tracker, "database", side_effect=AssertionError("writable initialization forbidden")), \
                    patch.object(tracker, "TrackerDatabase", side_effect=read_only_database) as factory:
                self.assertTrue(tracker.verify_current_runtime_running()["data"])
            factory.assert_called_once_with(tracker.DB_PATH, read_only=True)
            self.assertFalse((Path(tmp) / "database-backups").exists())

    def test_ready_publication_is_private_and_cleanup_preserves_other_generation(self):
        with temp_dir_closing_databases() as tmp:
            tracker.DB_PATH = Path(tmp) / "tracker.sqlite3"
            tracker.DB_PATH.touch()
            tracker._write_tracker_pid(2002)
            tracker.ready_path().write_text("stale")
            tracker.ready_path().chmod(0o644)
            with patch.object(tracker, "_macos_process_identity", side_effect=self.identity), \
                    patch.dict(os.environ, {tracker._START_TOKEN_ENV: "b" * 32}):
                tracker._publish_tracker_ready(2002, "a" * 64)
                self.assertEqual(tracker._ready_mac_worker(2002, start_token="b" * 32), self.ready())
                self.assertIsNone(tracker._ready_mac_worker(2002, start_token="c" * 32))
            self.assertEqual(tracker.ready_path().stat().st_mode & 0o777, 0o600)
            self.assertFalse(tracker._remove_pid_record_if_owned(3002))
            self.assertTrue(tracker.ready_path().exists())
            self.assertTrue(tracker._remove_pid_record_if_owned(2002))
            self.assertFalse(tracker.ready_path().exists())

    def _assert_onedir_readiness_survives_adoption(self, python_name):
        with temp_dir_closing_databases() as tmp:
            root = Path(tmp)
            tracker.DB_PATH = root / "tracker.sqlite3"
            tracker.DB_PATH.touch()
            contents = root / "drifty.app" / "Contents"
            frameworks = contents / "Frameworks"
            frameworks.mkdir(parents=True)
            (frameworks / python_name).touch()
            executable = contents / "MacOS" / "drifty-tracker"
            tracker._write_tracker_pid(2002)
            with patch.object(sys, "executable", str(executable)), \
                    patch.object(sys, "_MEIPASS", str(frameworks), create=True), \
                    patch.object(tracker, "_macos_process_identity", side_effect=self.identity):
                tracker._publish_tracker_ready(2002, "a" * 64)
                record = tracker._read_tracker_ready()
                self.assertIs(record["onedir"], True)
                with patch.object(tracker, "_macos_process_identity", return_value=(222, 1)) as identity:
                    self.assertEqual(tracker._ready_mac_worker(2002), record)
                    identity.assert_called_once_with(2002)
                    with patch.object(sys, "_MEIPASS", str(root / "_MEIonefile")):
                        self.assertIsNone(tracker._ready_mac_worker(2002))
                with patch.object(tracker, "_macos_process_identity", return_value=(223, 1)):
                    self.assertIsNone(tracker._ready_mac_worker(2002))
                with patch.object(tracker, "_macos_process_identity", return_value=(222, 3070)):
                    self.assertIsNone(tracker._ready_mac_worker(2002))

    def test_onedir_readiness_survives_adoption_by_launchd(self):
        for python_name in ("Python3", "Python"):
            with self.subTest(python_name=python_name):
                self._assert_onedir_readiness_survives_adoption(python_name)

    def test_ready_publication_requires_owned_pid_and_rejects_invalid_files(self):
        with temp_dir_closing_databases() as tmp:
            tracker.DB_PATH = Path(tmp) / "tracker.sqlite3"
            tracker._write_tracker_pid(3002)
            with patch.object(tracker, "_macos_process_identity", side_effect=self.identity):
                with self.assertRaisesRegex(RuntimeError, "no longer owns"):
                    tracker._publish_tracker_ready(2002, "a" * 64)
            for value in ("x" * 4097, "[]", "{", json.dumps({**self.ready(), "birth": True})):
                tracker.ready_path().write_text(value)
                self.assertIsNone(tracker._read_tracker_ready())

    def test_owner_exit_during_database_startup_skips_readiness_publication(self):
        with temp_dir_closing_databases() as tmp:
            tracker.DB_PATH = Path(tmp) / "tracker.sqlite3"
            db = TrackerDatabase(tracker.DB_PATH, perform_maintenance=False)
            owner = MagicMock()
            owner.is_alive.return_value = True

            def initialize(*, daemon_bootstrap=False):
                self.assertTrue(daemon_bootstrap)
                owner.is_alive.return_value = False
                return db

            with patch.object(tracker, "database", side_effect=initialize), \
                    patch.object(tracker, "_tracker_runtime_fingerprint", return_value="a" * 64), \
                    patch.object(tracker, "_publish_tracker_ready") as publish, \
                    patch.object(tracker, "DaemonMaintenance") as maintenance, \
                    patch.object(tracker, "_daemon_tick") as tick, \
                    patch.object(tracker, "_close_loaded_macos_capture") as close_capture, \
                    patch.object(tracker, "_close_loaded_windows_capture"):
                tracker._daemon_with_owner(owner)
            publish.assert_not_called()
            maintenance.assert_not_called()
            tick.assert_not_called()
            close_capture.assert_called_once()
            self.assertFalse(tracker.pid_path().exists())
            self.assertFalse(tracker.ready_path().exists())
            self.assertEqual(db.connect().execute("SELECT count(*) FROM activity_segments").fetchone()[0], 0)
            lock = tracker._acquire_tracker_daemon_lock()
            self.assertIsNotNone(lock)
            tracker._release_tracker_daemon_lock(lock)

    def test_readiness_identity_failure_is_cancelled_only_after_confirmed_owner_exit(self):
        for failed_read in ("worker", "supervisor"):
            for owner_state in ("exited", "alive", "standalone"):
                with self.subTest(failed_read=failed_read, owner_state=owner_state), temp_dir_closing_databases() as tmp:
                    tracker.DB_PATH = Path(tmp) / "tracker.sqlite3"
                    db = TrackerDatabase(tracker.DB_PATH, perform_maintenance=False)
                    owner = None if owner_state == "standalone" else MagicMock()
                    if owner is not None:
                        owner.is_alive.return_value = True
                    failure = RuntimeError("tracker owning app process identity is unavailable")

                    def identity(pid):
                        if failed_read == "supervisor" and pid == os.getpid():
                            return (222, 2001)
                        if owner_state == "exited":
                            owner.is_alive.return_value = False
                        raise failure

                    with patch.object(tracker, "database", return_value=db), \
                            patch.object(tracker, "_tracker_runtime_fingerprint", return_value="a" * 64), \
                            patch.object(tracker, "_macos_process_identity", side_effect=identity) as read_identity, \
                            patch.object(tracker, "DaemonMaintenance") as maintenance, \
                            patch.object(tracker, "_daemon_tick") as tick, \
                            patch.object(tracker, "_close_loaded_macos_capture") as close_capture, \
                            patch.object(tracker, "_close_loaded_windows_capture"):
                        if owner_state == "exited":
                            tracker._daemon_with_owner(owner)
                        else:
                            with self.assertRaises(RuntimeError) as raised:
                                tracker._daemon_with_owner(owner)
                            self.assertIs(raised.exception, failure)
                    self.assertEqual(read_identity.call_count, 1 if failed_read == "worker" else 2)
                    maintenance.assert_not_called()
                    tick.assert_not_called()
                    close_capture.assert_called_once()
                    self.assertFalse(tracker.pid_path().exists())
                    self.assertFalse(tracker.ready_path().exists())
                    self.assertEqual(db.connect().execute("SELECT count(*) FROM activity_segments").fetchone()[0], 0)

    def test_reused_parent_or_different_db_parent_cannot_collapse(self):
        with temp_dir_closing_databases() as tmp:
            tracker.DB_PATH = Path(tmp) / "tracker.sqlite3"
            with patch.object(tracker, "_read_tracker_pid", return_value=2002), \
                    patch.object(tracker, "_read_tracker_ready", return_value=self.ready()), \
                    patch.object(tracker, "_macos_process_identity", side_effect=self.identity):
                self.assertEqual(tracker._logical_tracker_daemon_pids({
                    2001: self.commands().replace(str(tracker.DB_PATH), str(Path(tmp) / "other.sqlite3")),
                    2002: self.commands(),
                }), [2002])
                with patch.object(tracker, "_macos_process_identity", side_effect=lambda pid: (999, 50) if pid == 2001 else self.identity(pid)):
                    self.assertIsNone(tracker._ready_mac_worker(2002))

    def test_pending_supervisor_is_unconfirmed_and_not_adopted(self):
        with temp_dir_closing_databases() as tmp:
            tracker.DB_PATH = Path(tmp) / "tracker.sqlite3"
            with patch.object(tracker, "_process_table", return_value={2001: self.commands()}):
                self.assertIsNone(tracker._observed_tracker_running())
                tracker._reconcile_pid_record([2001])
                self.assertIsNone(tracker._read_tracker_pid())

    def test_pending_start_is_private_and_live_launcher_is_never_ready(self):
        with temp_dir_closing_databases() as tmp:
            tracker.DB_PATH = Path(tmp) / "tracker.sqlite3"
            path = tracker.pending_path()
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text("stale")
            path.chmod(0o644)
            processes = {2001: self.commands()}
            with patch.object(tracker, "_macos_process_identity", side_effect=self.identity), \
                    patch.object(tracker, "_process_table", return_value=processes), \
                    patch.object(tracker, "_process_command", side_effect=processes.get), \
                    patch.object(tracker, "_tracker_runtime_fingerprint", return_value="a" * 64):
                tracker._write_pending_mac_start(2001, "a" * 64, "b" * 32)
                self.assertEqual(path.stat().st_mode & 0o777, 0o600)
                # A live, identity-checked launcher remains pending regardless
                # of record age; only its worker's handshake can make it ready.
                os.utime(path, (1, 1))
                self.assertTrue(tracker._pending_mac_start(processes, "a" * 64))
                self.assertIsNone(tracker._observed_tracker_running())
                tracker._reconcile_pid_record([2001])
                self.assertIsNone(tracker._read_tracker_pid())
                self.assertIsNone(tracker._ready_mac_worker(2001))
                self.assertFalse(tracker.ready_path().exists())

    def test_pending_start_rejects_stale_reused_or_different_runtime_launcher(self):
        with temp_dir_closing_databases() as tmp:
            tracker.DB_PATH = Path(tmp) / "tracker.sqlite3"
            command = self.commands()
            with patch.object(tracker, "_macos_process_identity", side_effect=self.identity):
                tracker._write_pending_mac_start(2001, "a" * 64, "b" * 32)
            cases = (
                ("exited launcher", {}, (111, 50), "a" * 64),
                ("reused launcher PID", {2001: command}, (999, 50), "a" * 64),
                ("different DB", {2001: command.replace(str(tracker.DB_PATH),
                    str(Path(tmp) / "other.sqlite3"))}, (111, 50), "a" * 64),
                ("different executable", {2001: command.replace(sys.executable,
                    "/Applications/drifty-old.app/Contents/MacOS/drifty-tracker")}, (111, 50), "a" * 64),
                ("different fingerprint", {2001: command}, (111, 50), "c" * 64),
                ("unavailable identity", {2001: command}, OSError("process exited"), "a" * 64),
            )
            for name, processes, identity, fingerprint in cases:
                with self.subTest(name=name), \
                        patch.object(tracker, "_macos_process_identity") as native_identity, \
                        patch.object(tracker, "_process_command", side_effect=processes.get), \
                        patch.object(tracker, "_tracker_runtime_fingerprint", return_value=fingerprint):
                    if isinstance(identity, Exception):
                        native_identity.side_effect = identity
                    else:
                        native_identity.return_value = identity
                    self.assertFalse(tracker._pending_mac_start(processes, fingerprint))

    def run_cold_request(self, on_sleep, *, command="get_projects", age=1.0, asleep=0.0, recorded=True):
        """Serve one request while launcher 2001 is alive and still unpacking.

        ``age`` is wall time since the launch, of which ``asleep`` was spent
        with the Mac asleep. ``recorded=False`` is a record from older builds.
        """
        now = 1_000.0
        clock, awake = [0.0], [50.0]
        birth = int((now - age) * 1_000_000)
        births = {2001: (birth, 50), 2002: (birth + 1, 2001)}
        processes = {2001: self.commands()}

        def identity(pid):
            if pid not in births:
                raise RuntimeError("process exited")
            return births[pid]

        def sleep(seconds):
            clock[0] += seconds
            on_sleep(clock[0], births, processes)

        output = MagicMock()
        with patch.object(tracker, "_process_table", side_effect=lambda **_: dict(processes)), \
                patch.object(tracker, "_process_command", side_effect=lambda pid, **_: processes.get(pid)), \
                patch.object(tracker, "_process_exists", side_effect=lambda pid: pid in processes), \
                patch.object(tracker, "_macos_process_identity", side_effect=identity), \
                patch.object(tracker.time, "time", return_value=now), \
                patch.object(tracker.time, "monotonic", side_effect=lambda: clock[0]), \
                patch.object(tracker, "_awake_seconds", side_effect=lambda: awake[0] + clock[0]), \
                patch.object(tracker.time, "sleep", side_effect=sleep), \
                patch.object(tracker, "capture_tracker_exception") as report, \
                patch.object(tracker, "_write_response_line", side_effect=lambda line: output(json.loads(line)) or True), \
                patch.object(sys, "stdin", [json.dumps({"id": 1, "command": command, "payload": {}})]):
            tracker._write_pending_mac_start(2001, "a" * 64, "b" * 32)
            awake[0] += age - asleep
            if not recorded:
                record = json.loads(tracker.pending_path().read_text(encoding="utf-8"))
                del record["launchedAwakeSeconds"]
                tracker.pending_path().write_text(json.dumps(record), encoding="utf-8")
            tracker.serve()
        return output.call_args.args[0], report, clock[0]

    def publish_ready(self, births, processes):
        processes[2002] = self.commands()
        tracker._write_tracker_pid(2002)
        record = self.ready()
        record.update(birth=births[2002][0], parentBirth=births[2001][0])
        tracker.ready_path().write_text(json.dumps(record), encoding="utf-8")

    def seed_project(self, tmp):
        tracker.DB_PATH = Path(tmp) / "tracker.sqlite3"
        db = TrackerDatabase(tracker.DB_PATH, perform_maintenance=False)
        db.save_project({"id": "kept", "name": "Kept"})
        db.close()

    def test_cold_request_waits_for_the_launch_in_progress(self):
        with temp_dir_closing_databases() as tmp:
            self.seed_project(tmp)
            inode = tracker.DB_PATH.stat().st_ino

            def step(elapsed, births, processes):
                if elapsed >= 5 and 2002 not in processes:
                    self.publish_ready(births, processes)

            envelope, report, elapsed = self.run_cold_request(step)
            self.assertTrue(envelope["ok"], envelope)
            self.assertEqual([p["id"] for p in envelope["data"]], ["kept"])
            self.assertEqual(tracker.DB_PATH.stat().st_ino, inode)
            self.assertLess(elapsed, 6)
            report.assert_not_called()

    def test_cold_request_still_refuses_and_reports_when_the_launch_never_becomes_ready(self):
        for age in (1.0, 500.0):
            with self.subTest(age=age), temp_dir_closing_databases() as tmp:
                self.seed_project(tmp)
                envelope, report, elapsed = self.run_cold_request(lambda *_: None, age=age)
                self.assertFalse(envelope["ok"])
                self.assertIsInstance(report.call_args.args[0], TrackerRequestFileUnavailable)
                # The window belongs to the launch, not to each request.
                self.assertAlmostEqual(
                    elapsed, max(0, tracker.MACOS_PENDING_START_WAIT_SECONDS - age), delta=0.2)

    def test_time_asleep_does_not_use_up_the_launch_window(self):
        # Launched 3 s before the Mac slept for over 16 minutes.
        with temp_dir_closing_databases() as tmp:
            self.seed_project(tmp)

            def step(elapsed, births, processes):
                if elapsed >= 5 and 2002 not in processes:
                    self.publish_ready(births, processes)

            envelope, report, elapsed = self.run_cold_request(step, age=983.0, asleep=980.0)
            self.assertTrue(envelope["ok"], envelope)
            self.assertLess(elapsed, 6)
            report.assert_not_called()

        with temp_dir_closing_databases() as tmp:
            self.seed_project(tmp)
            envelope, report, elapsed = self.run_cold_request(lambda *_: None, age=983.0, asleep=980.0)
            self.assertFalse(envelope["ok"])
            report.assert_called_once()
            self.assertAlmostEqual(elapsed, tracker.MACOS_PENDING_START_WAIT_SECONDS - 3, delta=0.2)

    @unittest.skipUnless(REAL_PLATFORM == "darwin", "reads the macOS clock")
    def test_awake_clock_is_readable_and_advances(self):
        first = REAL_AWAKE_SECONDS()
        self.assertGreater(first, 0)
        self.assertGreaterEqual(REAL_AWAKE_SECONDS(), first)

    def test_launch_record_without_awake_time_keeps_the_wall_clock_window(self):
        for age in (1.0, 500.0):
            with self.subTest(age=age), temp_dir_closing_databases() as tmp:
                self.seed_project(tmp)
                envelope, _, elapsed = self.run_cold_request(lambda *_: None, age=age, recorded=False)
                self.assertFalse(envelope["ok"])
                self.assertAlmostEqual(
                    elapsed, max(0, tracker.MACOS_PENDING_START_WAIT_SECONDS - age), delta=0.2)

    def test_waiting_request_keeps_the_database_replacement_guard(self):
        with temp_dir_closing_databases() as tmp:
            self.seed_project(tmp)

            def step(elapsed, births, processes):
                if elapsed >= 1 and 2002 not in processes:
                    self.publish_ready(births, processes)
                    replacement = tracker.DB_PATH.with_name("replacement.sqlite3")
                    TrackerDatabase(replacement, perform_maintenance=False).close()
                    replacement.replace(tracker.DB_PATH)

            envelope, report, _ = self.run_cold_request(step)
            self.assertFalse(envelope["ok"])
            report.assert_called_once()

    def test_wait_ends_for_a_saved_pause_or_an_exited_launcher(self):
        for name in ("pause", "exit"):
            with self.subTest(name=name), temp_dir_closing_databases() as tmp:
                self.seed_project(tmp)

                def step(elapsed, births, processes):
                    if elapsed >= 1:
                        if name == "pause":
                            tracker.tracking_pause_gate.pause_file_path(tracker.DB_PATH).touch()
                        else:
                            births.clear()
                            processes.clear()

                envelope, _, elapsed = self.run_cold_request(step)
                self.assertLess(elapsed, 1.5)
                # With no daemon left the ordinary cold read is allowed again.
                self.assertEqual(envelope["ok"], name == "exit")

    def test_lifecycle_and_open_database_requests_never_wait(self):
        with temp_dir_closing_databases() as tmp:
            self.seed_project(tmp)
            with patch.object(tracker, "_read_pending_mac_start") as pending:
                tracker._write_tracker_pid(2002)
                tracker.pending_path().write_text("{}")
                for command in ("start_tracking", "stop_tracking", "verify_current_runtime_running"):
                    tracker._wait_for_pending_mac_start(command)
                with patch.object(tracker, "_DATABASE_CACHE", MagicMock(db_path=tracker.DB_PATH)):
                    tracker._wait_for_pending_mac_start("get_projects")
                pending.assert_not_called()

    def test_start_timeout_then_retry_does_not_stop_or_respawn_pending_pair(self):
        with temp_dir_closing_databases() as tmp:
            tracker.DB_PATH = Path(tmp) / "tracker.sqlite3"
            processes = {}

            def launch(*args, **kwargs):
                self.assertEqual(kwargs["env"][tracker._START_TOKEN_ENV], "b" * 32)
                processes.update({2001: self.commands(), 2002: self.commands()})
                # The worker has claimed its PID, but cold initialization has
                # not published a ready handshake before the first timeout.
                tracker._write_tracker_pid(2002)
                return MagicMock(pid=2001)

            with patch.object(tracker, "_process_table", side_effect=lambda: dict(processes)), \
                    patch.object(tracker, "_process_command", side_effect=processes.get), \
                    patch.object(tracker, "_macos_process_identity", side_effect=self.identity), \
                    patch.object(tracker, "_tracker_runtime_fingerprint", return_value="a" * 64), \
                    patch.object(tracker.secrets, "token_hex", return_value="b" * 32), \
                    patch.object(tracker.subprocess, "Popen", side_effect=launch) as spawn, \
                    patch.object(tracker, "_stop_tracker_daemons", return_value=[]) as stop, \
                    patch.object(tracker.time, "sleep"), \
                    patch.object(tracker.time, "monotonic", side_effect=[10, 12]), \
                    patch.object(tracker, "get_status", return_value={"ok": True, "data": {"running": True}}):
                first = tracker.start_tracking()
                self.assertFalse(first["ok"])
                self.assertIn("preparing", first["error"])
                spawn.assert_called_once()
                self.assertTrue(tracker.pending_path().exists())
                self.assertTrue(tracker._pending_mac_start(dict(processes), "a" * 64))
                stop.reset_mock()
                spawn.reset_mock()

                retry = tracker.start_tracking()
                self.assertFalse(retry["ok"])
                stop.assert_not_called()
                spawn.assert_not_called()
                self.assertEqual(tracker._read_tracker_pid(), 2002)
                self.assertTrue(tracker.pending_path().exists())
                self.assertFalse(tracker.ready_path().exists())

    def start_over_leftover(self, tmp, leftover, *, published=True):
        """Start while processes of an earlier launch outlive its PID or readiness."""
        self.seed_project(tmp)
        processes = {pid: self.commands() for pid in leftover}

        def identity(pid):
            # The supervisor of a lone worker has exited and launchd adopted it.
            return (222, 1) if pid == 2002 and 2001 not in leftover else self.identity(pid)

        def stop(pids, **_):
            for pid in pids:
                processes.pop(pid, None)
                tracker._remove_pid_record_if_owned(pid)
            return []

        def launch(*args, **kwargs):
            processes.update({3001: self.commands(), 3002: self.commands()})
            tracker._write_tracker_pid(3002)
            record = self.ready(pid=3002, parent=3001, token="c" * 32)
            record.update(birth=444, parentBirth=333)
            tracker.ready_path().write_text(json.dumps(record), encoding="utf-8")
            return MagicMock(pid=3001)

        with patch.object(tracker, "_macos_process_identity", side_effect=self.identity):
            tracker._write_pending_mac_start(2001, "a" * 64, "b" * 32)
            if published:
                tracker._write_tracker_pid(2002)
                with patch.dict(os.environ, {tracker._START_TOKEN_ENV: "b" * 32}):
                    tracker._publish_tracker_ready(2002, "a" * 64)
        if leftover != (2002,):
            tracker._remove_pid_record_if_owned(2002)
        with patch.object(tracker, "_process_table", side_effect=lambda **_: dict(processes)), \
                patch.object(tracker, "_process_command", side_effect=lambda pid, **_: processes.get(pid)), \
                patch.object(tracker, "_process_exists", side_effect=lambda pid: pid in processes), \
                patch.object(tracker, "_macos_process_identity", side_effect=identity), \
                patch.object(tracker, "_tracker_runtime_fingerprint", return_value="a" * 64), \
                patch.object(tracker, "_running_daemon_matches_current_runtime",
                             side_effect=lambda pid, _db: pid == 3002), \
                patch.object(tracker, "_stop_tracker_daemons", side_effect=stop) as stopped, \
                patch.object(tracker.secrets, "token_hex", return_value="c" * 32), \
                patch.object(tracker.time, "sleep"), \
                patch.object(tracker, "accessibility_granted", return_value=False), \
                patch.object(tracker.subprocess, "Popen", side_effect=launch) as spawn:
            with self.assertRaises(TrackerRequestFileUnavailable):
                tracker.database()
            result = tracker.start_tracking()
            projects = tracker.get_projects({}) if result["ok"] else None
        return result, stopped, spawn, projects

    def test_start_replaces_a_finished_launch_that_lost_its_pid_or_supervisor(self):
        for name, leftover in (("exiting supervisor", (2001,)), ("PID record lost", (2001, 2002)),
                               ("orphaned worker", (2002,))):
            with self.subTest(name=name), temp_dir_closing_databases() as tmp:
                result, stopped, spawn, projects = self.start_over_leftover(tmp, leftover)
                self.assertTrue(result["ok"], result)
                stopped.assert_called_once_with(list(leftover))
                spawn.assert_called_once()
                self.assertIn("kept", [project["id"] for project in projects["data"]])

    def test_start_still_waits_for_a_launch_that_never_published_readiness(self):
        with temp_dir_closing_databases() as tmp:
            result, stopped, spawn, _ = self.start_over_leftover(tmp, (2001,), published=False)
            self.assertIn("still preparing", result["error"])
            stopped.assert_not_called()
            spawn.assert_not_called()

    def test_readiness_marks_only_its_own_pending_launch_and_stays_private(self):
        with temp_dir_closing_databases() as tmp:
            tracker.DB_PATH = Path(tmp) / "tracker.sqlite3"
            tracker.DB_PATH.touch()
            tracker._write_tracker_pid(2002)
            with patch.object(tracker, "_macos_process_identity", side_effect=self.identity):
                for token, marked in (("c" * 32, None), ("b" * 32, True)):
                    tracker._write_pending_mac_start(2001, "a" * 64, "b" * 32)
                    with patch.dict(os.environ, {tracker._START_TOKEN_ENV: token}):
                        tracker._publish_tracker_ready(2002, "a" * 64)
                    record = json.loads(tracker.pending_path().read_text(encoding="utf-8"))
                    self.assertIs(record.get("published"), marked)
                    self.assertEqual(record["startToken"], "b" * 32)
                    self.assertEqual(tracker.pending_path().stat().st_mode & 0o777, 0o600)
                # A failed mark must never cost the daemon its readiness.
                tracker._write_pending_mac_start(2001, "a" * 64, "b" * 32)
                with patch.dict(os.environ, {tracker._START_TOKEN_ENV: "b" * 32}), \
                        patch.object(tracker.os, "replace", side_effect=OSError("disk full")):
                    tracker._publish_tracker_ready(2002, "a" * 64)
                self.assertIsNotNone(tracker._ready_mac_worker(2002, start_token="b" * 32))
                self.assertEqual([p.name for p in tracker.state_dir().glob("*.tmp")], [])

    def test_stop_cleans_pending_start_only_after_physical_pair_is_gone(self):
        for still_running in (True, False):
            with self.subTest(still_running=still_running), temp_dir_closing_databases() as tmp:
                tracker.DB_PATH = Path(tmp) / "tracker.sqlite3"
                pair = {2001: self.commands(), 2002: self.commands()}
                tracker._write_tracker_pid(2002)
                with patch.object(tracker, "_macos_process_identity", side_effect=self.identity):
                    tracker._write_pending_mac_start(2001, "a" * 64, "b" * 32)
                with patch.object(tracker, "_process_table", side_effect=[pair, pair if still_running else {}]), \
                        patch.object(tracker, "_stop_tracker_daemons", return_value=[]) as stop, \
                        patch.object(tracker, "get_status", return_value={"ok": True, "data": {"running": False}}), \
                        patch.object(tracker, "database", return_value=MagicMock()), \
                        patch.object(tracker, "reset_foreground_audio_diagnostics"):
                    result = tracker.stop_tracking()
                stop.assert_called_once_with([2001, 2002])
                self.assertEqual(result["ok"], not still_running)
                self.assertEqual(tracker.pending_path().exists(), still_running)

    def test_stop_uses_both_physical_processes_not_logical_worker_only(self):
        with temp_dir_closing_databases() as tmp:
            tracker.DB_PATH = Path(tmp) / "tracker.sqlite3"
            TrackerDatabase(tracker.DB_PATH, perform_maintenance=False).close()
            tracker._write_tracker_pid(2002)
            with patch.object(tracker, "_process_table", side_effect=[{2001: self.commands(), 2002: self.commands()}, {}, {}]), \
                    patch.object(tracker, "_stop_tracker_daemons", return_value=[]) as stop, \
                    patch.object(tracker, "get_status", return_value={"ok": True, "data": {"running": False}}), \
                    patch.object(tracker, "reset_foreground_audio_diagnostics"):
                self.assertTrue(tracker.stop_tracking()["ok"])
                stop.assert_called_once_with([2001, 2002])

    def test_cold_requests_reject_a_replacement_when_the_live_workers_state_moved(self):
        with temp_dir_closing_databases() as tmp:
            root = Path(tmp)
            live = root / "live"
            parked = root / "parked"
            replacement = root / "replacement"
            tracker.DB_PATH = live / "tracker.sqlite3"

            def seed(path, label):
                db = TrackerDatabase(path, perform_maintenance=False)
                db.save_project({"id": label, "name": label})
                db.close()
                return path.stat().st_ino

            original_file = seed(tracker.DB_PATH, "original")
            replacement_file = seed(replacement / tracker.DB_PATH.name, "replacement")
            tracker._write_tracker_pid(2002)
            tracker.ready_path().write_text(json.dumps(self.ready()), encoding="utf-8")
            live.rename(parked)
            replacement.rename(live)
            command = self.commands()
            with patch.object(tracker, "_process_table", return_value={2002: command}), \
                    patch.object(tracker, "_process_command", return_value=command), \
                    patch.object(tracker, "_process_exists", return_value=True), \
                    patch.object(tracker, "_macos_process_identity", side_effect=self.identity):
                with self.assertRaises(TrackerRequestFileUnavailable):
                    tracker.get_projects({})
                with self.assertRaises(TrackerRequestFileUnavailable):
                    tracker.save_project({"id": "unexpected", "name": "unexpected"})
                self.assertEqual(tracker.DB_PATH.stat().st_ino, replacement_file)
                untouched = TrackerDatabase(tracker.DB_PATH, read_only=True)
                self.assertEqual([p["id"] for p in untouched.get_projects()], ["replacement"])
                untouched.close()

                live.rename(replacement)
                parked.rename(live)
                self.assertEqual(tracker.DB_PATH.stat().st_ino, original_file)
                self.assertEqual([p["id"] for p in tracker.get_projects({})["data"]], ["original"])
                self.assertTrue(tracker.save_project({"id": "restored", "name": "restored"})["ok"])
                self.assertEqual(tracker.DB_PATH.stat().st_ino, original_file)

    def test_source_and_windows_never_request_frozen_runtime_reset(self):
        with patch.object(sys, "frozen", False):
            self.assertEqual(tracker._detached_spawn_kwargs(), {"start_new_session": True})
        with patch.object(sys, "platform", "win32"), patch.object(
            tracker.subprocess, "DETACHED_PROCESS", 8, create=True
        ), patch.object(tracker.subprocess, "CREATE_NEW_PROCESS_GROUP", 512, create=True):
            self.assertEqual(tracker._detached_spawn_kwargs(), {"creationflags": 520})

    def test_start_waits_for_its_worker_token_even_if_status_would_report_running(self):
        with temp_dir_closing_databases() as tmp:
            tracker.DB_PATH = Path(tmp) / "tracker.sqlite3"
            db = MagicMock()
            db.get_meta.return_value = "a" * 64

            def launch(*args, **kwargs):
                self.assertEqual(kwargs["env"][tracker._START_TOKEN_ENV], "b" * 32)
                self.assertEqual(kwargs["env"]["PYINSTALLER_RESET_ENVIRONMENT"], "1")
                self.assertEqual(kwargs["env"]["DRIFTY_TRACKER_APP_PID"], "99")
                self.assertEqual(kwargs["env"]["DRIFTY_TRACKER_APP_CREATION_TIME"], "123")
                tracker._write_tracker_pid(2002)
                return MagicMock(pid=2001)

            with patch.dict(os.environ, {"DRIFTY_TRACKER_APP_PID": "99",
                                         "DRIFTY_TRACKER_APP_CREATION_TIME": "123"}), \
                    patch.object(tracker, "_process_table", return_value={}), \
                    patch.object(tracker, "_process_command", return_value=self.commands()), \
                    patch.object(tracker.subprocess, "Popen", side_effect=launch), \
                    patch.object(tracker.secrets, "token_hex", return_value="b" * 32), \
                    patch.object(tracker, "_read_tracker_ready", side_effect=[self.ready(token="old"), self.ready(), self.ready()]), \
                    patch.object(tracker, "_macos_process_identity", side_effect=self.identity), \
                    patch.object(tracker, "_tracker_runtime_fingerprint", return_value="a" * 64), \
                    patch.object(tracker, "database", return_value=db), \
                    patch.object(tracker, "get_status", return_value={"ok": True, "data": {"running": True}}) as status, \
                    patch.object(tracker.time, "sleep") as sleep:
                self.assertTrue(tracker.start_tracking()["ok"])
                self.assertEqual(sleep.call_count, 2)
                status.assert_called_once_with()

    def test_start_timeout_never_returns_success_for_unpacking_supervisor(self):
        with temp_dir_closing_databases() as tmp:
            tracker.DB_PATH = Path(tmp) / "tracker.sqlite3"
            with patch.object(tracker, "_process_table", return_value={}), \
                    patch.object(tracker.subprocess, "Popen", return_value=MagicMock(pid=2001)), \
                    patch.object(tracker, "_macos_process_identity", side_effect=self.identity), \
                    patch.object(tracker, "_tracker_runtime_fingerprint", return_value="a" * 64), \
                    patch.object(tracker.time, "sleep"), \
                    patch.object(tracker.time, "monotonic", side_effect=[10, 12]), \
                    patch.object(tracker, "get_status", return_value={"ok": True, "data": {"running": True}}) as status:
                result = tracker.start_tracking()
                self.assertFalse(result["ok"])
                self.assertIsNone(result["data"])
                self.assertIn("preparing", result["error"])
                status.assert_not_called()

    def test_two_independent_generations_cannot_be_folded_into_one(self):
        with temp_dir_closing_databases() as tmp:
            tracker.DB_PATH = Path(tmp) / "tracker.sqlite3"
            command = self.commands()
            db = MagicMock()
            db.get_meta.return_value = "a" * 64
            with patch.object(tracker, "_process_table", return_value={pid: command for pid in [2001, 2002, 3001, 3002]}), \
                    patch.object(tracker, "_process_command", return_value=command), \
                    patch.object(tracker, "_read_tracker_pid", return_value=2002), \
                    patch.object(tracker, "_read_tracker_ready", return_value=self.ready(), create=True), \
                    patch.object(tracker, "_macos_process_identity", side_effect=self.identity, create=True), \
                    patch.object(tracker, "_tracker_runtime_fingerprint", return_value="a" * 64), \
                    patch.object(tracker, "database", return_value=db):
                self.assertFalse(tracker.verify_current_runtime_running()["data"])

    def test_reused_worker_pid_is_not_a_ready_generation(self):
        with temp_dir_closing_databases() as tmp:
            tracker.DB_PATH = Path(tmp) / "tracker.sqlite3"
            db = MagicMock()
            db.get_meta.return_value = "a" * 64
            with patch.object(tracker, "_process_table", return_value={2002: self.commands()}), \
                    patch.object(tracker, "_process_command", return_value=self.commands()), \
                    patch.object(tracker, "_read_tracker_pid", return_value=2002), \
                    patch.object(tracker, "_read_tracker_ready", return_value=self.ready(), create=True), \
                    patch.object(tracker, "_macos_process_identity", return_value=(999, 2001), create=True), \
                    patch.object(tracker, "_tracker_runtime_fingerprint", return_value="a" * 64), \
                    patch.object(tracker, "database", return_value=db):
                self.assertFalse(tracker.verify_current_runtime_running()["data"])


if __name__ == "__main__":
    unittest.main()
