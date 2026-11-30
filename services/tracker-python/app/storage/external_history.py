"""Preview, apply and remove user-selected local history imports."""

from __future__ import annotations

import hashlib
import json
import math
import sqlite3
import uuid
from collections import Counter
from datetime import datetime, timezone

from app.storage.database_maintenance import permanent_deletion_guard
from app.tracker.activity_file_import import ImportErrorCode, _intervals, _overlaps, parse_activity_file
from app.capture_platform import CAPTURE_PLATFORM
from app.tracker.app_exclusion import match_exclusion

EXTERNAL_HISTORY_SOURCE = "external-history-import"
# The classification stored with an imported row when its file carried one.
IMPORTED_CLASSIFICATION_SOURCE = "import"

SCHEMA = """
CREATE TABLE IF NOT EXISTS external_history_batches (
    id TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS external_history_segments (
    segment_id INTEGER PRIMARY KEY REFERENCES activity_segments(id) ON DELETE CASCADE,
    batch_id TEXT NOT NULL REFERENCES external_history_batches(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_external_history_segments_batch ON external_history_segments(batch_id);
CREATE TABLE IF NOT EXISTS external_history_totals (
    timestamp TEXT NOT NULL,
    app TEXT NOT NULL,
    seconds INTEGER NOT NULL,
    batch_id TEXT NOT NULL REFERENCES external_history_batches(id) ON DELETE CASCADE,
    PRIMARY KEY (timestamp, app COLLATE NOCASE)
);
CREATE INDEX IF NOT EXISTS idx_external_history_totals_batch ON external_history_totals(batch_id);
"""


def _iso(timestamp: int) -> str:
    return datetime.fromtimestamp(timestamp, timezone.utc).isoformat(timespec="seconds")


def _prune_empty_batches(conn: sqlite3.Connection) -> None:
    conn.execute("""
        DELETE FROM external_history_batches
        WHERE id NOT IN (SELECT batch_id FROM external_history_segments)
          AND id NOT IN (SELECT batch_id FROM external_history_totals)
    """)


def delete_totals_in_range(conn: sqlite3.Connection, start: str | None, end: str | None, *, dry_run: bool) -> int:
    predicate = "WHERE 1=1"
    params = []
    if start:
        predicate += " AND timestamp >= ?"
        params.append(start)
    if end:
        predicate += " AND timestamp <= ?"
        params.append(end)
    if dry_run:
        return conn.execute("SELECT count(*) FROM external_history_totals " + predicate, params).fetchone()[0]
    count = conn.execute("DELETE FROM external_history_totals " + predicate, params).rowcount
    _prune_empty_batches(conn)
    return count


def _list_batches(conn: sqlite3.Connection) -> dict:
    rows = conn.execute("""
        WITH totals AS (
            SELECT batch_id, COUNT(*) AS count, SUM(seconds) AS seconds,
                   MIN(timestamp) AS start, MAX(timestamp) AS end
            FROM external_history_totals GROUP BY batch_id
        ), timeline AS (
            SELECT links.batch_id, COUNT(*) AS count, SUM(s.duration_seconds) AS seconds,
                   MIN(s.started_at) AS start, MAX(s.ended_at) AS end
            FROM external_history_segments links JOIN activity_segments s ON s.id = links.segment_id
            GROUP BY links.batch_id
        )
        SELECT b.id, b.provider, b.created_at AS createdAt,
               COALESCE(timeline.count, totals.count) AS count,
               COALESCE(timeline.seconds, totals.seconds) AS seconds,
               COALESCE(timeline.start, totals.start) AS start,
               COALESCE(timeline.end, totals.end) AS end
        FROM external_history_batches b LEFT JOIN totals ON totals.batch_id = b.id
        LEFT JOIN timeline ON timeline.batch_id = b.id
        WHERE timeline.count > 0 OR totals.count > 0
        ORDER BY b.created_at DESC, b.id DESC
    """)
    return {"batches": [dict(row) for row in rows]}


def _report(conn: sqlite3.Connection, batch_id: str) -> dict:
    rows = conn.execute("""
        SELECT app, SUM(seconds) AS seconds FROM external_history_totals
        WHERE batch_id = ? GROUP BY app COLLATE NOCASE ORDER BY seconds DESC, app
    """, (batch_id,))
    return {"apps": [dict(row) for row in rows]}


def _remove(db, batch_id: str) -> dict:
    with permanent_deletion_guard(
        db.db_path, db.connect(), on_backup_error=db._record_post_delete_backup_error,
    ) as invalidate_recovery_copies:
        with db.connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            segment_ids = {str(row[0]) for row in conn.execute(
                "SELECT segment_id FROM external_history_segments WHERE batch_id = ?", (batch_id,),
            )}
            totals = conn.execute(
                "SELECT count(*) FROM external_history_totals WHERE batch_id = ?", (batch_id,),
            ).fetchone()[0]
            if segment_ids or totals:
                invalidate_recovery_copies()
                db._delete_project_windows_for_segment_ids(conn, segment_ids)
                conn.execute("""
                    DELETE FROM activity_segments WHERE id IN (
                      SELECT segment_id FROM external_history_segments WHERE batch_id = ?
                    ) AND source = ?
                """, (batch_id, EXTERNAL_HISTORY_SOURCE))
            conn.execute("DELETE FROM external_history_batches WHERE id = ?", (batch_id,))
    return {"removed": len(segment_ids) + totals}


def _occupied(db, conn: sqlite3.Connection, start: int, end: int) -> list[tuple[int, int]]:
    start_text, end_text = _iso(start), _iso(end)
    # Use the same overlap contract as the personal timeline, including the
    # effective sampled tail of an existing Drifty capture.
    params: list[str] = []
    query = db._append_timeline_overlap_filters(
        "SELECT started_at, ended_at, duration_seconds FROM activity_segments WHERE 1=1",
        params, start_text, end_text,
    )
    rows = conn.execute(query, params)
    ranges = []
    for row in rows:
        first = db._timestamp_seconds(row["started_at"])
        last = db._timestamp_seconds(row["ended_at"])
        ranges.append((math.floor(first), math.ceil(max(last, first + (row["duration_seconds"] or 0)))))
    return _intervals(ranges)


def _plan(db, conn: sqlite3.Connection, parsed) -> tuple[list[tuple], list[tuple], dict]:
    excluded_rules = db._get_excluded_app_rules(conn)
    excluded = 0
    overlap = 0
    additions: list[tuple] = []
    totals: list[tuple] = []
    if parsed.records:
        occupied = _occupied(db, conn, min(row.start for row in parsed.records), max(row.end for row in parsed.records))
        occupied_ends = [end for _start, end in occupied]
        last_accepted_end = 0
        for row in sorted(parsed.records, key=lambda record: (record.start, record.end, record.app, record.domain, record.title)):
            if match_exclusion(row.app, row.bundle or None, row.domain or None, None, excluded_rules):
                excluded += 1
                continue
            cursor = max(row.start, last_accepted_end)
            covered = cursor > row.start
            intervals = []
            for existing_start, existing_end in _overlaps(occupied, occupied_ends, cursor, row.end):
                if cursor >= row.end:
                    break
                covered = True
                if cursor < existing_start:
                    intervals.append((cursor, existing_start))
                cursor = max(cursor, existing_end)
            if cursor < row.end:
                intervals.append((cursor, row.end))
            if covered:
                overlap += 1
            for start, end in intervals:
                seconds = end - start
                if row.recorded_seconds is not None:
                    density = row.recorded_seconds / (row.end - row.start)
                    seconds = round((end - row.start) * density) - round((start - row.start) * density)
                if seconds > 0:
                    additions.append((
                        _iso(start), _iso(end), seconds, row.app, row.title, row.bundle, row.domain,
                        row.category, row.productivity,
                    ))
                    last_accepted_end = end
    if parsed.totals:
        aggregated: Counter = Counter()
        labels = {}
        for row in parsed.totals:
            if match_exclusion(row.app, None, None, None, excluded_rules):
                excluded += 1
                continue
            key = (_iso(row.timestamp), row.app.casefold())
            labels.setdefault(key, row.app)
            aggregated[key] += row.seconds
        if aggregated:
            boundaries = sorted(aggregated)
            existing = {(row[0], row[1].casefold()) for row in conn.execute(
                "SELECT timestamp, app FROM external_history_totals WHERE timestamp BETWEEN ? AND ?",
                (boundaries[0][0], boundaries[-1][0]),
            )}
            for key in boundaries:
                if key in existing:
                    overlap += 1
                else:
                    totals.append((key[0], labels[key], aggregated[key]))
    # Bind the apply to exactly what the preview showed without retaining the
    # source file or returning activity text to the renderer.
    digest = hashlib.sha256()
    for row in additions + totals:
        digest.update(json.dumps(row, ensure_ascii=True).encode())
        digest.update(b"\n")
    # What the person checks before importing: the busiest apps, the first
    # record (to catch a wrong time zone) and time per UTC hour, which the
    # app groups into its own local days.
    app_seconds: Counter = Counter()
    app_labels: dict[str, str] = {}
    hours: Counter = Counter()
    for start, _end, seconds, app, *_rest in additions:
        app_labels.setdefault(app.casefold(), app)
        app_seconds[app.casefold()] += seconds
        hours[start[:13] + ":00:00+00:00"] += seconds
    for timestamp, app, seconds in totals:
        app_labels.setdefault(app.casefold(), app)
        app_seconds[app.casefold()] += seconds
        hours[timestamp[:13] + ":00:00+00:00"] += seconds
    first = additions[0] if additions else None
    preview = {
        "apps": [{"app": app_labels[key], "seconds": seconds} for key, seconds in app_seconds.most_common(5)],
        "hours": sorted(hours.items()),
        "first": {"start": first[0], "app": first[3]} if first else None,
        "zoneAssumed": parsed.zone_assumed,
        "start": additions[0][0] if additions else totals[0][0] if totals else None,
        "end": additions[-1][1] if additions else totals[-1][0] if totals else None,
        "count": len(additions) + len(totals),
        "seconds": sum(row[2] for row in additions + totals),
        # Time that keeps the source app's own classification.
        "classifiedSeconds": sum(row[2] for row in additions if row[7]),
        "excluded": excluded,
        "overlap": overlap,
        "invalid": parsed.invalid,
        "plan": digest.hexdigest(),
    }
    return additions, totals, preview


def _write_batch(conn: sqlite3.Connection, provider: str, additions: list[tuple], totals: list[tuple]) -> str:
    batch_id = str(uuid.uuid4())
    conn.execute(
        "INSERT INTO external_history_batches VALUES (?, ?, ?)",
        (batch_id, provider, _iso(round(datetime.now(timezone.utc).timestamp()))),
    )
    # An exact Drifty classification outranks Drifty's app registry; a category
    # read from another tracker yields to it (packages/domain aggregation.ts).
    confidence = 1.0 if provider == "drifty" else 0.6
    classified_at = _iso(round(datetime.now(timezone.utc).timestamp()))
    for start, end, seconds, app, title, bundle, domain, category, productivity in additions:
        platform = "macos" if bundle else "windows" if app.lower().endswith(".exe") else CAPTURE_PLATFORM
        segment_id = conn.execute("""
            INSERT INTO activity_segments (
                started_at, ended_at, duration_seconds, app_name, window_title,
                bundle_id, site_domain, platform, source
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (start, end, seconds, app, title or None, bundle or None, domain or None, platform,
                EXTERNAL_HISTORY_SOURCE)).lastrowid
        if category:
            conn.execute("""
                INSERT INTO activity_classifications (
                    segment_id, input_fingerprint, category, productivity, source, confidence,
                    reason, classified_at, ai_result, stale
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0)
            """, (segment_id, IMPORTED_CLASSIFICATION_SOURCE, category, productivity,
                    IMPORTED_CLASSIFICATION_SOURCE, confidence, f"Imported from {provider}", classified_at))
        # Also omit the sync identity so an older desktop version opening this
        # database cannot send an imported row through its unfiltered outbox.
        conn.execute("UPDATE activity_segments SET segment_uid = NULL, sync_seq = 0 WHERE id = ?", (segment_id,))
        conn.execute("INSERT INTO external_history_segments VALUES (?, ?)", (segment_id, batch_id))
    conn.executemany(
        "INSERT INTO external_history_totals (timestamp, app, seconds, batch_id) VALUES (?, ?, ?, ?)",
        ((*total, batch_id) for total in totals),
    )
    return batch_id


def activity_import(db, payload: dict) -> dict:
    action = payload.get("action")
    if action in ("remove", "report"):
        batch_id = payload.get("batchId")
        try:
            batch_id = str(uuid.UUID(batch_id))
        except (ValueError, TypeError, AttributeError):
            raise ImportErrorCode("wrong_format") from None
        if action == "remove":
            return _remove(db, batch_id)
        with db.connect() as conn:
            return _report(conn, batch_id)
    if action == "list":
        with db.connect() as conn:
            return _list_batches(conn)
    if action not in ("preview", "apply"):
        raise ImportErrorCode("wrong_format")
    provider = payload.get("provider")
    parsed = parse_activity_file(provider, payload.get("contents"), payload.get("timezone"))
    with db.connect() as conn:
        conn.execute("BEGIN IMMEDIATE" if action == "apply" else "BEGIN")
        additions, totals, result = _plan(db, conn, parsed)
        batch_id = None
        if action == "apply":
            if result["plan"] != payload.get("plan"):
                raise ImportErrorCode("preview_changed")
            if additions or totals:
                batch_id = _write_batch(conn, provider, additions, totals)
        return {**result, "batchId": batch_id}
