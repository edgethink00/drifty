"""Conservative reconciliation planner for one authenticated origin's row.

Not a transport endpoint. A caller must establish root ownership from the cloud
ledger and fetch the latest origin-side snapshot under a compare-and-swap
fence. A cached row on a receiving device is not an origin snapshot.
"""
from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Iterable

from app.storage.bounded_history_store import canonical_request_uid


class ReconciliationRequired(ValueError):
    """A replacement would need more evidence; do not move the sync cursor."""


@dataclass(frozen=True)
class OriginSnapshot:
    root_uid: str
    started_at: datetime
    observed_end: datetime
    sample_seconds: int


@dataclass(frozen=True)
class Fragment:
    uid: str
    start: datetime
    end: datetime
    samples: int


@dataclass(frozen=True)
class Repair:
    # Same UID + different duration requires an explicit versioned replacement,
    # not an ordinary upsert. The backend must compare the expected rows first.
    expected: tuple[Fragment, ...]
    replacement: tuple[Fragment, ...]


def _utc(value: datetime) -> datetime:
    if value.utcoffset() is None:
        raise ValueError('Reconciliation requires explicit UTC offsets')
    return value.astimezone(timezone.utc)


def _windows(cuts: Iterable[tuple[datetime, datetime]]) -> list[tuple[datetime, datetime]]:
    result = []
    for start, end in sorted((_utc(start), _utc(end)) for start, end in cuts):
        if start >= end:
            raise ValueError('Invalid bounded cut')
        if result and start <= result[-1][1]:
            result[-1] = (result[-1][0], max(result[-1][1], end))
        else:
            result.append((start, end))
    return result


def _subtract(start: datetime, end: datetime, cuts: list[tuple[datetime, datetime]]
              ) -> list[tuple[datetime, datetime]]:
    if start == end:
        return [] if any(a <= start < b for a, b in cuts) else [(start, end)]
    kept = []
    for lower, upper in cuts:
        if upper <= start:
            continue
        if lower >= end:
            break
        if start < lower:
            kept.append((start, lower))
        start = upper
        if start >= end:
            return kept
    kept.append((start, end))
    return kept


def _uid(root: str, start: datetime, end: datetime) -> str:
    return str(uuid.uuid5(uuid.NAMESPACE_URL, 'drifty:bounded-activity:v1:' + root + ':'
                          + start.isoformat(timespec='microseconds') + ':' + end.isoformat(timespec='microseconds')))


def plan_origin_repair(origin: OriginSnapshot, cloud: Iterable[Fragment],
                       cuts: Iterable[tuple[datetime, datetime]]) -> Repair:
    """Stage an origin replacement only if it covers *all* retained cloud time.

    The origin is authoritative for sample density, not a license to drop cloud
    time outside its proven span. Refuse incomplete or divergent provenance.
    The operation covers one lineage; unrelated roots are never candidates.
    """
    root = canonical_request_uid(origin.root_uid)
    first, observed_end = _utc(origin.started_at), _utc(origin.observed_end)
    if observed_end < first or type(origin.sample_seconds) is not int or origin.sample_seconds < 0:
        raise ValueError('Invalid captured origin snapshot')
    last = max(observed_end, first + timedelta(seconds=origin.sample_seconds))
    windows = _windows(cuts)
    spans = _subtract(first, last, windows)
    exact = spans != [(first, last)]
    replacement = tuple(Fragment(_uid(root, a, b) if exact else root, a, b,
        (b - a) * origin.sample_seconds // (last - first) if first != last else 0) for a, b in spans)
    expected = []
    seen = set()
    for row in cloud:
        a, b = _utc(row.start), _utc(row.end)
        if a > b or type(row.samples) is not int or not 0 <= row.samples <= (b-a) // timedelta(seconds=1):
            raise ReconciliationRequired('Invalid cloud fragment geometry')
        if row.uid in seen or row.uid not in (root, _uid(root, a, b)):
            raise ReconciliationRequired('Cloud fragment is not proven to belong to this root')
        seen.add(row.uid)
        outside = _subtract(a, b, windows)
        if any(not any(x <= left and right <= y and (left != right or x == y or left < y)
                       for x, y in spans) for left, right in outside):
            raise ReconciliationRequired('Origin snapshot does not cover retained cloud time')
        expected.append(Fragment(row.uid, a, b, row.samples))
    return Repair(tuple(sorted(expected, key=lambda row: (row.start, row.end, row.uid))), replacement)
