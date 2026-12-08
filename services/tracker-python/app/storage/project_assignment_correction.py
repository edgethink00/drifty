"""Reversible edits to one local personal project assignment."""
from __future__ import annotations

import sqlite3
from datetime import datetime, timezone
from typing import Any


_FIELDS = (
    "projectId", "source", "confidence", "reason", "passId", "chunkFingerprint", "assignedAt", "stale",
)
_MANUAL_REASON = "Manual project correction."


def project_assignment_from_row(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "segmentId": str(row["segment_id"]),
        "projectId": row["project_id"],
        "source": row["source"],
        "confidence": row["confidence"],
        "reason": row["reason"],
        "passId": row["pass_id"],
        "chunkFingerprint": row["chunk_fingerprint"],
        "assignedAt": row["assigned_at"],
        "stale": bool(row["stale"]),
    }


def _read_assignment(conn: sqlite3.Connection, segment_id: int) -> dict[str, Any] | None:
    row = conn.execute(
        "SELECT * FROM activity_project_assignments WHERE segment_id = ?", (segment_id,),
    ).fetchone()
    return project_assignment_from_row(row) if row is not None else None


def _require_project(conn: sqlite3.Connection, project_id: str | None) -> None:
    if project_id is not None and not conn.execute("SELECT 1 FROM projects WHERE id = ?", (project_id,)).fetchone():
        raise ValueError("Project is no longer available.")


def _segment_id(value: Any) -> int:
    if not isinstance(value, str) or not value.isascii() or not value.isdecimal():
        raise ValueError("Invalid activity record.")
    result = int(value)
    if not 0 < result <= 2**63 - 1:
        raise ValueError("Invalid activity record.")
    return result


def _project_id(value: Any) -> str | None:
    if value is not None and (not isinstance(value, str) or not value):
        raise ValueError("Invalid project.")
    return value


def _write_assignment(conn: sqlite3.Connection, segment_id: int, assignment: dict[str, Any]) -> None:
    conn.execute(
        """
        INSERT INTO activity_project_assignments (
            segment_id, project_id, source, confidence, reason, pass_id, chunk_fingerprint, assigned_at, stale
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(segment_id) DO UPDATE SET
            project_id = excluded.project_id,
            source = excluded.source,
            confidence = excluded.confidence,
            reason = excluded.reason,
            pass_id = excluded.pass_id,
            chunk_fingerprint = excluded.chunk_fingerprint,
            assigned_at = excluded.assigned_at,
            stale = excluded.stale
        """,
        (segment_id, *(assignment[field] for field in _FIELDS)),
    )


def correct_project_assignment(conn: sqlite3.Connection, correction: Any) -> dict[str, Any]:
    if not isinstance(correction, dict) or correction.get("action") not in ("apply", "undo"):
        raise ValueError("Invalid project correction.")

    # A matching AI pass or a second edit must not race the read and write.
    conn.execute("BEGIN IMMEDIATE")
    result = {"saved": 1, "skippedManual": 0}
    if correction["action"] == "apply":
        if "projectId" not in correction:
            raise ValueError("Project is required.")
        segment_id = _segment_id(correction.get("segmentId"))
        project_id = _project_id(correction.get("projectId"))
        if not conn.execute("SELECT 1 FROM activity_segments WHERE id = ?", (segment_id,)).fetchone():
            raise ValueError("Activity record is no longer available.")
        _require_project(conn, project_id)
        previous = _read_assignment(conn, segment_id)
        assigned_at = datetime.now(timezone.utc).isoformat(timespec="microseconds")
        _write_assignment(conn, segment_id, {
            "projectId": project_id, "source": "manual", "confidence": 1, "reason": _MANUAL_REASON,
            "passId": None, "chunkFingerprint": None, "assignedAt": assigned_at, "stale": False,
        })
        return {**result, "undo": {
            "segmentId": str(segment_id), "projectId": project_id, "assignedAt": assigned_at, "previous": previous,
        }}

    undo = correction.get("undo")
    if not isinstance(undo, dict) or not isinstance(undo.get("assignedAt"), str) or not {"projectId", "previous"} <= undo.keys():
        raise ValueError("Invalid project correction to undo.")
    segment_id = _segment_id(undo.get("segmentId"))
    project_id = _project_id(undo.get("projectId"))
    previous = undo["previous"]
    if previous is not None:
        if not isinstance(previous, dict) or previous.get("segmentId") != str(segment_id) or not all(
            field in previous for field in _FIELDS
        ) or previous["source"] not in ("ai", "manual") or not isinstance(previous["assignedAt"], str):
            raise ValueError("Invalid previous project assignment.")
        _project_id(previous["projectId"])

    current = _read_assignment(conn, segment_id)
    if current == previous:
        # A response may have been lost after a successful undo.
        return result
    if (
        current is None or current["source"] != "manual" or current["reason"] != _MANUAL_REASON
        or current["assignedAt"] != undo["assignedAt"] or current["projectId"] != project_id
    ):
        raise ValueError("The project assignment changed after this edit.")

    if previous is None:
        # Newer AI decisions live in their own table and were never changed.
        conn.execute("DELETE FROM activity_project_assignments WHERE segment_id = ?", (segment_id,))
    else:
        _require_project(conn, previous["projectId"])
        _write_assignment(conn, segment_id, previous)
    return result
