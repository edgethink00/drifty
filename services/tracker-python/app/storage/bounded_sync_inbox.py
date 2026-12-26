"""Private bounded-cut receiver checkpoint (no transport or command exposure).

A network page is not an acknowledgement. Stage its next cut under the
current installation scope before local work; finish it only after tracker
and screen recovery have both committed. Legacy sync cursors are separate.
"""
from __future__ import annotations

import sqlite3
import uuid
from dataclasses import dataclass

from app.storage.bounded_history_store import canonical_request_uid, validate_window
from app.storage.timestamps import parse_iso_datetime


@dataclass(frozen=True)
class Scope:
    account: str
    device: str
    generation: int


@dataclass(frozen=True)
class Delivery:
    uid: str
    start: str
    end: str
    cursor: str


def ensure_schema(conn: sqlite3.Connection) -> None:
    conn.execute('''CREATE TABLE IF NOT EXISTS bounded_sync_inbox (
        account TEXT NOT NULL, device TEXT NOT NULL, generation INTEGER NOT NULL,
        committed_cursor TEXT, request_uid TEXT, start_at TEXT, end_at TEXT, next_cursor TEXT,
        PRIMARY KEY (account, device, generation),
        CHECK ((request_uid IS NULL AND start_at IS NULL AND end_at IS NULL AND next_cursor IS NULL)
            OR (request_uid IS NOT NULL AND start_at IS NOT NULL AND end_at IS NOT NULL AND next_cursor IS NOT NULL))
    ) WITHOUT ROWID''')


def _check(conn: sqlite3.Connection, scope: Scope) -> tuple[str, str, int]:
    if not conn.in_transaction:
        raise ValueError('Bounded inbox requires a serialized tracker transaction')
    if type(scope.generation) is not int or scope.generation < 1:
        raise ValueError('Invalid bounded sync generation')
    account, device = canonical_request_uid(scope.account), canonical_request_uid(scope.device)
    state = dict(conn.execute("SELECT key,value FROM tracker_meta WHERE key IN "
                              "('sync_account_id','sync_device_id','sync_generation')"))
    if (state.get('sync_account_id'), state.get('sync_device_id'), state.get('sync_generation')) != (
        account, device, str(scope.generation),
    ):
        raise ValueError('Bounded sync scope changed')
    return account, device, scope.generation


def _cursor(value: str) -> tuple:
    if not isinstance(value, str) or len(value) > 100:
        raise ValueError('Invalid bounded sync cursor')
    time, key = value.split('|')
    point = parse_iso_datetime(time)
    if point.utcoffset() is None:
        raise ValueError('Bounded sync cursor requires an offset')
    return point, canonical_request_uid(key)


_WHERE = ' WHERE account=? AND device=? AND generation=?'


def load(conn: sqlite3.Connection, scope: Scope) -> tuple[str | None, Delivery | None]:
    key = _check(conn, scope)
    row = conn.execute('SELECT committed_cursor,request_uid,start_at,end_at,next_cursor FROM bounded_sync_inbox'
                       + _WHERE, key).fetchone()
    if row is None:
        return None, None
    return row[0], Delivery(*row[1:]) if row[1] is not None else None


def stage(conn: sqlite3.Connection, scope: Scope, expected: str | None, delivery: Delivery) -> None:
    key = _check(conn, scope)
    uid = canonical_request_uid(delivery.uid)
    start, end = validate_window(delivery.start, delivery.end)
    proposed = Delivery(uid, start.isoformat(), end.isoformat(), delivery.cursor)
    current, pending = load(conn, scope)
    if (current != expected or _cursor(delivery.cursor)[1] != uid
        or (current is not None and _cursor(delivery.cursor) <= _cursor(current))):
        raise ValueError('Bounded sync cursor changed or did not advance')
    if pending is not None:
        if pending != proposed:
            raise ValueError('Another bounded sync delivery is pending')
        return
    conn.execute('''INSERT INTO bounded_sync_inbox VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(account, device, generation) DO UPDATE SET request_uid=excluded.request_uid,
            start_at=excluded.start_at,end_at=excluded.end_at,next_cursor=excluded.next_cursor''',
        (*key, current, uid, start.isoformat(), end.isoformat(), delivery.cursor))


def receipt_uid(scope: Scope, delivery_uid: str) -> str:
    # A cloud UUID is only account-unique; it cannot claim another account's
    # device-local receipt even if the ID and range happen to match.
    return str(uuid.uuid5(uuid.NAMESPACE_URL, 'drifty:bounded-delivery:v1:' + ':'.join((
        scope.account, scope.device, str(scope.generation), canonical_request_uid(delivery_uid),
    ))))


def finish(conn: sqlite3.Connection, scope: Scope, expected_uid: str) -> str:
    key = _check(conn, scope)
    _, pending = load(conn, scope)
    if pending is None or pending.uid != expected_uid:
        raise ValueError('Bounded sync pending delivery changed')
    receipt = conn.execute('''SELECT start_utc,end_utc,pending_replacements FROM bounded_history_screen_receipts
        WHERE request_uid=?''', (receipt_uid(scope, expected_uid),)).fetchone()
    if (receipt is None or receipt[2] is not None
        or tuple(parse_iso_datetime(value) for value in receipt[:2]) != (
            parse_iso_datetime(pending.start), parse_iso_datetime(pending.end),
        )):
        raise ValueError('Bounded sync local and screen commit not acknowledged')
    conn.execute('''UPDATE bounded_sync_inbox SET committed_cursor=next_cursor,request_uid=NULL,
        start_at=NULL,end_at=NULL,next_cursor=NULL''' + _WHERE, key)
    return pending.cursor
