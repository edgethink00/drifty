from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from app import main
from app.storage import bounded_sync_inbox as inbox
from app.storage.db import TrackerDatabase


class BoundedSyncInboxTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.path = Path(temporary.name) / 'sync.sqlite3'
        self.db = TrackerDatabase(self.path, perform_maintenance=False)
        self.addCleanup(self.db.close)
        self.scope = inbox.Scope('8fce7064-495b-4b1d-8c0f-680a6cb2e3c0',
                                 'f26d8c10-cb09-4c98-a3e3-3744216aab1e', 1)
        self.sync_as(self.scope)
        self.delivery = self.cut('64411111-1111-4111-8111-111111111111', 1)

    def sync_as(self, scope):
        self.db.set_sync_state({'sync_account_id': scope.account, 'sync_device_id': scope.device,
                                'sync_generation': str(scope.generation)})

    @staticmethod
    def cut(uid, tick):
        return inbox.Delivery(uid, '2026-12-26T14:10:00+00:00', '2026-12-26T14:20:00+00:00',
                              f'2026-12-26T15:00:0{tick}.123456Z|{uid}')

    def call(self, change, *args, scope=None):
        with self.db.connect() as conn:
            conn.execute('BEGIN IMMEDIATE')
            return change(conn, scope or self.scope, *args)

    def test_lost_reply_and_restart_do_not_advance_cursor_before_screen_ack(self):
        self.call(inbox.stage, None, self.delivery)
        self.db.close()
        self.assertEqual(self.call(inbox.load), (None, self.delivery))
        self.call(inbox.stage, None, self.delivery)
        req = inbox.receipt_uid(self.scope, self.delivery.uid)
        with self.assertRaisesRegex(ValueError, 'commit not acknowledged'):
            self.call(inbox.finish, self.delivery.uid)
        with patch('app.storage.bounded_history_store.stage_screen_receipt', side_effect=ValueError('interrupted write')):
            with self.assertRaisesRegex(ValueError, 'interrupted write'):
                self.db._cut_bounded_history_local(self.delivery.start, self.delivery.end, request_uid=req,
                                                   delivery_scope=self.scope)
        self.assertEqual(self.call(inbox.load), (None, self.delivery))
        self.db._cut_bounded_history_local(self.delivery.start, self.delivery.end, request_uid=req,
                                           delivery_scope=self.scope)
        self.db.close()
        with self.assertRaisesRegex(ValueError, 'commit not acknowledged'):
            self.call(inbox.finish, self.delivery.uid)
        self.db._ack_bounded_history_screens(req)
        self.db.close()
        self.assertEqual(self.call(inbox.finish, self.delivery.uid), self.delivery.cursor)
        self.db.close()
        self.assertEqual(self.call(inbox.load), (self.delivery.cursor, None))
        with self.assertRaisesRegex(ValueError, 'did not advance'):
            self.call(inbox.stage, self.delivery.cursor, self.delivery)

    def test_wire_cut_rejects_unscoped_and_old_generation_before_allowing_retry(self):
        def send(command, **payload):
            return main._dispatch({'command': command, 'screenContextDeletionEffects': True, 'payload': payload})['data']

        checkpoint, screen = 'bounded_sync_checkpoint', 'bounded_screen_recovery'
        scope = self.scope.__dict__
        with patch.object(main, 'database', return_value=self.db):
            self.assertEqual(send(checkpoint, operation='load', scope=scope), {'cutCursor': None, 'repairCursor': None})
            receipt = send(checkpoint, operation='stage-cut', scope=scope, expected=None, delivery=self.delivery.__dict__)['receiptUid']
            intent = {'requestUid': receipt, 'start': self.delivery.start, 'end': self.delivery.end}
            self.assertEqual(send(screen, operation='prepare', deliveryScope=scope, **intent)['state'], 'prepared')
            with self.assertRaisesRegex(ValueError, 'original scope'):
                send(screen, operation='commit', **intent)
            with self.assertRaisesRegex(ValueError, 'cannot_cancel'):
                send(screen, operation='cancel', deliveryScope=scope, **intent)
            self.db.close()
            with self.assertRaisesRegex(ValueError, 'scope changed'):
                send(screen, operation='commit', deliveryScope={**scope, 'generation': 2}, **intent)
            self.assertEqual(send(screen, operation='inspect', deliveryScope=scope, **intent)['state'], 'prepared')
            self.assertEqual(send(screen, operation='commit', deliveryScope=scope, **intent)['state'], 'committed')
            with self.assertRaisesRegex(ValueError, 'commit not acknowledged'):
                send(checkpoint, operation='finish-cut', scope=scope, uid=self.delivery.uid)
            self.assertEqual(send(screen, operation='acknowledge', deliveryScope=scope, **intent)['state'], 'acknowledged')
            self.assertEqual(send(screen, operation='prepare', deliveryScope=scope, **intent)['state'], 'acknowledged')
            self.assertEqual(send(checkpoint, operation='finish-cut', scope=scope, uid=self.delivery.uid)['cursor'], self.delivery.cursor)
            self.assertEqual(send(checkpoint, operation='load', scope=scope)['cutCursor'], self.delivery.cursor)

    def test_other_device_account_and_generation_cannot_claim_pending_delivery_or_receipt(self):
        self.call(inbox.stage, None, self.delivery)
        old_receipt = inbox.receipt_uid(self.scope, self.delivery.uid)
        self.db._cut_bounded_history_local(self.delivery.start, self.delivery.end, request_uid=old_receipt)
        self.db._ack_bounded_history_screens(old_receipt)
        scopes = [inbox.Scope(self.scope.account, self.scope.device, 2),
                  inbox.Scope(self.scope.account, '8fce7064-495b-4b1d-8c0f-680a6cb2e3c1', 1),
                  inbox.Scope('8fce7064-495b-4b1d-8c0f-680a6cb2e3c2', self.scope.device, 1)]
        for scope in scopes:
            self.sync_as(scope)
            with self.assertRaisesRegex(ValueError, 'scope changed'):
                self.call(inbox.finish, self.delivery.uid)
            with self.assertRaisesRegex(ValueError, 'scope changed'):
                self.db._cut_bounded_history_local(self.delivery.start, self.delivery.end,
                                                   request_uid=old_receipt, delivery_scope=self.scope)
            self.assertEqual(self.call(inbox.load, scope=scope), (None, None))
            self.call(inbox.stage, None, self.delivery, scope=scope)
            with self.assertRaisesRegex(ValueError, 'commit not acknowledged'):
                self.call(inbox.finish, self.delivery.uid, scope=scope)

    def test_only_same_delivery_may_retry_while_pending(self):
        self.call(inbox.stage, None, self.delivery)
        following = self.cut('64422222-2222-4222-8222-222222222222', 2)
        with self.assertRaisesRegex(ValueError, 'Another bounded sync delivery is pending'):
            self.call(inbox.stage, None, following)
        changed_bounds = inbox.Delivery(self.delivery.uid, '2026-12-26T14:11:00Z',
                                        '2026-12-26T14:21:00Z', self.delivery.cursor)
        with self.assertRaisesRegex(ValueError, 'Another bounded sync delivery is pending'):
            self.call(inbox.stage, None, changed_bounds)
        self.assertEqual(self.call(inbox.load), (None, self.delivery))
