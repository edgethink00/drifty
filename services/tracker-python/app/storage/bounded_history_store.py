"""Local transaction primitives for exact recent-history deletion.

Not a command: an orchestrator must coordinate screen evidence and sync
before exposing this operation. Never feed these bounds to a legacy tombstone.
"""
from __future__ import annotations

import json
import sqlite3
import uuid
from dataclasses import asdict, dataclass
from datetime import datetime, timedelta, timezone

from app.storage.bounded_activity_delete import subtract_activity_window
from app.storage import screen_activity_binding, screen_activity_fence
from app.storage.screen_activity_reader import _record_wire
from app.storage.timestamps import parse_iso_datetime


def ensure_schema(conn: sqlite3.Connection) -> None:
    conn.execute("""CREATE TABLE IF NOT EXISTS bounded_history_windows (
        start_utc TEXT NOT NULL,
        end_utc TEXT NOT NULL,
        PRIMARY KEY (start_utc, end_utc)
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
    conn.execute("""CREATE TABLE IF NOT EXISTS bounded_activity_retired (
        segment_uid TEXT PRIMARY KEY NOT NULL
    ) WITHOUT ROWID""")
    conn.execute("""CREATE TABLE IF NOT EXISTS bounded_local_origin_geometry (
        account TEXT NOT NULL, device TEXT NOT NULL, generation TEXT NOT NULL,
        root_uid TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision > 0),
        start_utc TEXT NOT NULL, span_us INTEGER NOT NULL CHECK(span_us > 0),
        samples INTEGER NOT NULL CHECK(samples >= 0),
        PRIMARY KEY (account,device,generation,root_uid)
    ) WITHOUT ROWID""")
    conn.execute("""CREATE TABLE IF NOT EXISTS bounded_activity_lineage (
        segment_id INTEGER PRIMARY KEY REFERENCES activity_segments(id) ON DELETE CASCADE,
        root_uid TEXT NOT NULL,
        span_us INTEGER NOT NULL CHECK(span_us > 0),
        sample_seconds INTEGER NOT NULL CHECK(sample_seconds >= 0)
    )""")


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


def crosses_cut(conn: sqlite3.Connection, started_at: str, ended_at: str, duration_seconds: int) -> bool:
    if not conn.execute("SELECT 1 FROM bounded_history_windows LIMIT 1").fetchone():
        return False
    first = _stored_timestamp(started_at)
    last = max(_stored_timestamp(ended_at), first + timedelta(seconds=duration_seconds))
    if first == last:
        return conn.execute("SELECT 1 FROM bounded_history_windows WHERE start_utc <= ? AND end_utc > ? LIMIT 1",
                            (_timestamp(first), _timestamp(first))).fetchone() is not None
    return conn.execute("SELECT 1 FROM bounded_history_windows WHERE start_utc < ? AND end_utc > ? LIMIT 1",
                        (_timestamp(last), _timestamp(first))).fetchone() is not None


def reject_stale_synced_row(conn: sqlite3.Connection, item: dict) -> None:
    samples = int(item.get("durationSeconds") or 0)
    fragment = conn.execute("""SELECT s.started_at, s.ended_at, s.duration_seconds, s.origin_device_id
        FROM bounded_activity_lineage l JOIN activity_segments s ON s.id = l.segment_id
        WHERE s.segment_uid = ?""", (item["segmentUid"],)).fetchone()
    if (conn.execute("SELECT 1 FROM bounded_activity_retired WHERE segment_uid = ?", (item["segmentUid"],)).fetchone()
        or crosses_cut(conn, item["startedAt"], item["endedAt"], samples)
        or (fragment is not None and fragment["origin_device_id"] is not None and (
            fragment["origin_device_id"] != item["originDeviceId"]
            or _stored_timestamp(fragment["started_at"]) != _stored_timestamp(item["startedAt"])
            or _stored_timestamp(fragment["ended_at"]) != _stored_timestamp(item["endedAt"])
            or fragment["duration_seconds"] != samples))):
        # Reject the whole page; a caller must refetch instead of committing a
        # cursor past an unresolved row that may carry surviving activity.
        raise ValueError("bounded_history_reconciliation_required")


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
    boundary = last is not None and (
        conn.execute("SELECT 1 FROM bounded_activity_lineage WHERE segment_id = ?", (last["id"],)).fetchone()
        or conn.execute("SELECT 1 FROM bounded_history_windows WHERE start_utc < ? AND end_utc > ? LIMIT 1",
                        (stamp, _timestamp(_stored_timestamp(last["started_at"])))).fetchone()
    )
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
# fields. New rows get fresh ids and sync sequence numbers from the DB.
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


def _origin_scope(conn: sqlite3.Connection) -> tuple[str, str, str] | None:
    meta = dict(conn.execute("SELECT key,value FROM tracker_meta WHERE key IN "
                             "('sync_account_id','sync_device_id','sync_generation')"))
    try:
        account, device, generation = (meta[key] for key in ('sync_account_id','sync_device_id','sync_generation'))
        if int(generation) <= 0:
            return None
        return canonical_request_uid(account), canonical_request_uid(device), generation
    except (KeyError, ValueError, TypeError):
        return None


def origin_geometry(conn: sqlite3.Connection, root: str) -> dict | None:
    root = canonical_request_uid(root)
    scope = _origin_scope(conn)
    if scope is None:
        return None
    found = conn.execute('''SELECT revision,start_utc,span_us,samples FROM bounded_local_origin_geometry
        WHERE account=? AND device=? AND generation=? AND root_uid=?''', (*scope, root)).fetchone()
    if found is None or not conn.execute('''SELECT 1 FROM bounded_activity_lineage l
        JOIN activity_segments s ON s.id=l.segment_id WHERE l.root_uid=? AND s.origin_device_id IS NULL
          AND s.started_at=?''', (root, found[1])).fetchone():
        return None
    revision, first, span, samples = found
    return {'rootUid': root, 'revision': revision, 'startedAt': first,
            'effectiveEnd': _timestamp(_stored_timestamp(first)+timedelta(microseconds=span)), 'samples': samples}


def cut_rows(conn: sqlite3.Connection, candidates: list[sqlite3.Row], start: datetime, end: datetime,
             *, collect_screen_links: bool = False) -> BoundedDeletionResult:
    """Caller owns BEGIN IMMEDIATE and recovery invalidation, even for no rows."""
    bounds = (_timestamp(start), _timestamp(end))
    conn.execute("INSERT OR IGNORE INTO bounded_history_windows VALUES (?, ?)", bounds)
    replacements = {}
    old_screen_refs = {}
    collect_screen_links = collect_screen_links and bool(screen_activity_fence._objects(conn))
    video_ids = set()
    changes = []
    for row in candidates:
        first, last = _stored_timestamp(row["started_at"]), _stored_timestamp(row["ended_at"])
        fragments = subtract_activity_window(first, last, row["duration_seconds"], start, end)
        if fragments is None:
            continue
        changes.append((row, first, last, fragments))
        if fragments and collect_screen_links and row['origin_device_id'] is None:
            # Take every old proof before the first write can rotate the epoch.
            old = _screen_reference(conn, row)
            if old is not None:
                old_screen_refs[row['id']] = old
    origin_scope = _origin_scope(conn) if changes else None
    roots_touched = set()
    for row, first, last, fragments in changes:
        parent = row['id']
        if row["youtube_video_id"] is not None:
            video_ids.add(row["youtube_video_id"])
        lineage = conn.execute("SELECT * FROM bounded_activity_lineage WHERE segment_id = ?", (parent,)).fetchone()
        root_uid = lineage["root_uid"] if lineage else row["segment_uid"]
        samples = lineage["sample_seconds"] if lineage else row["duration_seconds"]
        span = lineage["span_us"] if lineage else _microseconds(max(last - first, timedelta(seconds=samples)))
        roots_touched.add(root_uid)
        # Keep only numeric source geometry for proven local writers. Anchor
        # it at a surviving start, not an observation inside the deleted gap.
        if (origin_scope is not None and row['origin_device_id'] is None and lineage is None
            and fragments and fragments[0].started_at == first and row['sync_seq'] > 0):
            conn.execute('''INSERT INTO bounded_local_origin_geometry VALUES (?,?,?,?,?,?,?,?)
                ON CONFLICT(account,device,generation,root_uid) DO UPDATE SET revision=excluded.revision,
                start_utc=excluded.start_utc,span_us=excluded.span_us,samples=excluded.samples
                WHERE excluded.revision>revision''', (*origin_scope,root_uid,row['sync_seq'],_timestamp(first),span,samples))
        retained = []
        for fragment in fragments:
            left, right = _timestamp(fragment.started_at), _timestamp(fragment.ended_at)
            uid = str(uuid.uuid5(uuid.NAMESPACE_URL, f"drifty:bounded-activity:v1:{root_uid}:{left}:{right}"))
            # A later authenticated cut can restore a deterministic earlier
            # geometry, just like the locked cloud cut. A pull never does this.
            conn.execute('DELETE FROM bounded_activity_retired WHERE segment_uid=?', (uid,))
            duration = _microseconds(fragment.ended_at - fragment.started_at) * samples // span
            new_id = conn.execute(
                f"INSERT INTO activity_segments (segment_uid, started_at, ended_at, duration_seconds, {_ACTIVITY_COLUMNS}) "
                f"SELECT ?, ?, ?, ?, {_ACTIVITY_COLUMNS} FROM activity_segments WHERE id = ?",
                (uid, left, right, duration, parent),
            ).lastrowid
            conn.execute("INSERT INTO bounded_activity_lineage VALUES (?, ?, ?, ?)", (new_id, root_uid, span, samples))
            for table, columns in _RETAINED_STATE:
                conn.execute(f"INSERT INTO {table}(segment_id, {columns}) SELECT ?, {columns} FROM {table} "
                             "WHERE segment_id = ?", (new_id, parent))
            conn.execute("""INSERT INTO activity_block_label_segments(label_id, segment_id)
                SELECT s.label_id, ? FROM activity_block_label_segments s
                JOIN activity_block_labels l ON l.id = s.label_id AND l.source = 'user'
                WHERE s.segment_id = ?""", (new_id, parent))
            retained.append(FragmentBinding(new_id, left, right))
        replacements[parent] = tuple(retained)
        conn.execute("INSERT INTO bounded_activity_retired VALUES (?)", (row["segment_uid"],))
        # The browser's import key remains (ON DELETE SET NULL) as a dedupe guard.
        conn.execute("DELETE FROM activity_segments WHERE id = ?", (parent,))
    for root in roots_touched:
        # Drop the provenance if no surviving local fragment is still anchored
        # at this start (including when a later cut covers the original start).
        conn.execute('''DELETE FROM bounded_local_origin_geometry WHERE root_uid=? AND NOT EXISTS (
            SELECT 1 FROM bounded_activity_lineage l JOIN activity_segments s ON s.id=l.segment_id
            WHERE l.root_uid=? AND s.origin_device_id IS NULL AND s.started_at=bounded_local_origin_geometry.start_utc)''',
            (root,root))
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
    return BoundedDeletionResult(*bounds, replacements, tuple(screen_links))
