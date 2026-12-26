import sqlite3
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
from uuid import UUID

from app.storage import sync_push_recovery
from app.storage.db import TrackerDatabase


def uid(number):
    return str(UUID(int=number))


class PushRecoveryTests(TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / "tracker.sqlite3"
        self.db = TrackerDatabase(self.path, perform_maintenance=False)
        self.addCleanup(self.db.close)
        self.db.set_sync_state({"sync_account_id": uid(11), "sync_device_id": uid(12), "sync_generation": "1"})
        for number, title in enumerate(("one", "bad\x00title", r"literal \u0000"), 1):
            self.db.insert_segment({
                "segment_uid": uid(number), "app_name": "Fixture Editor", "window_title": title,
                "started_at": "2026-10-23T10:00:00Z", "ended_at": "2026-10-23T10:01:00Z",
                "duration_seconds": 60,
            })

    def recover(self, before=0, through=3, held=None, sent=None, **overrides):
        return sync_push_recovery.commit(self.db, {}, {
            "accountId": uid(11), "deviceId": uid(12), "generation": 1, "beforeSeq": before, "throughSeq": through,
            "held": [{"uid": uid(2), "seq": 2}] if held is None else held,
            "sent": [{"uid": uid(1), "seq": 1}, {"uid": uid(3), "seq": 3}] if sent is None else sent,
            "deletionUids": [], **overrides,
        })

    def test_restart_keeps_original_and_old_outbox_can_still_find_it(self):
        self.assertEqual(self.recover()["pushRecovery"], {"scanSeq": 3, "pushedSeq": 1, "heldCount": 1})
        with closing(TrackerDatabase(self.path, perform_maintenance=False)) as reopened:
            snapshot = reopened.get_sync_state()
            self.assertEqual(snapshot["pushRecovery"], {"scanSeq": 3, "heldCount": 1})
            items = reopened.get_sync_outbox(int(snapshot["state"]["sync_push_seq"]), hot_grace_seconds=0)["items"]
            self.assertEqual(items[0]["windowTitle"], "bad\x00title")
            self.assertEqual(reopened.get_sync_outbox(3, hot_grace_seconds=0)["items"], [])

    def test_interrupted_commit_rolls_back_and_retry_uses_the_same_checkpoint(self):
        with patch.object(self.db, "set_sync_state", side_effect=sqlite3.OperationalError("fixture write error")):
            with self.assertRaises(sqlite3.OperationalError):
                self.recover()
        self.assertNotIn("pushRecovery", self.db.get_sync_state())
        self.assertEqual(self.recover()["pushRecovery"]["heldCount"], 1)
        self.assertEqual(self.recover(), {"written": 0})

    def test_a_changed_held_row_is_retried_by_sequence_and_its_hold_can_clear(self):
        self.recover()
        with self.db.connect() as conn:
            conn.execute("UPDATE activity_segments SET window_title='ordinary revised title' WHERE segment_uid=?", (uid(2),))
        row, = self.db.get_sync_outbox(3, hot_grace_seconds=0)["items"]
        self.assertEqual(row["syncSeq"], 4)
        state = self.recover(3, 4, [], [{"uid": uid(2), "seq": 4}])["pushRecovery"]
        self.assertEqual(state, {"scanSeq": 4, "pushedSeq": 4, "heldCount": 0})
        self.assertNotIn("pushRecovery", self.db.get_sync_state())

    def test_deletion_and_scope_change_clear_only_the_recovery_bookkeeping(self):
        self.recover()
        with self.db.connect() as conn:
            row_id = conn.execute("SELECT id FROM activity_segments WHERE segment_uid=?", (uid(2),)).fetchone()[0]
        self.db.delete_activity_segments([str(row_id)])
        self.assertEqual(self.db.get_sync_state()["pushRecovery"]["heldCount"], 0)
        deletion, = self.db.get_pending_sync_deletions()
        self.recover(3, 3, [], [], deletionUids=[deletion["deletionUid"]])
        self.assertEqual(self.db.get_pending_sync_deletions(), [])
        self.db.set_sync_state({"sync_account_id": uid(13), "sync_push_seq": None})
        self.assertEqual(self.recover(3, 3, [], []), {"written": 0})
        self.assertNotIn("pushRecovery", self.db.get_sync_state())
