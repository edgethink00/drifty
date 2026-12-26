from __future__ import annotations

import json
import sqlite3
import subprocess
import sys
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from app import main
from app.storage.db import TrackerDatabase
from app.storage.screen_activity_deletions import collect_deletion_effects, current_deletion_effects
from app.tracker.capture_contract import Snapshot


class ScreenActivityDeletionTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.db = TrackerDatabase(Path(temp.name) / "tracker.sqlite3", perform_maintenance=False)
        self.addCleanup(self.db.close)
        self.database = patch("app.main.database", return_value=self.db)
        self.database.start()
        self.addCleanup(self.database.stop)

    def capture(self, at, name="Owned Editor"):
        self.db.record_snapshot(Snapshot(at, name, "owned." + name, "Owned QA", "qa"), 5)
        return str(self.db.connect().execute("SELECT MAX(id) FROM activity_segments").fetchone()[0])

    def request(self, command, payload, *, private=True):
        request = {"command": command, "payload": payload}
        if private:
            request["screenContextDeletionEffects"] = True
        return main._dispatch(request)

    def test_bounded_recovery_pipe_inspects_lost_reply_without_repeating_the_write(self):
        self.capture('2026-12-26T10:01:00+00:00')
        identity = {'requestUid': '8fce7064-495b-4b1d-8c0f-680a6cb2e3c0',
                    'start': '2026-12-26T10:00:00Z', 'end': '2026-12-26T10:10:00Z'}
        command = 'bounded_screen_recovery'
        with self.assertRaisesRegex(ValueError, 'invalid_bounded'):
            self.request(command, {**identity, 'operation': 'commit'}, private=False)
        self.assertNotIn(command, main.COMMANDS)
        self.assertEqual(self.request(command, {**identity, 'operation': 'inspect'})['data']['state'], 'absent')
        self.assertEqual(self.request(command, {**identity, 'operation': 'prepare'})['data']['state'], 'prepared')
        self.request(command, {**identity, 'operation': 'commit'})  # discard reply
        self.db.close()
        with patch.object(self.db, '_cut_bounded_history_local', side_effect=AssertionError('must not recut')):
            self.assertEqual(self.request(command, {**identity, 'operation': 'inspect'})['data']['state'], 'committed')
            with self.assertRaisesRegex(ValueError, 'changed its window'):
                self.request(command, {**identity, 'operation': 'acknowledge',
                    'start': '2026-12-26T10:01:00Z', 'end': '2026-12-26T10:11:00Z'})
            self.assertEqual(self.request(command, {**identity, 'operation': 'acknowledge'})['data']['state'], 'acknowledged')
        self.assertEqual(self.db.connect().execute('SELECT COUNT(*) FROM activity_segments').fetchone()[0], 0)

    def test_forced_tracker_exit_after_commit_before_reply_leaves_a_receipt(self):
        self.assert_forced_tracker_exit('commit', 'committed', 0)

    def test_forced_tracker_exit_before_commit_cancels_and_rejects_a_late_commit(self):
        self.assert_forced_tracker_exit('prepare', 'prepared', 1)

    def test_forced_tracker_exit_after_sqlite_writes_before_commit_rolls_back(self):
        self.assert_forced_tracker_exit('commit', 'prepared', 1, interrupt=True)

    def assert_forced_tracker_exit(self, operation, expected, count, *, interrupt=False):
        self.capture('2026-12-26T10:01:00+00:00')
        path = self.db.path
        observed = path.parent / 'transition-observed'
        identity = {'requestUid': '60ed0e36-7896-44b2-a0e4-3070a1cd2bd6',
                    'start': '2026-12-26T10:00:00Z', 'end': '2026-12-26T10:10:00Z'}
        command = 'bounded_screen_recovery'
        if operation == 'commit':
            self.request(command, {**identity, 'operation': 'prepare'})
        self.db.close()
        request = {'command': command, 'screenContextDeletionEffects': True,
                   'payload': {**identity, 'operation': operation}}
        child = subprocess.Popen([sys.executable, '-c', '''
import json, sys, time
from pathlib import Path
from app import main
from app.storage.db import TrackerDatabase
from app.storage import bounded_history_store
main.database = lambda: TrackerDatabase(Path(sys.argv[1]), perform_maintenance=False)
def hold(*unused):
    Path(sys.argv[3]).touch()
    time.sleep(60)
if sys.argv[4] == 'True':
    bounded_history_store.stage_screen_receipt = hold
main._dispatch(json.loads(sys.argv[2]))
hold()
''', str(path), json.dumps(request), str(observed), str(interrupt)])
        try:
            until = time.monotonic() + 20
            while not observed.exists() and child.poll() is None and time.monotonic() < until:
                time.sleep(0.02)
            self.assertTrue(observed.exists(), 'tracker did not reach commit boundary')
        finally:
            if child.poll() is None:
                child.kill()
            child.wait(timeout=5)
        self.assertEqual(self.request(command, {**identity, 'operation': 'inspect'})['data']['state'], expected)
        if expected == 'prepared':
            swapped = TrackerDatabase(path.with_name('other.sqlite3'), perform_maintenance=False)
            try:
                with patch('app.main.database', return_value=swapped):
                    self.assertEqual(self.request(command, {**identity, 'operation': 'cancel'})['data']['state'], 'absent')
            finally:
                swapped.close()
            self.assertEqual(self.request(command, {**identity, 'operation': 'cancel'})['data']['state'], 'cancelled')
            with self.assertRaisesRegex(ValueError, 'not prepared'):
                self.request(command, {**identity, 'operation': 'commit'})
            self.assertEqual(self.request(command, {**identity, 'operation': 'inspect'})['data']['state'], 'cancelled')
        else:
            self.assertEqual(self.request(command, {**identity, 'operation': 'cancel'})['data']['state'], 'committed')
        self.assertEqual(self.db.connect().execute('SELECT COUNT(*) FROM activity_segments').fetchone()[0], count)

    def effects(self, response):
        self.assertTrue(response["ok"])
        return response["screenContextDeletionEffects"]

    def test_selected_ids_return_only_actual_transaction_deletions_and_normal_data_is_unchanged(self):
        first = self.capture("2026-10-20T10:00:00+00:00")
        keep = self.capture("2026-10-20T10:00:10+00:00", "Keep")
        self.db.connect().execute(f"""CREATE TRIGGER owned_ignore_delete BEFORE DELETE ON activity_segments
            WHEN OLD.id={int(keep)} BEGIN SELECT RAISE(IGNORE); END""")
        result = self.request("delete_activity_segments", {"ids": [first, keep, "999999"]})
        self.assertEqual(result["data"], {"deleted": 1})
        self.assertEqual(self.effects(result), {"version": 1, "recordIds": [first], "overflow": False})
        self.assertEqual(self.db.connect().execute("SELECT COUNT(*) FROM activity_segments").fetchone()[0], 1)
        self.assertIsNone(current_deletion_effects())
        ordinary = self.request("delete_activity_segments", {"ids": []}, private=False)
        self.assertEqual(ordinary, {"ok": True, "data": {"deleted": 0}, "error": None})

    def test_range_receipt_covers_whole_overlapping_rows_and_preserves_touching_row(self):
        touching = self.capture("2026-10-20T10:00:00+00:00", "Touching")
        selected = self.capture("2026-10-20T10:00:10+00:00")
        self.capture("2026-10-20T10:00:20+00:00")
        # Ordinary tracking coalesces one row [10:00:10,10:00:20]; evidence at
        # 10:00:12 is outside this request but belongs to the deleted row.
        result = self.request("delete_history_range", {
            "start": "2026-10-20T10:00:19.999999+00:00", "end": "2026-10-20T10:00:21+00:00",
            "scopes": {"activity": True}})
        self.assertEqual(result["data"]["activitySegments"], 1)
        self.assertEqual(self.effects(result)["recordIds"], [selected])
        self.assertEqual([str(r[0]) for r in self.db.connect().execute("SELECT id FROM activity_segments")], [touching])

    def test_dry_run_and_metadata_only_scopes_report_no_activity_effect(self):
        self.capture("2026-10-20T10:00:00+00:00")
        for payload in [{"scopes": {"activity": True}, "dryRun": True},
                        {"scopes": {"aiClassifications": True}}, {"scopes": {"youtubeMetadata": True}}]:
            with self.subTest(payload=payload):
                result = self.request("delete_history_range", payload)
                self.assertEqual(self.effects(result), {"version": 1, "recordIds": [], "overflow": False})
                self.assertEqual(self.db.connect().execute("SELECT COUNT(*) FROM activity_segments").fetchone()[0], 1)

    def test_app_history_and_nested_sync_uid_deletion_share_the_same_receipt(self):
        first = self.capture("2026-10-20T10:00:00+00:00")
        second = self.capture("2026-10-20T10:00:10+00:00", "Second")
        result = self.request("delete_excluded_app_history", {"name": "Owned Editor"})
        self.assertEqual(self.effects(result)["recordIds"], [first])
        uid = self.db.connect().execute("SELECT segment_uid FROM activity_segments WHERE id=?", (second,)).fetchone()[0]
        result = self.request("apply_synced_deletions", {"deletions": [{
            "deletionUid": "owned-screen-delete-receipt", "kind": "uids", "segmentUids": [uid]}]})
        self.assertEqual(result["data"]["applied"], 1)
        self.assertEqual(self.effects(result)["recordIds"], [second])

    def test_overflow_is_explicit_and_never_a_partial_success_list(self):
        ids = [self.capture(f"2026-10-20T10:00:{i * 10:02d}+00:00", str(i)) for i in range(3)]
        with patch("app.storage.screen_activity_deletions.MAX_DELETED_RECORD_IDS", 2):
            result = self.request("delete_activity_segments", {"ids": ids})
        self.assertEqual(result["data"], {"deleted": 3})
        self.assertEqual(self.effects(result), {"version": 1, "recordIds": [], "overflow": True})

    def test_context_does_not_leak_to_another_request_or_thread(self):
        with collect_deletion_effects() as outer:
            self.assertIs(current_deletion_effects(), outer)
            with ThreadPoolExecutor(max_workers=1) as pool:
                self.assertIsNone(pool.submit(current_deletion_effects).result(timeout=2))
            with collect_deletion_effects() as inner:
                self.assertIs(current_deletion_effects(), inner)
            self.assertIs(current_deletion_effects(), outer)
        self.assertIsNone(current_deletion_effects())

    def test_private_errors_never_report_or_echo_and_unsupported_commands_do_not_run(self):
        request = {"command": "delete_activity_segments", "payload": {"ids": []},
                   "screenContextDeletionEffects": True}
        with patch("app.main.capture_tracker_exception") as report, \
                patch("app.main._write_response_line") as output, \
                patch.dict(main.COMMANDS, {"delete_activity_segments": lambda _: (_ for _ in ()).throw(
                    sqlite3.OperationalError("owned private diagnostic"))}):
            main.handle_request(json.dumps(request))
            response = json.loads(output.call_args[0][0])
        report.assert_not_called()
        self.assertEqual(response["error"], "screen_activity_deletion_unavailable")
        self.assertIsNone(current_deletion_effects())
        with patch.dict(main.COMMANDS, {"get_status": lambda _: self.fail("unsupported handler ran")}):
            with self.assertRaisesRegex(ValueError, "invalid_screen_activity_deletion_request"):
                self.request("get_status", {})


if __name__ == "__main__":
    unittest.main()
