from contextlib import closing
from datetime import datetime, timedelta, timezone
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

from app.capture_platform import CAPTURE_PLATFORM
from app.storage import bounded_history_store, bounded_sync_inbox, screen_activity_binding, screen_activity_fence
from app.storage.database_maintenance import create_rotating_backup, database_backup_dir, prepare_database
from app.storage.db import ImportedActivitySegment, TrackerDatabase
from app.tracker.capture_contract import Snapshot
from app.tracker.capture_timeline import CaptureTiming, CaptureTrim
from app.tracker.youtube_metadata import YouTubeVideoMetadata


class BoundedHistoryStorageTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name) / 'tracker.sqlite3'
        self.db = TrackerDatabase(self.path, perform_maintenance=False)
        self.addCleanup(self.db.close)
        self.base = datetime(2026, 12, 26, 12, tzinfo=timezone.utc)

    def stamp(self, seconds):
        return (self.base + timedelta(seconds=seconds)).isoformat(timespec='microseconds')

    def cut(self, start=0):
        return self.db._cut_bounded_history_local(self.stamp(start), self.stamp(start + 600))

    def test_local_only_cut_allows_sign_in_without_sync_admission(self):
        self.row(10, 20, 10)
        self.db.set_sync_state({'sync_account_id': 'sign-in-only'})
        uid = 'ee000000-0000-4000-8000-000000000001'
        start, end = self.base, self.base + timedelta(minutes=10)
        self.db._transition_native_cut(uid, start, end, 'prepare')
        self.db._cut_bounded_history_local(start.isoformat(), end.isoformat(), request_uid=uid, require_prepared=True)
        self.assertEqual(self.query('SELECT segment_uid FROM activity_segments'), [])

    def test_previously_admitted_db_never_falls_back_to_local_only_cut(self):
        self.row(10, 20, 10)
        uid = 'ee000000-0000-4000-8000-000000000001'
        start, end = self.base, self.base + timedelta(minutes=10)
        self.db._transition_native_cut(uid, start, end, 'prepare')
        self.db.set_sync_state({'sync_account_id': 'first', 'sync_device_id': 'device', 'sync_generation': 1})
        # The account-transition path clears the live scope even though the
        # earlier cloud may still have the history.
        self.db.set_sync_state({'sync_account_id': 'second', 'sync_device_id': None, 'sync_generation': None})
        with self.assertRaisesRegex(ValueError, 'requires cloud delivery'):
            self.db._cut_bounded_history_local(start.isoformat(), end.isoformat(), request_uid=uid, require_prepared=True)
        with self.assertRaisesRegex(ValueError, 'requires cloud delivery'):
            self.db._transition_native_cut('ee000000-0000-4000-8000-000000000002', start, end, 'prepare')
        self.assertEqual(len(self.query('SELECT segment_uid FROM activity_segments')), 1)

    def row(self, start, end, samples, *, uid='fixture', video=None, source='accessibility'):
        with self.db.connect() as conn:
            return conn.execute('''INSERT INTO activity_segments
                (started_at, ended_at, duration_seconds, segment_uid, app_name, bundle_id,
                 window_title, platform, source, youtube_video_id)
                VALUES (?, ?, ?, ?, 'Synthetic', 'qa.synthetic', 'Window', 'macos', ?, ?)''',
                (self.stamp(start), self.stamp(end), samples, uid, source, video)).lastrowid

    def query(self, sql, *args):
        with self.db.connect() as conn:
            return [tuple(row) for row in conn.execute(sql, args)]

    def test_boundaries_related_state_and_day_totals(self):
        parent = self.row(-20, 630, 325, video='shared', source='external-history-import')
        expired = self.row(20, 30, 10, uid='inside', video='expired')
        before = self.row(-1, 0, 1, uid='before')
        after = self.row(600, 600, 0, uid='after')
        sliver = self.row(-1, .000001, 1, uid='microsecond')
        self.db.save_youtube_metadata(YouTubeVideoMetadata(video_id='shared'))
        self.db.save_youtube_metadata(YouTubeVideoMetadata(video_id='expired'))
        self.assertEqual(self.db.save_classifications([{
            'segmentId': str(parent), 'category': 'learning', 'productivity': 'focus', 'source': 'llm', 'aiResult': True,
        }]), 1)
        with self.db.connect() as conn:
            conn.execute("INSERT INTO activity_project_assignments(segment_id, source, assigned_at) VALUES (?, 'manual', ?)",
                         (parent, self.stamp(0)))
            conn.execute("INSERT INTO external_history_batches VALUES ('qa-batch', 'qa', ?)", (self.stamp(0),))
            conn.execute("INSERT INTO external_history_segments VALUES (?, 'qa-batch')", (parent,))
            conn.execute("INSERT INTO external_history_totals VALUES (?, 'Synthetic', 350, 'qa-batch')", (self.stamp(0),))
        self.assertEqual(self.db.save_project_window_assignments([{
            'windowId': 'derived', 'windowStartedAt': self.stamp(-20), 'windowEndedAt': self.stamp(30),
            'durationSeconds': 20, 'segmentOverlaps': [{'segmentId': str(parent), 'durationSeconds': 20}],
        }])['saved'], 1)
        result = self.cut()
        self.assertEqual(set(result.replacements), {parent, expired, sliver})
        self.assertEqual(result.replacements[expired], ())
        ids = [row.segment_id for row in result.replacements[parent]]
        self.assertEqual(ids[0], parent)
        self.assertEqual(self.query('SELECT id, started_at, ended_at, duration_seconds FROM activity_segments '
                                    "WHERE youtube_video_id='shared' ORDER BY id"), [
            (ids[0], self.stamp(-20), self.stamp(0), 10), (ids[1], self.stamp(600), self.stamp(630), 15),
        ])
        self.assertEqual(self.query('SELECT segment_id, source FROM activity_project_assignments ORDER BY segment_id'),
                         [(i, 'manual') for i in ids])
        self.assertEqual(self.query('SELECT segment_id, category FROM activity_classifications ORDER BY segment_id'),
                         [(i, 'learning') for i in ids])
        self.assertEqual(self.query('SELECT video_id FROM youtube_video_metadata'), [('shared',)])
        self.assertEqual(self.query('SELECT segment_id FROM external_history_segments ORDER BY segment_id'), [(i,) for i in ids])
        self.assertEqual(self.query('SELECT seconds FROM external_history_totals'), [(350,)])
        self.assertEqual(self.query('SELECT window_id FROM project_window_assignments'), [])
        self.assertEqual(self.query('SELECT id FROM activity_segments WHERE segment_uid IN (\'after\', \'before\') ORDER BY id'),
                         [(before,), (after,)])
        # Only the row with no surviving original id is announced as deleted.
        self.assertEqual(self.query('SELECT kind, segment_uids_json FROM sync_deletions'), [('uids', '["inside"]')])
        self.assertEqual(self.cut().replacements, {})

    def test_shortened_row_and_fence_reject_late_capture_and_idle_cleanup(self):
        parent = self.row(-4, 2, 6)
        with self.db.connect() as conn:
            current = CaptureTiming.from_row(conn.execute('SELECT * FROM activity_segments WHERE id=?', (parent,)).fetchone())
        old_cleanup = CaptureTrim(current, None)
        self.db.persist_capture_cleanup([old_cleanup])
        self.cut()
        self.db.trim_captured_segments([old_cleanup], require_capture_journal=True)
        self.assertFalse(self.query('SELECT * FROM pending_capture_cleanup'))

        def sample(at):
            return self.db.record_snapshot(Snapshot(observed_at=self.stamp(at), app_name='Synthetic',
                bundle_id='qa.synthetic', window_title='Window', source='accessibility'), 5, max_merge_gap_seconds=900)

        self.assertIsNone(sample(0))
        self.assertIsNone(sample(599.999999))
        self.assertIsNone(sample(30))
        self.assertIsNotNone(sample(600))
        self.assertEqual(self.query('SELECT started_at, ended_at, duration_seconds FROM activity_segments ORDER BY id'),
                         [(self.stamp(-4), self.stamp(0), 4), (self.stamp(600), self.stamp(600), 5)])
        self.assertIsNotNone(sample(-1))  # clock rollback to before the cut
        self.assertEqual(self.query('SELECT duration_seconds FROM activity_segments ORDER BY id')[-1], (1,))

    def test_late_browser_session_cannot_refill_cut_even_with_a_new_import_key(self):
        self.cut()

        def session(key, start, end, duration):
            return ImportedActivitySegment(import_key=key, started_at=self.stamp(start), ended_at=self.stamp(end),
                duration_seconds=duration, app_name='Synthetic Browser', bundle_id=None, window_title='QA',
                site_domain='example.invalid', site_title='QA', site_url='https://example.invalid/',
                youtube_video_id=None, youtube_playlist_id=None, youtube_is_shorts=None,
                browser_name='Synthetic Browser', site_source='browser-history-import', platform='macos',
                source='browser-history-import', confidence=.5, raw_context_json='{}')

        self.db.insert_imported_activity_segments([
            session('regrouped', 40, 50, 10), session('sample-tail', -10, 0, 11),
            session('inside-point', 0, 0, 0), session('starting-at-upper-bound', 600, 620, 20),
        ], self.stamp(660))
        self.assertEqual(self.query('SELECT import_key FROM browser_history_import_keys'), [('starting-at-upper-bound',)])
        self.assertEqual(self.query('SELECT started_at FROM activity_segments'), [(self.stamp(600),)])

    def test_recovery_cannot_return_pre_cut_rows_and_invalidation_failure_rolls_back(self):
        self.row(30, 45, 15)
        old = create_rotating_backup(self.db.connect(), self.path, interval_seconds=0)
        self.assertTrue(old.exists())
        with patch('app.storage.database_maintenance._has_ambiguous_legacy_backups', return_value=True):
            with self.assertRaises(sqlite3.DatabaseError):
                self.cut()
        self.assertTrue(old.exists())
        self.assertEqual(self.query('SELECT COUNT(*) FROM activity_segments'), [(1,)])
        self.assertEqual(self.query('SELECT COUNT(*) FROM bounded_history_windows'), [(0,)])
        self.cut()
        candidates = list(database_backup_dir(self.path).glob('*.sqlite*'))
        self.assertEqual(len(candidates), 1)
        with closing(sqlite3.connect(candidates[0].as_uri() + '?mode=ro&immutable=1', uri=True)) as recovery:
            self.assertEqual(recovery.execute('SELECT COUNT(*) FROM activity_segments').fetchone(), (0,))
            self.assertEqual(recovery.execute('SELECT COUNT(*) FROM bounded_history_windows').fetchone(), (1,))
        self.db.close()
        self.path.write_bytes(b'synthetic corrupt source')
        prepare_database(self.path)
        with closing(sqlite3.connect(self.path)) as restored:
            self.assertEqual(restored.execute('SELECT COUNT(*) FROM activity_segments').fetchone(), (0,))
            self.assertEqual(restored.execute('SELECT COUNT(*) FROM bounded_history_windows').fetchone(), (1,))

    def test_failed_write_after_clipping_rolls_back_activity_and_fence_together(self):
        parent = self.row(-10, 610, 620)
        with patch.object(self.db, '_delete_project_windows_for_segment_ids', side_effect=sqlite3.DatabaseError):
            with self.assertRaises(sqlite3.DatabaseError):
                self.cut()
        self.assertEqual(self.query('SELECT id, started_at, ended_at FROM activity_segments'),
                         [(parent, self.stamp(-10), self.stamp(610))])
        self.assertFalse(self.query('SELECT * FROM bounded_history_windows'))
        self.assertFalse(self.query('SELECT * FROM sync_deletions'))

    def test_overlapping_windows_in_either_order_leave_the_same_time(self):
        select = 'SELECT started_at, ended_at, duration_seconds FROM activity_segments ORDER BY started_at'
        self.row(-2, 905, 907)
        self.cut(0)
        self.cut(300)
        forward = self.query(select)
        self.assertEqual(forward, [(self.stamp(-2), self.stamp(0), 2), (self.stamp(900), self.stamp(905), 5)])
        with self.db.connect() as conn:
            conn.execute('DELETE FROM activity_segments')
            conn.execute('DELETE FROM bounded_history_windows')
        self.row(-2, 905, 907)
        self.cut(300)
        self.cut(0)
        self.assertEqual(self.query(select), forward)

    def test_remainder_id_matches_the_server(self):
        # The same vector is asserted against bounded_history_remainder_uid in
        # the server's scripts/qa/bounded-history-pglite.test.mjs.
        self.assertEqual(bounded_history_store.remainder_uid(
            '64000000-0000-4000-8000-000000000001', datetime(2026, 12, 26, 10, 20, tzinfo=timezone.utc),
        ), '241229ca-5363-5f4a-82a4-92fd4ce4857b')

    ACCOUNT = '64111111-1111-4111-8111-111111111111'

    def synced_cut(self, db, device, start, tick):
        scope = bounded_sync_inbox.Scope(self.ACCOUNT, device, 1)
        db.set_sync_state({'sync_account_id': self.ACCOUNT, 'sync_device_id': device, 'sync_generation': '1'})
        uid = f'644{tick:05d}-1111-4111-8111-111111111111'
        bounds = [(self.base + timedelta(seconds=at)).isoformat() for at in (start, start + 600)]
        delivery = bounded_sync_inbox.Delivery(uid, *bounds, f'2026-12-26T15:00:{tick:02d}Z|{uid}')
        with db.connect() as conn:
            conn.execute('BEGIN IMMEDIATE')
            bounded_sync_inbox.stage(conn, scope, bounded_sync_inbox.load(conn, scope)[0], delivery)
        receipt = bounded_sync_inbox.receipt_uid(scope, uid)
        db._cut_bounded_history_local(*bounds, request_uid=receipt, delivery_scope=scope)
        db._ack_bounded_history_screens(receipt)
        with db.connect() as conn:
            conn.execute('BEGIN IMMEDIATE')
            bounded_sync_inbox.finish(conn, scope, uid)

    def geometry(self, db):
        with db.connect() as conn:
            return [tuple(row) for row in conn.execute(
                'SELECT segment_uid, started_at, ended_at, duration_seconds FROM activity_segments ORDER BY started_at')]

    def test_two_trackers_converge_without_exchanging_fragments(self):
        origin, other = 'f26d8c10-cb09-4c98-a3e3-3744216aab1e', 'f26d8c10-cb09-4c98-a3e3-3744216aab1f'
        root = '64000000-0000-4000-8000-000000000001'
        peer = TrackerDatabase(self.path.with_name('peer.sqlite3'), perform_maintenance=False)
        self.addCleanup(peer.close)
        # The origin kept recording after the version its peer received.
        self.row(-20, 1290, 1310, uid=root)
        old_page = {'segmentUid': root, 'originDeviceId': origin, 'appName': 'Synthetic',
                    'startedAt': self.stamp(-20), 'endedAt': self.stamp(630), 'durationSeconds': 650}
        self.assertEqual(peer.apply_synced_segments([old_page])['inserted'], 1)
        for db, device in ((self.db, origin), (peer, other)):
            self.synced_cut(db, device, 0, 1)
        second = bounded_history_store.remainder_uid(root, self.base + timedelta(seconds=600))
        self.assertEqual(self.geometry(peer), [
            (root, self.stamp(-20), self.stamp(0), 20), (second, self.stamp(600), self.stamp(630), 30)])
        # A page read before the server applied the cut cannot refill it, and
        # does not hold back unrelated rows on the same page.
        fresh = {**old_page, 'segmentUid': 'fresh', 'startedAt': self.stamp(2000), 'endedAt': self.stamp(2010),
                 'durationSeconds': 10}
        self.assertEqual(peer.apply_synced_segments([old_page, fresh])['skipped'], 1)
        # The origin's own rows, longer time included, now land on the same ids.
        pages = [{**old_page, 'segmentUid': uid, 'startedAt': start, 'endedAt': end, 'durationSeconds': seconds}
                 for uid, start, end, seconds in self.geometry(self.db)]
        for _ in range(2):
            self.assertEqual(peer.apply_synced_segments(pages)['updated'], 2)
        self.assertEqual(self.geometry(peer)[:2], self.geometry(self.db))
        # Several cuts on one activity keep converging.
        for db, device in ((self.db, origin), (peer, other)):
            self.synced_cut(db, device, 610, 2)
        self.assertEqual(self.geometry(peer)[:3], self.geometry(self.db))
        third = bounded_history_store.remainder_uid(second, self.base + timedelta(seconds=1210))
        self.assertEqual([row[0] for row in self.geometry(self.db)], [root, second, third])

    def test_server_fragment_arriving_before_the_cut_is_not_duplicated(self):
        device, other = 'f26d8c10-cb09-4c98-a3e3-3744216aab1e', 'f26d8c10-cb09-4c98-a3e3-3744216aab1f'
        root = '64000000-0000-4000-8000-000000000001'
        after = bounded_history_store.remainder_uid(root, self.base + timedelta(seconds=600))
        page = {'segmentUid': root, 'originDeviceId': other, 'appName': 'Synthetic',
                'startedAt': self.stamp(-20), 'endedAt': self.stamp(630), 'durationSeconds': 650}
        self.db.apply_synced_segments([page, {**page, 'segmentUid': after, 'startedAt': self.stamp(600), 'durationSeconds': 30}])
        self.synced_cut(self.db, device, 0, 1)
        self.assertEqual([row[0] for row in self.geometry(self.db)], [root, after])
        self.assertEqual(self.query('SELECT * FROM sync_deletions'), [])

    def test_cut_made_before_joining_sync_does_not_hide_other_computers(self):
        self.cut()
        self.db.set_sync_state({'sync_account_id': self.ACCOUNT, 'sync_device_id': 'here', 'sync_generation': '1'})
        page = {'segmentUid': 'elsewhere', 'originDeviceId': 'there', 'appName': 'Synthetic',
                'startedAt': self.stamp(10), 'endedAt': self.stamp(20), 'durationSeconds': 10}
        self.assertEqual(self.db.apply_synced_segments([page])['inserted'], 1)

    def test_shortened_row_drops_ai_text_and_keeps_user_text(self):
        parent = self.row(-10, 610, 620)
        with self.db.connect() as conn:
            for source in ('ai', 'user'):
                label = conn.execute("""INSERT INTO activity_block_labels
                    (block_key, source, status, logical_day, block_started_at, block_ended_at, title, created_at, updated_at)
                    VALUES ('block', ?, 'ready', '2026-12-26', ?, ?, 'Synthetic', ?, ?)""",
                    (source, self.stamp(-10), self.stamp(610), self.stamp(0), self.stamp(0))).lastrowid
                conn.execute('INSERT INTO activity_block_label_segments VALUES (?, ?)', (label, parent))
            columns = [row[1] for row in conn.execute('PRAGMA table_info(activity_timeline_windows)') if row[3] and not row[5]]
            window = conn.execute(f"INSERT INTO activity_timeline_windows({','.join(columns)}) "
                                  f"VALUES ({','.join('?' for _ in columns)})", [self.stamp(0)] * len(columns)).lastrowid
            conn.execute('INSERT INTO activity_timeline_window_segments VALUES (?, ?)', (window, parent))
        result = self.cut()
        self.assertEqual(self.query('SELECT source FROM activity_block_labels'), [('user',)])
        self.assertEqual(self.query('SELECT segment_id FROM activity_block_label_segments ORDER BY 1'),
                         [(part.segment_id,) for part in result.replacements[parent]])
        self.assertEqual(self.query('SELECT * FROM activity_timeline_windows'), [])

    def test_backwards_legacy_row_does_not_block_a_cut(self):
        self.row(30, 20, 5)
        self.cut()
        self.assertEqual(self.query('SELECT * FROM activity_segments'), [])

    def test_screen_receipt_survives_reopen_and_binds_retry_to_first_target(self):
        parent = self.row(-10, 610, 620)
        uid = 'f26d8c10-cb09-4c98-a3e3-3744216aab1e'
        other = 'f26d8c10-cb09-4c98-a3e3-3744216aab1f'
        result = self.db._cut_bounded_history_local(self.stamp(0), self.stamp(600), request_uid=uid)
        self.assertEqual(len(result.replacements[parent]), 2)
        self.db.close()
        reopened = TrackerDatabase(self.path, perform_maintenance=False)
        self.addCleanup(reopened.close)
        self.assertEqual(reopened._cut_bounded_history_local(self.stamp(0), self.stamp(600), request_uid=uid), result)
        with self.assertRaisesRegex(ValueError, 'changed its window'):
            reopened._cut_bounded_history_local(self.stamp(1), self.stamp(601), request_uid=uid)
        with self.assertRaisesRegex(ValueError, 'recovery is pending'):
            reopened._cut_bounded_history_local(self.stamp(1), self.stamp(601), request_uid=other)
        self.assertFalse(reopened._ack_bounded_history_screens(other))
        self.assertTrue(reopened._ack_bounded_history_screens(uid))
        reopened._cut_bounded_history_local(self.stamp(1), self.stamp(601), request_uid=other)
        self.assertEqual(reopened._cut_bounded_history_local(self.stamp(0), self.stamp(600), request_uid=uid).replacements, {})

    @unittest.skipUnless(CAPTURE_PLATFORM in {'macos', 'windows'}, 'screen activity links require macOS or Windows')
    def test_pending_screen_receipt_carries_pre_cut_proof_not_raw_window_content(self):
        root_uid = '8fce7064-495b-4b1d-8c0f-680a6cb2e3c0'
        request_uid = 'f26d8c10-cb09-4c98-a3e3-3744216aab1e'
        source = 'win32-foreground' if CAPTURE_PLATFORM == 'windows' else 'accessibility'
        parent = self.row(-10, 610, 620, uid=root_uid, source=source)
        with self.db.connect() as conn:
            conn.execute('BEGIN IMMEDIATE')
            conn.execute('UPDATE activity_segments SET platform=?, confidence=1 WHERE id=?', (CAPTURE_PLATFORM, parent))
            screen_activity_fence.prepare(conn)
            row = conn.execute('SELECT * FROM activity_segments WHERE id=?', (parent,)).fetchone()
            state = screen_activity_fence.read_state(conn, (root_uid,))
            original = screen_activity_binding._record(row, state)
        result = self.db._cut_bounded_history_local(self.stamp(0), self.stamp(600), request_uid=request_uid)
        [(old, fragments)] = result.screen_links
        self.assertEqual(old['identityDigest'], original.identity_digest)
        self.assertEqual(old['recordId'], str(parent))
        self.assertEqual([f['recordId'] for f in fragments], [str(f.segment_id) for f in result.replacements[parent]])
        self.assertEqual(fragments[0]['endedAtMs'], fragments[1]['startedAtMs'] - 600_000)
        # The part before the cut stays provable by its existing link, minus
        # exactly the time that was cut.
        self.assertEqual({key: fragments[0][key] for key in ('recordId', 'segmentUid', 'identityDigest')},
                         {key: old[key] for key in ('recordId', 'segmentUid', 'identityDigest')})
        self.assertEqual(fragments[0]['revokedRanges'], [[fragments[0]['endedAtMs'], old['endedAtMs']]])
        [payload] = self.query('SELECT pending_replacements FROM bounded_history_screen_receipts')
        for private in ('Synthetic', 'Window', 'qa.synthetic'):
            self.assertNotIn(private, payload[0])
        self.db.close()
        self.assertEqual(self.db._cut_bounded_history_local(self.stamp(0), self.stamp(600), request_uid=request_uid), result)
        self.assertTrue(self.db._ack_bounded_history_screens(request_uid))
        self.assertEqual(self.query('SELECT pending_replacements FROM bounded_history_screen_receipts'), [(None,)])

    def test_invalid_window_has_no_effect(self):
        self.row(30, 45, 15)
        for start, end in ((self.stamp(.5), self.stamp(600.5)), (self.stamp(0)[:-6], self.stamp(600)),
                           (self.stamp(0), self.stamp(601)), (self.stamp(600), self.stamp(0))):
            self.assertRaises(ValueError, self.db._cut_bounded_history_local, start, end)
        self.assertEqual(self.query('SELECT COUNT(*) FROM activity_segments'), [(1,)])
        self.assertEqual(self.query('SELECT COUNT(*) FROM bounded_history_windows'), [(0,)])
