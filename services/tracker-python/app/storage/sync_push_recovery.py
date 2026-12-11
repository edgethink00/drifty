"""Local bookkeeping for device-sync rows that cannot be sent safely."""

from typing import Any
from uuid import UUID

_SCOPE_KEYS = ("sync_account_id", "sync_device_id", "sync_generation")
_MAX_SEQ = (1 << 53) - 1


def initialize(conn):
    conn.execute("""
        CREATE TABLE IF NOT EXISTS sync_push_recovery (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            scan_seq INTEGER NOT NULL
        )
    """)
    conn.execute("""
        CREATE TABLE IF NOT EXISTS sync_push_held_segments (
            segment_uid TEXT PRIMARY KEY,
            held_seq INTEGER NOT NULL
        )
    """)
    conn.execute("""
        CREATE TRIGGER IF NOT EXISTS sync_push_drop_deleted_hold
        AFTER DELETE ON activity_segments
        WHEN OLD.segment_uid IS NOT NULL
        BEGIN
            DELETE FROM sync_push_held_segments WHERE segment_uid = OLD.segment_uid;
        END
    """)


def clear_on_scope_change(conn, entries):
    relevant = {key: entries[key] for key in _SCOPE_KEYS if key in entries}
    if not relevant:
        return
    previous = dict(conn.execute("""
        SELECT key, value FROM tracker_meta
        WHERE key IN ('sync_account_id', 'sync_device_id', 'sync_generation')
    """))
    if any(previous.get(key) != (None if value is None else str(value)) for key, value in relevant.items()):
        conn.execute("DELETE FROM sync_push_recovery")
        conn.execute("DELETE FROM sync_push_held_segments")


def _legacy_cursor(value):
    try:
        seq = int(value or 0)
    except ValueError:
        return 0
    return seq if _valid_seq(seq) else 0


def read_state(conn, persisted_seq):
    checkpoint = conn.execute("SELECT scan_seq FROM sync_push_recovery WHERE id=1").fetchone()
    if checkpoint is None:
        return None
    held_count = conn.execute("SELECT count(*) FROM sync_push_held_segments").fetchone()[0]
    return {"scanSeq": max(_legacy_cursor(persisted_seq), checkpoint[0]), "heldCount": held_count}


def _valid_seq(value):
    return type(value) is int and 0 <= value <= _MAX_SEQ


def _uuid(value):
    if not isinstance(value, str) or len(value) != 36:
        raise ValueError("Invalid sync recovery identifier")
    try:
        UUID(value)
    except ValueError:
        raise ValueError("Invalid sync recovery identifier") from None
    return value


def _references(items, before, through):
    if not isinstance(items, list) or len(items) > 500:
        raise ValueError("Invalid sync recovery references")
    refs = {}
    for item in items:
        if not isinstance(item, dict) or not _valid_seq(item.get("seq")) or not before < item["seq"] <= through:
            raise ValueError("Invalid sync recovery sequence")
        uid = _uuid(item.get("uid"))
        if uid in refs:
            raise ValueError("Duplicate sync recovery reference")
        refs[uid] = item["seq"]
    return refs


def commit(db, entries: dict[str, Any], recovery: Any) -> dict[str, Any]:
    if not isinstance(recovery, dict):
        raise ValueError("Invalid sync recovery request")
    before, through, generation = (recovery.get(key) for key in ("beforeSeq", "throughSeq", "generation"))
    if not all(_valid_seq(value) for value in (before, through, generation)) or through < before or generation == 0:
        raise ValueError("Invalid sync recovery checkpoint")
    scope = (_uuid(recovery.get("accountId")), _uuid(recovery.get("deviceId")), str(generation))
    if set(entries) - {"sync_last_pushed_at"}:
        raise ValueError("Invalid sync recovery state entries")
    held = _references(recovery.get("held"), before, through)
    sent = _references(recovery.get("sent"), before, through)
    deletions = recovery.get("deletionUids")
    if held.keys() & sent.keys() or len(held) + len(sent) > 500 or not isinstance(deletions, list) or len(deletions) > 200:
        raise ValueError("Invalid sync recovery batch")
    deletion_uids = [_uuid(value) for value in deletions]

    with db.connect() as conn:
        # Another tracker process may update/delete the row or the sync scope.
        # The comparison and all cursor, hold and deletion acknowledgements share
        # one write transaction.
        conn.execute("BEGIN IMMEDIATE")
        state = dict(conn.execute("SELECT key,value FROM tracker_meta WHERE key LIKE 'sync_%'"))
        pushed = _legacy_cursor(state.get("sync_push_seq"))
        checkpoint = read_state(conn, pushed)
        if tuple(state.get(key) for key in _SCOPE_KEYS) != scope or before != (checkpoint["scanSeq"] if checkpoint else pushed):
            return {"written": 0}
        if through > conn.execute("SELECT seq FROM sync_counter WHERE id=1").fetchone()[0]:
            raise ValueError("Sync recovery position exceeds the local outbox")

        conn.executemany("""
            INSERT INTO sync_push_held_segments(segment_uid, held_seq)
            SELECT segment_uid,sync_seq FROM activity_segments
            WHERE segment_uid=? AND sync_seq=? AND origin_device_id IS NULL
            ON CONFLICT(segment_uid) DO UPDATE SET held_seq=excluded.held_seq
        """, held.items())
        conn.executemany("""
            DELETE FROM sync_push_held_segments
            WHERE segment_uid=? AND held_seq<=?
        """, sent.items())
        conn.executemany(
            "UPDATE sync_deletions SET pushed=1 WHERE account_id=? AND deletion_uid=?",
            ((scope[0], uid) for uid in deletion_uids),
        )
        earliest, count = conn.execute("SELECT min(held_seq), count(*) FROM sync_push_held_segments").fetchone()
        if earliest is None:
            conn.execute("DELETE FROM sync_push_recovery")
            pushed = through
        else:
            conn.execute("""
                INSERT INTO sync_push_recovery(id, scan_seq) VALUES (1,?)
                ON CONFLICT(id) DO UPDATE SET scan_seq=excluded.scan_seq
            """, (through,))
            pushed = max(pushed, min(through, earliest - 1))
        written = db.set_sync_state({**entries, "sync_push_seq": str(pushed)}, _conn=conn)
        return {"written": written, "pushRecovery": {"scanSeq": through, "pushedSeq": pushed, "heldCount": count}}
