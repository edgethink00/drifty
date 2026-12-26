import json
import os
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

    def finish_cut(self):
        self.call(cut.stage, None, self.cut)
        req = cut.receipt_uid(self.scope, CUT)
        self.db._cut_bounded_history_local(self.cut.start, self.cut.end, request_uid=req, delivery_scope=self.scope)
        self.db._ack_bounded_history_screens(req)
        self.call(cut.finish, CUT)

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
