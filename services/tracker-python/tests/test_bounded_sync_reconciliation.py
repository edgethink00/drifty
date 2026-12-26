from datetime import datetime, timedelta, timezone
from pathlib import Path
import tempfile
import unittest

from app.storage.db import TrackerDatabase

from app.storage.bounded_sync_reconciliation import (
    Fragment, OriginSnapshot, ReconciliationRequired, plan_origin_repair,
)


class BoundedSyncReconciliationTests(unittest.TestCase):
    root = '64000000-0000-4000-8000-000000000001'
    t = datetime(2026, 12, 26, 10, 10, tzinfo=timezone.utc)

    def time(self, seconds):
        return self.t + timedelta(seconds=seconds)

    def snapshot(self, end, samples, start=-10):
        return OriginSnapshot(self.root, self.time(start), self.time(end), samples)

    def test_newer_offline_end_keeps_the_local_suffix_without_cloud_duplicates(self):
        cut = [(self.time(0), self.time(600))]
        old = plan_origin_repair(self.snapshot(610, 310), [], cut).replacement
        repair = plan_origin_repair(self.snapshot(620, 630), old, cut)
        self.assertEqual(repair.expected, old)
        left, right = repair.replacement
        self.assertEqual(left.uid, '557036dd-0586-5498-a5ea-3da830369c8b')  # PostgreSQL fixture parity
        self.assertEqual((left.uid, left.samples), (old[0].uid, 10))
        self.assertEqual((right.start, right.end, right.samples), (self.time(600), self.time(620), 20))
        self.assertNotEqual(right.uid, old[1].uid)
        # Retrying an already committed replacement requires no content change.
        retry = plan_origin_repair(self.snapshot(620, 630), repair.replacement, cut)
        self.assertEqual(retry.expected, retry.replacement)

    def test_incomplete_origin_snapshot_does_not_discard_existing_cloud_suffix(self):
        cut = [(self.time(0), self.time(600))]
        cloud = plan_origin_repair(self.snapshot(620, 630), [], cut).replacement
        with self.assertRaisesRegex(ReconciliationRequired, 'does not cover'):
            plan_origin_repair(self.snapshot(610, 620), cloud, cut)

    def test_multi_cut_reordering_and_first_point_do_not_refill_a_hole(self):
        first = (self.time(0), self.time(600))
        second = (self.time(300), self.time(900))
        third = (self.time(916), self.time(1516))
        origin = self.snapshot(1600, 700)
        cloud = plan_origin_repair(self.snapshot(1600, 500), [], [second]).replacement
        result = plan_origin_repair(origin, cloud, [first, second, third, second])
        self.assertEqual(result, plan_origin_repair(origin, reversed(cloud), [third, second, first]))
        self.assertEqual([(row.start, row.end) for row in result.replacement],
            [(self.time(-10), self.time(0)), (self.time(900), self.time(916)), (self.time(1516), self.time(1600))])
        self.assertEqual(plan_origin_repair(self.snapshot(0, 0, start=0), [], [first]).replacement, ())
        tail = plan_origin_repair(self.snapshot(-2, 5, start=-2), [], [first]).replacement
        self.assertEqual(tail[0].samples, 2)
        self.assertEqual(tail[0].end, self.time(0))

    def test_two_staged_sqlite_devices_match_the_planned_offline_extension(self):
        with tempfile.TemporaryDirectory() as directory:
            def stored_fragments(name, snapshot):
                db = TrackerDatabase(Path(directory) / name, perform_maintenance=False)
                try:
                    with db.connect() as conn:
                        conn.execute('''INSERT INTO activity_segments
                            (segment_uid,started_at,ended_at,duration_seconds,app_name,platform,source)
                            VALUES (?, ?, ?, ?, 'Synthetic', 'macos', 'accessibility')''',
                            (snapshot.root_uid, snapshot.started_at.isoformat(),
                             snapshot.observed_end.isoformat(), snapshot.sample_seconds))
                    db._cut_bounded_history_local(self.time(0).isoformat(), self.time(600).isoformat())
                    db.close()
                    with db.connect() as conn:
                        return tuple(Fragment(uid, datetime.fromisoformat(start), datetime.fromisoformat(end), samples)
                                     for uid, start, end, samples in conn.execute('''
                            SELECT segment_uid, started_at, ended_at, duration_seconds
                            FROM activity_segments ORDER BY started_at'''))
                finally:
                    db.close()
            cloud_copy = stored_fragments('cloud-fixture.db', self.snapshot(610, 310))
            offline_copy = stored_fragments('offline-fixture.db', self.snapshot(620, 630))
            repair = plan_origin_repair(self.snapshot(620, 630), cloud_copy, [(self.time(0), self.time(600))])
            self.assertEqual((repair.expected, repair.replacement), (cloud_copy, offline_copy))

    def test_foreign_and_duplicate_cloud_fragments_are_not_replaced(self):
        cut = [(self.time(0), self.time(600))]
        row = Fragment('64000000-0000-4000-8000-000000000002', self.time(-10), self.time(0), 10)
        with self.assertRaisesRegex(ReconciliationRequired, 'belong to this root'):
            plan_origin_repair(self.snapshot(610, 620), [row], cut)
        old = plan_origin_repair(self.snapshot(610, 620), [], cut).replacement
        with self.assertRaisesRegex(ReconciliationRequired, 'belong to this root'):
            plan_origin_repair(self.snapshot(610, 620), [*old, old[0]], cut)
