"""Local transaction primitives for exact recent-history deletion.

Not a command: an orchestrator must coordinate screen evidence and sync
before exposing this operation. Never feed these bounds to a legacy tombstone.
"""
from __future__ import annotations

import hashlib
import json
import sqlite3
import uuid
from dataclasses import asdict, dataclass, field
from datetime import datetime, timedelta, timezone

from app.storage.bounded_activity_delete import subtract_activity_window
from app.storage import screen_activity_binding, screen_activity_fence
from app.storage.screen_activity_reader import _record_wire
from app.storage.timestamps import parse_iso_datetime


_UNIX_EPOCH = datetime(1970, 1, 1, tzinfo=timezone.utc)


def ensure_schema(conn: sqlite3.Connection) -> None:
    conn.execute("""CREATE TABLE IF NOT EXISTS bounded_history_windows (
        start_utc TEXT NOT NULL,
        end_utc TEXT NOT NULL,
        -- '' for a cut made only on this computer. Every window fences local
        -- capture; only an account's own cuts fence that account's pulled rows.
        account TEXT NOT NULL,
        PRIMARY KEY (start_utc, end_utc, account)
    ) WITHOUT ROWID""")
    conn.execute("""CREATE TABLE IF NOT EXISTS bounded_history_screen_receipts (
        request_uid TEXT PRIMARY KEY NOT NULL,
        start_utc TEXT NOT NULL,
        end_utc TEXT NOT NULL,
        pending_replacements TEXT
    ) WITHOUT ROWID""")
    conn.execute("""CREATE TABLE IF NOT EXISTS bounded_native_cut_intents (
        request_uid TEXT PRIMARY KEY NOT NULL,
        start_utc TEXT NOT NULL,
        end_utc TEXT NOT NULL,
        state TEXT NOT NULL CHECK(state IN ('prepared', 'cancelled', 'committed'))
    ) WITHOUT ROWID""")
    conn.execute("""CREATE TABLE IF NOT EXISTS bounded_native_sync_intents (
        request_uid TEXT PRIMARY KEY NOT NULL REFERENCES bounded_native_cut_intents ON DELETE CASCADE,
        account TEXT NOT NULL, device TEXT NOT NULL, generation INTEGER NOT NULL
    ) WITHOUT ROWID""")
    conn.execute("""CREATE UNIQUE INDEX IF NOT EXISTS one_pending_bounded_history_screen_receipt
        ON bounded_history_screen_receipts ((1)) WHERE pending_replacements IS NOT NULL""")


def native_intent_state(conn: sqlite3.Connection, uid: str, lower: datetime, upper: datetime) -> str:
    row = conn.execute('SELECT start_utc,end_utc,state FROM bounded_native_cut_intents WHERE request_uid=?',
                       (uid,)).fetchone()
    if row is None:
        return 'absent'
    if tuple(row[:2]) != (_timestamp(lower), _timestamp(upper)):
        raise ValueError('Bounded history request changed its window')
    return row[2]


def _timestamp(value: datetime) -> str:
    return value.astimezone(timezone.utc).isoformat(timespec="microseconds")


def _stored_timestamp(value: str) -> datetime:
    # Legacy tracker storage treated naive timestamps as UTC.
    parsed = parse_iso_datetime(value)
    return (parsed if parsed.utcoffset() is not None else parsed.replace(tzinfo=timezone.utc)).astimezone(timezone.utc)


def _microseconds(span: timedelta) -> int:
    return span // timedelta(microseconds=1)


def validate_window(start: str, end: str) -> tuple[datetime, datetime]:
    if not isinstance(start, str) or not isinstance(end, str) or len(start) > 40 or len(end) > 40:
        raise ValueError("Invalid bounded history timestamps")
    lower, upper = parse_iso_datetime(start), parse_iso_datetime(end)
    if any(value.utcoffset() is None or value.microsecond for value in (lower, upper)):
        raise ValueError("Bounded history timestamps must be second-aligned and offset-aware")
    if upper - lower not in (timedelta(minutes=10), timedelta(hours=1)):
        raise ValueError("Invalid recent history window length")
    return lower.astimezone(timezone.utc), upper.astimezone(timezone.utc)


def crosses_cut(conn: sqlite3.Connection, started_at: str, ended_at: str, duration_seconds: int,
                *, account: str | None = None) -> bool:
    """With an account, consider only the cuts that account agreed on."""
    scope, args = ("", ()) if account is None else (" AND account = ?", (account,))
    if not conn.execute("SELECT 1 FROM bounded_history_windows WHERE 1" + scope + " LIMIT 1", args).fetchone():
        return False
    first = _stored_timestamp(started_at)
    last = max(_stored_timestamp(ended_at), first + timedelta(seconds=duration_seconds))
    # A point is inside when start <= point < end; an interval when it overlaps.
    before = "start_utc <= ?" if first == last else "start_utc < ?"
    return conn.execute(f"SELECT 1 FROM bounded_history_windows WHERE {before} AND end_utc > ?{scope} LIMIT 1",
                        (_timestamp(last), _timestamp(first), *args)).fetchone() is not None


def remainder_uid(segment_uid: str, cut_end: datetime) -> str:
    """Id of the part of a row after a cut; the part before keeps the row's id.

    It depends only on the row and where the cut ends, so every computer and
    the server name it identically without exchanging anything. Mirrors
    bounded_history_remainder_uid in the server's schema.sql; changing either
    side splits one activity into two. The version digit is 5 so identifier
    redaction recognizes it.
    """
    seconds = _microseconds(cut_end - _UNIX_EPOCH) // 1_000_000
    h = hashlib.sha256(f"drifty:bounded-activity:v1:{segment_uid}:{seconds}".encode()).hexdigest()
    return str(uuid.UUID(h[:12] + "5" + h[13:16] + "8" + h[17:32]))


def capture_plan(conn: sqlite3.Connection, observed_at: str, sample_seconds: int,
                 last: sqlite3.Row | None) -> tuple[int | None, bool]:
    """Inside samples are discarded; never merge or credit time across a cut."""
    if not conn.execute("SELECT 1 FROM bounded_history_windows LIMIT 1").fetchone():
        return sample_seconds, False
    observed = _stored_timestamp(observed_at)
    stamp = _timestamp(observed)
    if conn.execute("SELECT 1 FROM bounded_history_windows WHERE start_utc <= ? AND end_utc > ? LIMIT 1",
                    (stamp, stamp)).fetchone():
        return None, True
    next_cut = conn.execute("SELECT min(start_utc) FROM bounded_history_windows WHERE start_utc > ?",
                            (stamp,)).fetchone()[0]
    boundary = last is not None and conn.execute(
        "SELECT 1 FROM bounded_history_windows WHERE start_utc < ? AND end_utc > ? LIMIT 1",
        (stamp, _timestamp(_stored_timestamp(last["started_at"]))),
    ).fetchone()
    if next_cut is not None:
        cutoff = _stored_timestamp(next_cut)
        # A merge may extend the preceding row's effective end beyond this sample.
        if last is not None and _stored_timestamp(last["started_at"]) + timedelta(
            seconds=last["duration_seconds"] + sample_seconds,
        ) > cutoff:
            boundary = True
        sample_seconds = min(sample_seconds, (cutoff - observed) // timedelta(seconds=1))
    return sample_seconds, bool(boundary)


@dataclass(frozen=True)
class FragmentBinding:
    segment_id: int
    started_at: str
    ended_at: str


@dataclass(frozen=True)
class BoundedDeletionResult:
    start_utc: str
    end_utc: str
    # Screen evidence must be selected by timestamp, not these parent ids.
    # The mapping only supplies replacement bindings for surviving evidence.
    replacements: dict[int, tuple[FragmentBinding, ...]]
    # Opaque native proofs only, never raw capture fields. The old proof
    # carries the pre-cut observed range and any already-revoked points.
    screen_links: tuple[tuple[dict, tuple[dict, ...]], ...] = ()
    # Local rows whose original id no longer exists. A server that holds their
    # individual records needs an ordinary id deletion for these.
    removed_uids: tuple[str, ...] = field(default=(), compare=False)


def _screen_reference(conn: sqlite3.Connection, row: sqlite3.Row) -> dict | None:
    uid = row['segment_uid']
    state = screen_activity_fence.read_state(conn, (uid,))
    record = screen_activity_binding._record(row, state)
    if record is None:
        return None
    result = _record_wire(record)
    if 'revokedRanges' in result:
        result['revokedRanges'] = [list(window) for window in result['revokedRanges']]
    return result


def canonical_request_uid(value: str) -> str:
    if not isinstance(value, str) or len(value) != 36:
        raise ValueError("Invalid bounded history request UID")
    parsed = uuid.UUID(value)
    if not parsed.int or str(parsed) != value:
        raise ValueError("Invalid bounded history request UID")
    return value


def committed_screen_receipt(conn: sqlite3.Connection, request_uid: str) -> BoundedDeletionResult | None:
    row = conn.execute("SELECT * FROM bounded_history_screen_receipts WHERE request_uid = ?", (request_uid,)).fetchone()
    if row is None:
        return None
    data = json.loads(row['pending_replacements']) if row['pending_replacements'] is not None else {}
    replacements = data.get('replacements', data)  # staged pre-proof receipts
    return BoundedDeletionResult(row['start_utc'], row['end_utc'], {
        int(parent): tuple(FragmentBinding(**fragment) for fragment in fragments)
        for parent, fragments in replacements.items()
    }, tuple((old, tuple(fragments)) for old, fragments in data.get('screenLinks', ())))


def validate_screen_receipt_slot(conn: sqlite3.Connection, request_uid: str | None,
                                 start: datetime, end: datetime) -> BoundedDeletionResult | None:
    committed = committed_screen_receipt(conn, request_uid) if request_uid is not None else None
    if committed is not None:
        if (committed.start_utc, committed.end_utc) != (_timestamp(start), _timestamp(end)):
            raise ValueError("Bounded history request changed its window")
        return committed
    if conn.execute("SELECT 1 FROM bounded_history_screen_receipts WHERE pending_replacements IS NOT NULL").fetchone():
        raise ValueError("Bounded history screen recovery is pending")
    return None


def stage_screen_receipt(conn: sqlite3.Connection, request_uid: str, result: BoundedDeletionResult) -> None:
    payload = json.dumps({
        'replacements': {parent: [asdict(fragment) for fragment in fragments]
                         for parent, fragments in result.replacements.items()},
        'screenLinks': result.screen_links,
    }, separators=(',', ':'))
    if len(payload) > 4 * 1024 * 1024:
        raise ValueError("Bounded history screen receipt is too large")
    conn.execute("INSERT INTO bounded_history_screen_receipts VALUES (?, ?, ?, ?)",
                 (request_uid, result.start_utc, result.end_utc, payload))


def acknowledge_screen_receipt(conn: sqlite3.Connection, request_uid: str) -> bool:
    # Keep the immutable UUID/range, but no longer keep obsolete binding IDs.
    return conn.execute("UPDATE bounded_history_screen_receipts SET pending_replacements = NULL "
                        "WHERE request_uid = ?", (request_uid,)).rowcount == 1


# Deliberately enumerate copyable columns rather than inheriting future derived
# fields. The part after a cut is a new row; new rows get fresh ids and sync sequence numbers from the DB.
_ACTIVITY_COLUMNS = """
    app_name, bundle_id, window_title, site_domain, site_title, site_url,
    youtube_video_id, youtube_playlist_id, youtube_is_shorts, browser_name,
    site_source, platform, source, confidence, engagement_evidence,
    raw_context_json, exclusion_source, origin_device_id
"""
_RETAINED_STATE = (
    ("external_history_segments", "batch_id"),
    ("activity_classifications", "input_fingerprint, category, productivity, source, confidence, reason, model, "
     "prompt_version, taxonomy_version, request_id, latency_ms, classified_at, refreshed_at, ai_result, stale, classification_rule_id"),
    ("sync_classification_provenance", "provenance, rule_snapshot_kind"),
    ("activity_project_assignments", "project_id, source, confidence, reason, pass_id, chunk_fingerprint, assigned_at, stale"),
    ("team_project_assignments", "team_project_id, source, confidence, pass_id, chunk_fingerprint, assigned_at, stale"),
)


def cut_rows(conn: sqlite3.Connection, candidates: list[sqlite3.Row], start: datetime, end: datetime,
             *, account: str = "", collect_screen_links: bool = False) -> BoundedDeletionResult:
    """Caller owns BEGIN IMMEDIATE and recovery invalidation, even for no rows."""
    bounds = (_timestamp(start), _timestamp(end))
    conn.execute("INSERT OR IGNORE INTO bounded_history_windows VALUES (?, ?, ?)", (*bounds, account))
    replacements = {}
    old_screen_refs = {}
    collect_screen_links = collect_screen_links and bool(screen_activity_fence._objects(conn))
    video_ids = set()
    removed_uids = []
    changes = []
    for row in candidates:
        # One backwards legacy row must not block every later cut; the server
        # clamps it the same way.
        first = _stored_timestamp(row["started_at"])
        last = max(first, _stored_timestamp(row["ended_at"]))
        fragments = subtract_activity_window(first, last, row["duration_seconds"], start, end)
        if fragments is None:
            continue
        changes.append((row, first, fragments))
        if fragments and collect_screen_links and row['origin_device_id'] is None:
            # Take every old proof before the first write can rotate the epoch.
            old = _screen_reference(conn, row)
            if old is not None:
                old_screen_refs[row['id']] = old
    for row, first, fragments in changes:
        parent = row['id']
        if row["youtube_video_id"] is not None:
            video_ids.add(row["youtube_video_id"])
        retained = []
        kept_front = False
        for fragment in fragments:
            left, right = _timestamp(fragment.started_at), _timestamp(fragment.ended_at)
            if fragment.started_at == first:
                # Shortened in place: links, labels and direct decisions stay.
                kept_front = True
                conn.execute("UPDATE activity_segments SET ended_at = ?, duration_seconds = ? WHERE id = ?",
                             (right, fragment.duration_seconds, parent))
                retained.append(FragmentBinding(parent, row["started_at"], right))
                continue
            uid = remainder_uid(row["segment_uid"], end)
            existing = conn.execute("SELECT id, started_at, ended_at FROM activity_segments WHERE segment_uid = ?",
                                    (uid,)).fetchone()
            if existing is not None:
                # The server already cut this row and its part arrived first.
                retained.append(FragmentBinding(*existing))
                continue
            new_id = conn.execute(
                f"INSERT INTO activity_segments (segment_uid, started_at, ended_at, duration_seconds, {_ACTIVITY_COLUMNS}) "
                f"SELECT ?, ?, ?, ?, {_ACTIVITY_COLUMNS} FROM activity_segments WHERE id = ?",
                (uid, left, right, fragment.duration_seconds, parent),
            ).lastrowid
            for table, columns in _RETAINED_STATE:
                conn.execute(f"INSERT INTO {table}(segment_id, {columns}) SELECT ?, {columns} FROM {table} "
                             "WHERE segment_id = ?", (new_id, parent))
            conn.execute("""INSERT INTO activity_block_label_segments(label_id, segment_id)
                SELECT s.label_id, ? FROM activity_block_label_segments s
                JOIN activity_block_labels l ON l.id = s.label_id AND l.source = 'user'
                WHERE s.segment_id = ?""", (new_id, parent))
            retained.append(FragmentBinding(new_id, left, right))
        replacements[parent] = tuple(retained)
        if kept_front:
            # AI text written for the uncut row may describe the deleted time.
            # Deleting a row clears these through triggers; shortening does not.
            conn.execute("DELETE FROM activity_timeline_windows WHERE id IN "
                         "(SELECT window_id FROM activity_timeline_window_segments WHERE segment_id = ?)", (parent,))
            conn.execute("DELETE FROM activity_block_labels WHERE source = 'ai' AND id IN "
                         "(SELECT label_id FROM activity_block_label_segments WHERE segment_id = ?)", (parent,))
        else:
            if row["origin_device_id"] is None and row["segment_uid"]:
                removed_uids.append(row["segment_uid"])
            # The browser's import key remains (ON DELETE SET NULL) as a dedupe guard.
            conn.execute("DELETE FROM activity_segments WHERE id = ?", (parent,))
    for video_id in video_ids:
        conn.execute("DELETE FROM youtube_video_metadata WHERE video_id = ? AND NOT EXISTS "
                     "(SELECT 1 FROM activity_segments WHERE youtube_video_id = ?)", (video_id, video_id))
    # Resolve after all mutations: the fence may rotate its epoch during the
    # cut. These replacements never alone authorize a read; the screen store
    # must also match the capture's complete pre-cut proof.
    screen_links = []
    for parent, old in old_screen_refs.items():
        fragments = []
        for fragment in replacements[parent]:
            stored = conn.execute('SELECT * FROM activity_segments WHERE id = ?', (fragment.segment_id,)).fetchone()
            current = _screen_reference(conn, stored)
            if current is not None:
                fragments.append(current)
        if fragments:
            screen_links.append((old, tuple(fragments)))
    return BoundedDeletionResult(*bounds, replacements, tuple(screen_links), tuple(removed_uids))
