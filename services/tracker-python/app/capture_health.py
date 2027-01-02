"""Small local capture receipt independent of SQLite writes. Never stores activity."""
from __future__ import annotations

import json
import math
import os
import sqlite3
import tempfile
import time
import uuid
from pathlib import Path

STATES = {"starting", "recording", "idle", "suppressed", "gap", "failed"}
REASONS = {"storageFull", "storageBusy", "storageIo", "capture"}
MAX_AGE_SECONDS = 90
READ_ATTEMPTS = 6
READ_RETRY_SECONDS = 0.02
# Why a foreground read produced nothing, as fixed codes for error reports.
# Unlisted text becomes "other", so no captured text can pass through.
GAP_CAUSES = {
    "GetForegroundWindow returned no window.": "no_window",
    "The app behind a not-responding window could not be found.": "hung_window_unresolved",
    "The foreground window has no owning process.": "window_without_process",
    "Foreground process identity unavailable.": "identity_unreadable",
    "ApplicationFrameHost child window did not resolve to a hosted app.": "hosted_app_unresolved",
    "Foreground capture exceeded time budget.": "over_time_budget",
    "Capture refused: Windows session is unknown or has no interactive desktop.": "no_interactive_session",
    "System Events returned no frontmost app name.": "no_frontmost_name",
    **{f"Foreground window changed during {read} capture ({kind}).": f"changed_during_{read}_{kind}"
       for read in ("identity", "browser") for kind in ("missing", "handle", "process", "title", "unknown")},
}
STALL_NOTE_SECONDS = 45


def health_path(database: Path) -> Path:
    return database.parent / ".state" / "tracker.capture-health.json"


def _mac_read_problem(error: str) -> str:
    """Sort one failed Mac read into a fixed word. The text itself goes no further."""
    if "could not start" in error:
        return "no_process"
    if "timed out" in error:
        return "timed_out"
    if "(-1743)" in error:
        return "not_permitted"
    if error in ("System Events returned no frontmost app name.", "lsappinfo front returned NULL."):
        return "no_app"
    return "failed"


def gap_cause(capture_error: str | None, fallback_error: str | None = None) -> str:
    """One fixed code. Only a Mac has a second read, so its code names how both failed."""
    if isinstance(capture_error, str) and isinstance(fallback_error, str):
        return f"mac_{_mac_read_problem(capture_error)}_then_{_mac_read_problem(fallback_error)}"
    return GAP_CAUSES.get(capture_error, "other") if isinstance(capture_error, str) else "other"


def stall_path(database: Path) -> Path:
    return database.parent / ".state" / "tracker.capture-stall.json"


def failure_reason(error: Exception) -> str:
    if isinstance(error, sqlite3.Error):
        code = getattr(error, "sqlite_errorcode", 0) & 0xFF
        message = str(error).lower()
        if code == 13 or message == "database or disk is full":
            return "storageFull"
        if code in (5, 6) or "database is locked" in message or "database table is locked" in message:
            return "storageBusy"
        return "storageIo"
    return "capture"


class CaptureHealthPublisher:
    def __init__(self, database: Path):
        self.path = health_path(database)
        self.stall_path = stall_path(database)
        self.gap_cause = None
        # The step the sampling thread is in. Only note_stall() writes it.
        self.step = "startup"
        self._published_at = time.monotonic()
        self._noted = None
        self.run_id = str(uuid.uuid4())
        self.sequence = 0
        self.commits = 0
        self.last_commit_at = None
        self.state = "starting"
        self.reason = None
        self.committed_this_tick = False

    def begin_tick(self) -> None:
        self.committed_this_tick = False
        self.state = "starting"
        self.reason = None
        self.gap_cause = None

    def recorded(self, observed_at: str) -> None:
        # Called only after record_snapshot's transaction has committed, before
        # optional enrichment/status writes that can fail independently.
        self.commits += 1
        self.last_commit_at = observed_at
        self.committed_this_tick = True
        self.state = "recording"
        self.reason = None
        self.publish()

    def outcome(self, state: str, gap_cause: str | None = None) -> None:
        if state not in STATES:
            raise ValueError("unsupported capture outcome")
        self.state = state
        self.reason = None
        self.gap_cause = gap_cause

    def failed(self, error: Exception) -> None:
        if not self.committed_this_tick:
            self.state = "failed"
            self.reason = failure_reason(error)
        # A post-commit enrichment failure does not undo that successful capture.

    def publish(self) -> None:
        self.sequence += 1
        self._published_at = time.monotonic()
        value = {"version": 1, "pid": os.getpid(), "runId": self.run_id,
                 "sequence": self.sequence, "commits": self.commits,
                 "lastCommitAt": self.last_commit_at, "state": self.state,
                 "reason": self.reason, "gapCause": self.gap_cause, "updatedAt": time.time()}
        self._write(self.path, value)

    def note_stall(self) -> None:
        """Name the step a late sampling thread is stuck in, from another thread.

        Healthy sampling never writes this. It is separate from the receipt so
        that it cannot look like progress; run and sequence tie the two together.
        """
        sequence, step = self.sequence, self.step
        if time.monotonic() - self._published_at < STALL_NOTE_SECONDS or self._noted == (sequence, step):
            return
        self._noted = (sequence, step)
        self._write(self.stall_path, {"version": 1, "runId": self.run_id, "sequence": sequence, "step": step})

    def _write(self, path: Path, value: dict) -> None:
        temporary = None
        try:
            # The daemon PID publisher already owns/creates .state. Never
            # create a missing database directory to report health.
            with tempfile.NamedTemporaryFile(mode="w", dir=path.parent,
                                             prefix=".capture-health-", delete=False) as stream:
                temporary = Path(stream.name)
                json.dump(value, stream, separators=(",", ":"))
            os.replace(temporary, path)
        except OSError:
            # A full/unwritable volume can prevent the receipt too. Consumers
            # expire the old receipt; telemetry must never suppress capture.
            pass
        finally:
            if temporary is not None:
                try:
                    temporary.unlink(missing_ok=True)
                except OSError:
                    pass


def _read_state(path: Path) -> tuple[str, bytes]:
    """Read the PID record and the receipt while the daemon may replace them.

    Windows denies an open that meets os.replace(), and the PID record is
    briefly empty while it is written. Either passes within milliseconds.
    """
    for attempt in range(READ_ATTEMPTS):
        last = attempt == READ_ATTEMPTS - 1
        try:
            recorded_pid = (path.parent / "tracker.pid").read_text()
            with path.open("rb") as stream:
                raw = stream.read(4097)
            if recorded_pid or last:
                return recorded_pid, raw
        except PermissionError:
            if last:
                raise
        time.sleep(READ_RETRY_SECONDS)
    raise AssertionError("unreachable")


def public_health(database: Path, running: bool) -> dict:
    """Capture fields for a status reply. Spread them after ``lastEventAt``.

    The receipt is published right after a capture commits and before the
    database's own ``last_event_at``, so "recording" brings its commit time.
    Otherwise a reply could pair it with the time of the last capture before
    the app was closed, which reads as a recording that stopped long ago.
    """
    if not running:
        return {}
    path = health_path(database)
    try:
        try:
            recorded_pid, raw = _read_state(path)
        except FileNotFoundError:
            # A daemon that has not published yet is still starting. The app
            # excuses "starting" only briefly, so one that never publishes is
            # still reported.
            return {"captureHealth": "starting", "captureFailureReason": None}
        if len(raw) > 4096:
            raise ValueError("oversized receipt")
        value = json.loads(raw)
        pid = int(recorded_pid)
        if (value["version"] == 1 and pid > 0 and type(value["pid"]) is int
                and value["pid"] > 0 and value["pid"] != pid):
            # The previous daemon's receipt: this one has not published yet.
            return {"captureHealth": "starting", "captureFailureReason": None}
        age = time.time() - float(value["updatedAt"])
        if (value["version"] != 1 or value["pid"] != pid or pid <= 0
                or value["state"] not in STATES or not math.isfinite(age)
                or not 0 <= age < MAX_AGE_SECONDS):
            raise ValueError("unverified receipt")
        health = {"captureHealth": value["state"],
                  "captureFailureReason": value.get("reason") if value.get("reason") in REASONS else None}
        if value["state"] == "recording" and isinstance(value.get("lastCommitAt"), str):
            health["lastEventAt"] = value["lastCommitAt"]
        return health
    except (OSError, ValueError, TypeError, KeyError):
        return {"captureHealth": "unknown", "captureFailureReason": None}
