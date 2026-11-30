"""Short-lived, local aggregate counters for the Chrome capture timing trial."""

from __future__ import annotations

import argparse
from contextlib import contextmanager
from dataclasses import dataclass
import json
import os
import stat
from pathlib import Path
import sys
import tempfile
import time
from typing import Literal
from uuid import uuid4

from app.platform_locks import lock_exclusive, lock_exclusive_nonblocking, unlock

CHROME_BUNDLE_ID = "com.google.Chrome"
STUDY_TIMEOUT_SECONDS = 4.0
MAX_MINUTES = 24 * 60
Outcome = Literal[
    "siteWithin3s", "siteAfter3s", "timeoutAt4s", "permissionDenied",
    "noSiteWithin3s", "noSiteAfter3s",
]
OUTCOMES: tuple[Outcome, ...] = (
    "siteWithin3s", "siteAfter3s", "timeoutAt4s", "permissionDenied",
    "noSiteWithin3s", "noSiteAfter3s",
)


@dataclass
class ChromeCaptureObservation:
    outcome: Outcome | None = None

    def observe(
        self,
        *,
        has_site: bool,
        denied: bool,
        finished: float,
        baseline_deadline: float,
        study_deadline: float,
    ) -> None:
        if has_site:
            self.outcome = "siteWithin3s" if finished <= baseline_deadline else "siteAfter3s"
        elif denied:
            self.outcome = "permissionDenied"
        elif finished >= study_deadline:
            self.outcome = "timeoutAt4s"
        else:
            self.outcome = "noSiteWithin3s" if finished <= baseline_deadline else "noSiteAfter3s"


class ChromeCaptureStudy:
    """The tracker and administrative CLI share one small, private state file."""

    def __init__(self, database_path: Path) -> None:
        database = database_path.expanduser().resolve()
        state_dir = database.parent / ".state"
        self.path = state_dir / f"{database.name}.chrome-capture-study.json"
        self.lock_path = self.path.with_suffix(".lock")

    def _read(self) -> dict | None:
        try:
            descriptor = os.open(self.path, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW)
            with os.fdopen(descriptor, "rb") as stream:
                if not stat.S_ISREG(os.fstat(stream.fileno()).st_mode):
                    return None
                data = stream.read(4097)
            if len(data) > 4096:
                return None
            state = json.loads(data)
        except (OSError, ValueError, RecursionError):
            return None
        if not isinstance(state, dict) or state.keys() != {"session", "startedAt", "expiresAt", "counts"}:
            return None
        started, expires = state["startedAt"], state["expiresAt"]
        if (
            not isinstance(state["session"], str)
            or len(state["session"]) != 32
            or type(started) not in (int, float)
            or type(expires) not in (int, float)
            or not (0 < started <= expires <= started + MAX_MINUTES * 60)
        ):
            return None
        counts = state["counts"]
        if not isinstance(counts, dict) or counts.keys() != set(OUTCOMES):
            return None
        if any(type(count) is not int or count < 0 for count in counts.values()):
            return None
        return state

    @staticmethod
    def _active(state: dict | None, now: float) -> bool:
        return state is not None and state["startedAt"] <= now < state["expiresAt"]

    def active_session(self) -> str | None:
        state = self._read()
        return state["session"] if self._active(state, time.time()) else None

    @contextmanager
    def _locked(self, *, blocking: bool):
        descriptor = os.open(self.lock_path, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
        with os.fdopen(descriptor, "a+b") as handle:
            if blocking:
                lock_exclusive(handle)
            elif not lock_exclusive_nonblocking(handle):
                yield False
                return
            try:
                yield True
            finally:
                unlock(handle)

    def _write(self, state: dict) -> None:
        temporary = None
        try:
            with tempfile.NamedTemporaryFile(mode="w", dir=self.path.parent, delete=False) as stream:
                temporary = Path(stream.name)
                json.dump(state, stream)
            os.replace(temporary, self.path)
        finally:
            if temporary is not None:
                temporary.unlink(missing_ok=True)

    def start(self, minutes: int) -> None:
        if type(minutes) is not int or not 1 <= minutes <= MAX_MINUTES:
            raise ValueError(f"Study duration must be between 1 and {MAX_MINUTES} minutes.")
        self.path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        with self._locked(blocking=True):
            now = time.time()
            if self._active(self._read(), now):
                raise ValueError("A Chrome capture study is already active.")
            self._write({
                "session": uuid4().hex, "startedAt": now, "expiresAt": now + minutes * 60,
                "counts": dict.fromkeys(OUTCOMES, 0),
            })

    def stop(self) -> None:
        if not self.path.is_file():
            return
        with self._locked(blocking=True):
            state = self._read()
            now = time.time()
            if self._active(state, now):
                state["expiresAt"] = now
                self._write(state)

    def record(self, session: str, outcome: Outcome) -> None:
        try:
            with self._locked(blocking=False) as acquired:
                if not acquired:
                    return
                state = self._read()
                if self._active(state, time.time()) and state["session"] == session:
                    state["counts"][outcome] += 1
                    self._write(state)
        except OSError:
            # A local diagnostic write must never interrupt activity tracking.
            return

    def summary(self) -> dict:
        state = self._read()
        counts = state["counts"] if state is not None else dict.fromkeys(OUTCOMES, 0)
        return {"active": self._active(state, time.time()), "total": sum(counts.values()), "counts": counts}


def run_cli(arguments: list[str]) -> int:
    parser = argparse.ArgumentParser(prog="drifty-tracker chrome-capture-study")
    parser.add_argument("action", choices=("start", "status", "stop"))
    parser.add_argument("--db", type=Path, required=True)
    parser.add_argument("--minutes", type=int, default=None, help="Study duration (default 120, maximum 1440)")
    args = parser.parse_args(arguments)
    if sys.platform != "darwin":
        parser.error("The Chrome capture study is available on macOS.")
    if args.minutes is not None and args.action != "start":
        parser.error("--minutes is only used with start.")
    database = args.db.expanduser().resolve()
    if not database.is_file():
        parser.error("--db must identify an existing tracker database.")
    study = ChromeCaptureStudy(database)
    try:
        if args.action == "start":
            study.start(120 if args.minutes is None else args.minutes)
        elif args.action == "stop":
            study.stop()
    except (ValueError, OSError):
        parser.exit(2, "Unable to change the local study. Check its status and the requested duration.\n")
    print(json.dumps(study.summary()))
    return 0
