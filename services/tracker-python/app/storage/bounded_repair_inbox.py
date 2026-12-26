"""Private receipt for one repair page entry, scoped to the current sync session.

Persist references only. The paged payload contains activity context, and its
live references can change after a newer cut. Recovery fetches it again, checks
the current cut head, and runs the replacement and checkpoint in one SQLite
write transaction. Nothing here advertises the wire capability to production.
"""
from __future__ import annotations

import json
import sqlite3
from dataclasses import dataclass
from typing import Callable

from app.storage.bounded_history_store import canonical_request_uid
from app.storage.bounded_sync_inbox import Scope, _check, _cursor, load as load_cuts

MAX_IDS = 1024
_WHERE = ' WHERE account=? AND device=? AND generation=?'


@dataclass(frozen=True)
class RepairDelivery:
    uid: str
    cursor: str
    cut_head: str
    origin: str
    root: str
    origin_revision: int
    retired: tuple[str, ...]
    replacements: tuple[str, ...]

    def validated(self) -> RepairDelivery:
        if (canonical_request_uid(self.uid) != _cursor(self.cursor)[1]
            or type(self.origin_revision) is not int or not 0 < self.origin_revision < 2**63
            or len(self.retired) > MAX_IDS or len(self.replacements) > MAX_IDS):
            raise ValueError('Invalid bounded repair delivery')
        _cursor(self.cut_head)
        canonical_request_uid(self.origin)
        canonical_request_uid(self.root)
        ids = [canonical_request_uid(uid) for uid in (*self.retired, *self.replacements)]
        if len(set(ids)) != len(ids):
            raise ValueError('Duplicate bounded repair reference')
        return self

    @classmethod
    def decode(cls, raw: str) -> RepairDelivery:
        value = json.loads(raw)
        for key in ('retired', 'replacements'):
            if not isinstance(value.get(key), list):
                raise ValueError('Invalid bounded repair reference list')
            value[key] = tuple(value[key])
        return cls(**value).validated()

    def encode(self) -> str:
        return json.dumps(self.__dict__, separators=(',', ':'), sort_keys=True)


def ensure_schema(conn: sqlite3.Connection) -> None:
    conn.execute('''CREATE TABLE IF NOT EXISTS bounded_repair_inbox (
        account TEXT NOT NULL, device TEXT NOT NULL, generation INTEGER NOT NULL,
        committed_cursor TEXT, pending TEXT,
        PRIMARY KEY (account, device, generation)
    ) WITHOUT ROWID''')


def load(conn: sqlite3.Connection, scope: Scope) -> tuple[str | None, RepairDelivery | None]:
    key = _check(conn, scope)
    row = conn.execute('SELECT committed_cursor,pending FROM bounded_repair_inbox' + _WHERE, key).fetchone()
    if row is None:
        return None, None
    return row[0], RepairDelivery.decode(row[1]) if row[1] is not None else None


def stage(conn: sqlite3.Connection, scope: Scope, expected: str | None, delivery: RepairDelivery) -> None:
    key = _check(conn, scope)
    delivery.validated()
    current, pending = load(conn, scope)
    if current != expected or (current is not None and _cursor(delivery.cursor) <= _cursor(current)):
        raise ValueError('Bounded repair cursor changed or did not advance')
    if pending is not None:
        # Same immutable event may be hydrated at a newer cut head. The SQL
        # ledger keeps replacement references immutable but filters retired
        # references that have since been reactivated. Never rewind the head.
        if ((pending.uid, pending.cursor, pending.origin, pending.root, pending.origin_revision, pending.replacements)
            != (delivery.uid, delivery.cursor, delivery.origin, delivery.root, delivery.origin_revision, delivery.replacements)
            or _cursor(delivery.cut_head) < _cursor(pending.cut_head)
            or (pending.cut_head == delivery.cut_head and pending.retired != delivery.retired)):
            raise ValueError('Pending bounded repair delivery changed')
    conn.execute('''INSERT INTO bounded_repair_inbox VALUES (?,?,?,?,?)
        ON CONFLICT(account,device,generation) DO UPDATE SET pending=excluded.pending''',
        (*key, current, delivery.encode()))


def commit(conn: sqlite3.Connection, scope: Scope, delivery: RepairDelivery,
           apply: Callable[[sqlite3.Connection, RepairDelivery], None]) -> str:
    """Advance only as part of the same connection's validated tracker write.

    The writer must fail on unresolved/foreign geometry or side effects. This
    API never commits by itself, and the savepoint rolls back even if a caller
    catches an application error and commits the outer transaction.
    """
    key = _check(conn, scope)
    _, pending = load(conn, scope)
    cut_cursor, pending_cut = load_cuts(conn, scope)
    if (pending != delivery or pending_cut is not None or cut_cursor is None
        or _cursor(cut_cursor) != _cursor(delivery.cut_head)):
        raise ValueError('Bounded repair requires a matching acknowledged cut head')
    conn.execute('SAVEPOINT bounded_repair_commit')
    try:
        apply(conn, delivery)
        _check(conn, scope)
        conn.execute('UPDATE bounded_repair_inbox SET committed_cursor=?,pending=NULL' + _WHERE,
                     (delivery.cursor, *key))
    except BaseException:
        conn.execute('ROLLBACK TO bounded_repair_commit')
        raise
    finally:
        conn.execute('RELEASE bounded_repair_commit')
    return delivery.cursor
