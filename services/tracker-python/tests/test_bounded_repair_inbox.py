import json
import os
import subprocess
import sys
from pathlib import Path
import tempfile
import unittest
from dataclasses import replace
from unittest.mock import patch

from app.storage import bounded_repair_apply, bounded_repair_inbox as repair, bounded_sync_inbox as cut
from app.storage.bounded_sync_reconciliation import _uid
from app.storage.db import TrackerDatabase
from app.storage.timestamps import parse_iso_datetime as ts

USER = '64111111-1111-4111-8111-111111111111'
ORIGIN = '64311111-1111-4111-8111-111111111111'
PEER = '64322222-2222-4222-8222-222222222222'
ROOT = '64000000-0000-4000-8000-000000000001'
CUT = '64411111-1111-4111-8111-111111111111'
REPAIR = '64511111-1111-4111-8111-111111111111'


def at(mmss):
    return '2026-12-26T10:' + mmss + '+00:00'


def uid(start, end):
    return _uid(ROOT, ts(at(start)), ts(at(end)))


def fixture():
    cut_key = at('31:00') + '|' + CUT
    return {'syncGeneration': 1, 'cutHead': {'uid': CUT, 'cursor': cut_key}, 'rows': [{
        'requestUid': REPAIR, 'rootUid': ROOT, 'originDeviceId': ORIGIN, 'originRevision': 1,
        'serverUpdatedAt': at('32:00'), 'retiredIds': [uid('20:00', '20:10')],
        'replacementIds': [uid('09:50', '10:00'), uid('20:00', '20:20')],
        'replacements': [{'device_id': ORIGIN, 'segment_uid': uid(a, b), 'started_at': at(a), 'ended_at': at(b),
                          'duration_seconds': seconds, 'span_us': 630_000_000, 'sample_seconds': 500}
                         for a, b, seconds in [('09:50', '10:00', 7), ('20:00', '20:20', 15)]],
    }]}


class BoundedRepairInboxTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.db = TrackerDatabase(Path(temporary.name) / 'sync.sqlite3', perform_maintenance=False)
        self.addCleanup(self.db.close)
        self.scope = cut.Scope(USER, PEER, 1)
        self.db.set_sync_state({'sync_account_id': USER, 'sync_device_id': PEER, 'sync_generation': '1'})
        self.db.apply_synced_segments([{'segmentUid': ROOT, 'originDeviceId': ORIGIN, 'startedAt': at('09:50'),
                                        'endedAt': at('20:10'), 'durationSeconds': 310, 'appName': 'Synthetic editor'}])
        self.page = fixture()
        self.load_event()

    def load_event(self):
        self.delivery, self.rows = bounded_repair_apply.decode_event(self.page['rows'][0], self.page['cutHead'])
        self.cut = cut.Delivery(CUT, at('10:00'), at('20:00'), self.delivery.cut_head)

    def call(self, fn, *args):
        with self.db.connect() as conn:
            conn.execute('BEGIN IMMEDIATE')
            return fn(conn, self.scope, *args)

    def finish_cut(self, delivery=None, after=None):
        delivery = delivery or self.cut
        self.call(cut.stage, after, delivery)
        req = cut.receipt_uid(self.scope, delivery.uid)
        self.db._cut_bounded_history_local(delivery.start, delivery.end, request_uid=req, delivery_scope=self.scope)
        self.db._ack_bounded_history_screens(req)
        self.call(cut.finish, delivery.uid)

    def geometry(self):
        with self.db.connect() as conn:
            return [tuple(row) for row in conn.execute('SELECT id,segment_uid,duration_seconds FROM activity_segments ORDER BY started_at')]

    def run_success(self):
        self.db._stage_bounded_repair(self.scope, None, self.delivery)
        self.db.close()
        self.assertEqual(self.call(repair.load), (None, self.delivery))
        with self.assertRaisesRegex(ValueError, 'acknowledged cut head'):
            self.db._commit_bounded_repair(self.scope, self.delivery, self.rows)
        self.finish_cut()
        old = self.geometry()
        with patch.object(self.db, '_delete_project_windows_for_segment_ids', side_effect=RuntimeError('interrupted')):
            with self.assertRaisesRegex(RuntimeError, 'interrupted'):
                self.db._commit_bounded_repair(self.scope, self.delivery, self.rows)
        self.db.close()
        self.assertEqual(self.geometry(), old)
        self.assertEqual(self.call(repair.load), (None, self.delivery))
        self.assertEqual(self.db._commit_bounded_repair(self.scope, self.delivery, self.rows), self.delivery.cursor)
        self.db.close()
        self.assertEqual(self.call(repair.load), (self.delivery.cursor, None))
        self.assertEqual(self.geometry(), [(old[0][0], uid('09:50', '10:00'), 7), (old[1][0], uid('20:00', '20:20'), 15)])
        with self.assertRaisesRegex(ValueError, 'did not advance'):
            self.db._stage_bounded_repair(self.scope, self.delivery.cursor, self.delivery)

    def test_write_rollback_and_reopen_preserve_cursor_and_row_ids(self):
        self.run_success()

    def test_live_postgres_page_when_supplied(self):
        path = os.getenv('BOUND_REPAIR_QA_PAGE')
        if not path:
            self.skipTest('set BOUND_REPAIR_QA_PAGE to the synthetic postgres fixture output')
        self.page = json.loads(Path(path).read_text())
        self.load_event()
        self.run_success()

    def test_own_origin_acknowledges_exact_match_without_overwriting_local_rows(self):
        self.scope = cut.Scope(USER, ORIGIN, 1)
        self.db.set_sync_state({'sync_device_id': ORIGIN})
        with self.db.connect() as conn:
            conn.execute('UPDATE activity_segments SET origin_device_id=NULL,ended_at=?,duration_seconds=500 WHERE segment_uid=?',
                         (at('20:20'), ROOT))
        self.finish_cut()
        self.db.close()
        proof = self.db._read_bounded_origin(self.scope, ROOT)
        self.assertEqual(set(proof), {'rootUid', 'revision', 'startedAt', 'effectiveEnd', 'samples'})
        self.assertEqual(ts(proof['startedAt']), ts(at('09:50')))
        self.assertEqual(ts(proof['effectiveEnd']), ts(at('20:20')))
        self.assertEqual(proof['samples'], 500)
        self.assertGreater(proof['revision'], 0)
        self.db._stage_bounded_repair(self.scope, None, self.delivery)
        old = self.geometry()
        wrong = replace(self.rows, samples=400, fragments=tuple(replace(f, samples=n) for f,n in zip(self.rows.fragments,(6,12))))
        with self.assertRaisesRegex(ValueError, 'reconciliation_required'):
            self.db._commit_bounded_repair(self.scope, self.delivery, wrong)
        self.assertEqual(self.call(repair.load), (None, self.delivery))
        self.assertEqual(self.db._commit_bounded_repair(self.scope, self.delivery, self.rows), self.delivery.cursor)
        self.db.close()
        self.assertEqual(self.geometry(), old)
        with self.db.connect() as conn:
            self.assertEqual(conn.execute('SELECT count(*) FROM activity_segments WHERE origin_device_id IS NULL').fetchone()[0], 2)
        later_uid = '64433333-3333-4333-8333-333333333333'
        later = cut.Delivery(later_uid, at('00:00'), at('10:00'), at('34:00')+'|'+later_uid)
        self.finish_cut(later, self.cut.cursor)
        self.assertIsNone(self.db._read_bounded_origin(self.scope, ROOT))

    def test_process_exit_mid_replacement_rolls_back_then_allows_retry(self):
        self.finish_cut()
        self.db._stage_bounded_repair(self.scope, None, self.delivery)
        old = self.geometry()
        path = self.db.path
        self.db.close()
        child = subprocess.run([sys.executable, '-c', '''
import json, os, sys
from pathlib import Path
from app.storage import bounded_repair_apply
from app.storage.bounded_sync_inbox import Scope
from app.storage.db import TrackerDatabase
page = json.loads(sys.argv[2])
delivery, rows = bounded_repair_apply.decode_event(page['rows'][0], page['cutHead'])
class Interrupted(TrackerDatabase):
    def _delete_project_windows_for_segment_ids(self, conn, affected):
        assert len(affected) == 2
        os._exit(73)
db = Interrupted(Path(sys.argv[1]), perform_maintenance=False)
db._commit_bounded_repair(Scope(sys.argv[3],sys.argv[4],1), delivery, rows)
''', str(path), json.dumps(self.page), USER, PEER], timeout=20)
        self.assertEqual(child.returncode, 73)
        self.assertEqual(self.geometry(), old)
        self.assertEqual(self.call(repair.load), (None, self.delivery))
        self.assertEqual(self.db._commit_bounded_repair(self.scope, self.delivery, self.rows), self.delivery.cursor)

    def test_remote_rows_cannot_be_offered_as_origin_geometry(self):
        self.finish_cut()
        self.assertIsNone(self.db._read_bounded_origin(self.scope, ROOT))
        with self.assertRaisesRegex(ValueError, 'scope changed'):
            self.db._read_bounded_origin(cut.Scope(USER, ORIGIN, 1), ROOT)

    def test_missing_fragment_requires_exact_locally_acknowledged_cut_coverage(self):
        self.finish_cut()
        self.db._stage_bounded_repair(self.scope, None, self.delivery)
        right = self.rows.fragments[-1]
        reduced = replace(self.rows, fragments=self.rows.fragments[:1], removed=(right,))
        with self.assertRaisesRegex(ValueError, 'reconciliation_required'):
            self.db._commit_bounded_repair(self.scope, self.delivery, reduced)
        after_uid = '64422222-2222-4222-8222-222222222222'
        after = cut.Delivery(after_uid, at('20:00'), at('30:00'), at('33:00') + '|' + after_uid)
        newer = replace(self.delivery, cut_head=after.cursor)
        self.db._stage_bounded_repair(self.scope, None, newer)
        with self.assertRaisesRegex(ValueError, 'acknowledged cut head'):
            self.db._commit_bounded_repair(self.scope, newer, reduced)
        self.finish_cut(after, self.cut.cursor)
        self.db.close()
        self.assertEqual(self.db._commit_bounded_repair(self.scope, newer, reduced), newer.cursor)
        self.assertEqual([(uid, samples) for _, uid, samples in self.geometry()], [(self.delivery.replacements[0], 7)])

    def test_partially_superseded_repair_checks_exact_surviving_extent(self):
        self.finish_cut()
        self.db._stage_bounded_repair(self.scope, None, self.delivery)
        after_uid = '64422222-2222-4222-8222-222222222222'
        after = cut.Delivery(after_uid, at('20:10'), at('30:10'), at('33:00')+'|'+after_uid)
        self.finish_cut(after, self.cut.cursor)
        right = self.rows.fragments[-1]
        projected = replace(right, uid=uid('20:00','20:10'), end=ts(at('20:10')), samples=7)
        newer = replace(self.delivery, cut_head=after.cursor, retired=())
        self.db._stage_bounded_repair(self.scope, None, newer)
        self.db.close()
        reduced = replace(self.rows, fragments=self.rows.fragments[:1], projections=((right, projected),))
        false_projection = replace(reduced, projections=((right, replace(projected, end=ts(at('20:09')))),))
        with self.assertRaisesRegex(ValueError, 'reconciliation_required'):
            self.db._commit_bounded_repair(self.scope, newer, false_projection)
        self.assertEqual(self.call(repair.load), (None, newer))
        self.assertEqual(self.db._commit_bounded_repair(self.scope, newer, reduced), newer.cursor)
        self.assertEqual([(key, samples) for _, key, samples in self.geometry()],
                         [(self.delivery.replacements[0], 7), (projected.uid, 7)])

    def test_pending_event_cannot_switch_origin_or_rewind_cut_head(self):
        self.db._stage_bounded_repair(self.scope, None, self.delivery)
        for changed in (replace(self.delivery, origin=PEER),
                        replace(self.delivery, cut_head=at('30:00') + '|' + CUT),
                        replace(self.delivery, retired=())):
            with self.assertRaisesRegex(ValueError, 'delivery changed'):
                self.db._stage_bounded_repair(self.scope, None, changed)
        self.assertEqual(self.call(repair.load), (None, self.delivery))

    def test_conflict_never_mutates_or_acknowledges(self):
        self.finish_cut()
        self.db._stage_bounded_repair(self.scope, None, self.delivery)
        for invalid in (replace(self.rows, fragments=self.rows.fragments[:1]),
                        replace(self.rows, fragments=(*self.rows.fragments[:1], replace(self.rows.fragments[1], samples=10)))):
            before = self.geometry()
            with self.assertRaisesRegex(ValueError, 'reconciliation_required'):
                self.db._commit_bounded_repair(self.scope, self.delivery, invalid)
            self.assertEqual(self.geometry(), before)
            self.assertEqual(self.call(repair.load), (None, self.delivery))
        self.db.set_sync_state({'sync_generation': '2'})
        with self.assertRaisesRegex(ValueError, 'scope changed'):
            self.db._commit_bounded_repair(self.scope, self.delivery, self.rows)
