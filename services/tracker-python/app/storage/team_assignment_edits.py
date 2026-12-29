"""A person's own choice of team project for local activity, all or nothing and reversible."""
from __future__ import annotations

import sqlite3
from datetime import datetime, timezone
from typing import Any

_COLUMNS = ("team_project_id", "source", "confidence", "pass_id", "chunk_fingerprint", "assigned_at", "stale")
_FIELDS = ("teamProjectId", "source", "confidence", "passId", "chunkFingerprint", "assignedAt", "stale")
_MAX_SEGMENTS = 5000


def _segment_id(value: Any) -> int:
    if not isinstance(value, str) or not value.isascii() or not value.isdecimal() or not 0 < int(value) <= 2**63 - 1:
        raise ValueError("Invalid activity record.")
    return int(value)


def _read(conn: sqlite3.Connection, segment_id: int) -> dict[str, Any] | None:
    row = conn.execute("SELECT * FROM team_project_assignments WHERE segment_id = ?", (segment_id,)).fetchone()
    if row is None:
        return None
    values = {field: row[column] for field, column in zip(_FIELDS, _COLUMNS)}
    return {"segmentId": str(segment_id), **values, "stale": bool(row["stale"])}


def _write(conn: sqlite3.Connection, segment_id: int, assignment: dict[str, Any]) -> None:
    project_id = assignment["teamProjectId"]
    if project_id is not None and not conn.execute("SELECT 1 FROM team_projects WHERE id = ?", (project_id,)).fetchone():
        raise ValueError("Project is no longer available.")
    conn.execute(
        f"INSERT OR REPLACE INTO team_project_assignments (segment_id, {', '.join(_COLUMNS)}) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        (segment_id, *(assignment[field] for field in _FIELDS)),
    )


def edit_team_assignments(conn: sqlite3.Connection, edit: Any) -> dict[str, Any]:
    if not isinstance(edit, dict) or edit.get("action") not in ("apply", "undo"):
        raise ValueError("Invalid project change.")
    # An AI pass or a second edit must not land between the read and the write.
    conn.execute("BEGIN IMMEDIATE")
    if edit["action"] == "apply":
        ids = edit.get("segmentIds")
        project_id = edit.get("teamProjectId")
        if not isinstance(ids, list) or not 0 < len(ids) <= _MAX_SEGMENTS or "teamProjectId" not in edit:
            raise ValueError("Invalid project change.")
        if project_id is not None and (not isinstance(project_id, str) or not project_id):
            raise ValueError("Invalid project.")
        assigned_at = datetime.now(timezone.utc).isoformat(timespec="microseconds")
        previous = []
        for segment_id in dict.fromkeys(_segment_id(value) for value in ids):
            if not conn.execute("SELECT 1 FROM activity_segments WHERE id = ?", (segment_id,)).fetchone():
                raise ValueError("Activity record is no longer available.")
            previous.append({"segmentId": str(segment_id), "assignment": _read(conn, segment_id)})
            _write(conn, segment_id, {
                "teamProjectId": project_id, "source": "manual", "confidence": 1, "passId": None,
                "chunkFingerprint": None, "assignedAt": assigned_at, "stale": False,
            })
        return {"saved": len(previous), "skippedManual": 0, "undo": {"assignedAt": assigned_at, "previous": previous}}

    undo = edit.get("undo")
    if not isinstance(undo, dict) or not isinstance(undo.get("assignedAt"), str) or not isinstance(undo.get("previous"), list):
        raise ValueError("Invalid project change to undo.")
    for item in undo["previous"]:
        if not isinstance(item, dict) or "assignment" not in item:
            raise ValueError("Invalid project change to undo.")
        segment_id, before = _segment_id(item.get("segmentId")), item["assignment"]
        if before is not None and (not isinstance(before, dict) or not all(field in before for field in _FIELDS) or before["source"] not in ("ai", "manual")):
            raise ValueError("Invalid project change to undo.")
        current = _read(conn, segment_id)
        if current is None or current["source"] != "manual" or current["assignedAt"] != undo["assignedAt"]:
            raise ValueError("The project changed after this edit.")
        if before is None:
            conn.execute("DELETE FROM team_project_assignments WHERE segment_id = ?", (segment_id,))
        else:
            _write(conn, segment_id, before)
    return {"saved": len(undo["previous"]), "skippedManual": 0}
