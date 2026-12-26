"""Conservative SQLite writer for an already-cut, known origin lineage.

This is private composition with bounded_repair_inbox.commit. It accepts only
one-to-one extensions of live fragments, preserving local project, labels and
classification by updating the stable SQLite row ID. Absence, ambiguous
splits, local-origin writes and unknown provenance require separate recovery.
"""
from __future__ import annotations

import sqlite3
from dataclasses import dataclass

from app.storage import bounded_history_store as store
from app.storage.bounded_repair_inbox import MAX_IDS, RepairDelivery
from app.storage.bounded_sync_inbox import _cursor
from app.storage.bounded_sync_reconciliation import Fragment, _uid


@dataclass(frozen=True)
class RepairRows:
    fragments: tuple[Fragment, ...]
    span_us: int
    samples: int


def decode_event(event: dict, cut_head: dict) -> tuple[RepairDelivery, RepairRows]:
    """Translate the isolated pull response, using only geometry and identity."""
    error = 'invalid_bounded_repair_delivery'
    if not isinstance(event, dict) or not isinstance(cut_head, dict):
        raise ValueError(error)
    if any(not isinstance(event.get(key), list) for key in ('retiredIds', 'replacementIds', 'replacements')):
        raise ValueError(error)
    uid = event['requestUid']
    delivery = RepairDelivery(uid, event['serverUpdatedAt'] + '|' + uid, cut_head['cursor'],
                             event['originDeviceId'], event['rootUid'], event['originRevision'],
                             tuple(event['retiredIds']), tuple(event['replacementIds'])).validated()
    if (_cursor(delivery.cut_head)[1] != cut_head['uid']
        or not 0 < len(event['replacements']) <= MAX_IDS):
        raise ValueError(error)
    fragments = []
    density = None
    for row in event['replacements']:
        common = (row['span_us'], row['sample_seconds'])
        if row['device_id'] != delivery.origin or (density is not None and common != density):
            raise ValueError(error)
        density = common
        fragments.append(Fragment(row['segment_uid'], store.parse_iso_datetime(row['started_at']),
                                  store.parse_iso_datetime(row['ended_at']), row['duration_seconds']))
    return delivery, RepairRows(tuple(fragments), *density)


def apply(conn: sqlite3.Connection, delivery: RepairDelivery, rows: RepairRows) -> set[str]:
    error = 'bounded_history_reconciliation_required'
    if not conn.in_transaction:
        raise ValueError(error)
    if (type(rows.span_us) is not int or type(rows.samples) is not int or rows.span_us <= 0
        or not 0 <= rows.samples <= rows.span_us // 1_000_000
        or set(delivery.replacements) != {row.uid for row in rows.fragments}
        or len(rows.fragments) != len(delivery.replacements)):
        # Omitted live refs may have been superseded by later cuts. Do not
        # infer removals or move the repair cursor for that case here.
        raise ValueError(error)
    ordered = sorted(rows.fragments, key=lambda row: row.start)
    if not ordered:
        raise ValueError(error)
    for i, row in enumerate(ordered):
        if (row.start.utcoffset() is None or row.end.utcoffset() is None or row.end <= row.start
            or i > 0 and ordered[i - 1].end > row.start
            or row.uid != _uid(delivery.root, row.start, row.end)
            or type(row.samples) is not int
            or row.samples != store._microseconds(row.end - row.start) * rows.samples // rows.span_us
            or store.crosses_cut(conn, store._timestamp(row.start), store._timestamp(row.end), row.samples)):
            raise ValueError(error)
    matches = conn.execute('''SELECT s.id,s.started_at,s.ended_at,s.duration_seconds,s.segment_uid,s.origin_device_id
        FROM activity_segments s JOIN bounded_activity_lineage l ON l.segment_id=s.id WHERE l.root_uid=?''',
                           (delivery.root,)).fetchall()
    if len(matches) != len(ordered):
        raise ValueError(error)
    changes = []
    consumed = set()
    for replacement in ordered:
        eligible = [old for old in matches if (
            replacement.start <= store._stored_timestamp(old['started_at'])
            < store._stored_timestamp(old['ended_at']) <= replacement.end
        )]
        if len(eligible) != 1:
            raise ValueError(error)
        old = eligible[0]
        uid = old['segment_uid']
        if (old['id'] in consumed or old['origin_device_id'] != delivery.origin
            or (uid != replacement.uid and uid not in delivery.retired)):
            raise ValueError(error)
        if (uid != replacement.uid and conn.execute('SELECT 1 FROM activity_segments WHERE segment_uid=?',
                                                   (replacement.uid,)).fetchone()
            or conn.execute('SELECT 1 FROM bounded_activity_retired WHERE segment_uid=?', (replacement.uid,)).fetchone()):
            raise ValueError(error)
        consumed.add(old['id'])
        changes.append((old, replacement))
    # Reject retirements of an unrelated or local row even if they are no
    # longer part of this lineage (e.g. an independently changed local cache).
    for uid in delivery.retired:
        row = conn.execute('SELECT id FROM activity_segments WHERE segment_uid=?', (uid,)).fetchone()
        if row is not None and row['id'] not in consumed:
            raise ValueError(error)
    for old, replacement in changes:
        conn.execute('''UPDATE activity_segments SET segment_uid=?,started_at=?,ended_at=?,duration_seconds=?
                        WHERE id=?''', (replacement.uid, store._timestamp(replacement.start),
                                        store._timestamp(replacement.end), replacement.samples, old['id']))
        conn.execute('UPDATE bounded_activity_lineage SET span_us=?,sample_seconds=? WHERE segment_id=?',
                     (rows.span_us, rows.samples, old['id']))
    conn.executemany('INSERT OR IGNORE INTO bounded_activity_retired VALUES (?)', [(uid,) for uid in delivery.retired])
    return {str(segment_id) for segment_id in consumed}
