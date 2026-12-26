"""Time-bound geometry for the recent-history deletion protocol.

These calculations are independent of row identity and persistence. Callers
must not replace the legacy overlapping-row deletion with this policy.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone


@dataclass(frozen=True)
class RetainedActivity:
    started_at: datetime
    ended_at: datetime
    duration_seconds: int


def _utc(value: datetime) -> datetime:
    if value.utcoffset() is None:
        raise ValueError("Bounded history deletion requires explicit UTC offsets")
    return value.astimezone(timezone.utc)


def subtract_activity_window(
    started_at: datetime,
    ended_at: datetime,
    duration_seconds: int,
    start: datetime,
    end: datetime,
) -> tuple[RetainedActivity, ...] | None:
    """Subtract [start, end); None means unchanged, () means no survivors.

    Use the timeline's sampled end, including records where the first capture
    gave both endpoints the same timestamp. Fragments retain the parent sample
    density to whole-second tracker precision, rounded down so the timeline
    never extends a retained fragment back into the deleted range. Even a
    subsecond fragment with zero whole seconds retains its original evidence.
    """
    start, end = _utc(start), _utc(end)
    if start >= end:
        raise ValueError("Bounded history deletion requires a positive window")
    first, observed_end = _utc(started_at), _utc(ended_at)
    if observed_end < first or duration_seconds < 0:
        raise ValueError("Invalid stored activity interval")
    last = max(observed_end, first + timedelta(seconds=duration_seconds))
    if first == last:
        return () if start <= first < end else None
    if last <= start or first >= end:
        return None

    effective_span = last - first
    return tuple(
        RetainedActivity(left, right, (right - left) * duration_seconds // effective_span)
        for left, right in ((first, min(start, last)), (max(end, first), last))
        if left < right
    )
