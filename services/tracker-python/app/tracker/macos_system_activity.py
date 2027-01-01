from __future__ import annotations

import atexit
import json
import os
import selectors
import subprocess
import threading
import time
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import Literal, TypedDict

from app.tracker.chatgpt_session import compiled_helper_path

SystemTransientActivity = Literal["mission_control", "app_switcher"]
JsonValue = object


class OnScreenWindowRow(TypedDict):
    owner_name: str | None
    layer: int | None
    name: str | None


def json_text(value: JsonValue) -> str | None:
    return value if isinstance(value, str) else None


def json_int(value: JsonValue) -> int | None:
    return value if isinstance(value, int) and not isinstance(value, bool) else None


# A helper that just failed is not replaced at once: on macOS 27 each new one
# costs WindowServer a port that it does not give back.
HELPER_RETRY_SECONDS = 60.0
MAX_REPLY_BYTES = 4 * 1024 * 1024


class OnscreenWindowReader:
    """One window-list helper, reused for the life of this process.

    Every failure closes the helper, so a late reply can never answer a later
    request. The helper exits by itself when this process, and with it the only
    write end of its stdin, goes away.
    """

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._child: subprocess.Popen[bytes] | None = None
        self._helper: Path | None = None
        self._retry_at = 0.0
        self._closed = False

    def read(self, helper: Path, *, timeout: float, cancelled: Callable[[], bool] = lambda: False) -> str:
        until = time.monotonic() + timeout
        if not self._lock.acquire(timeout=max(0.0, timeout)):
            raise RuntimeError("window list helper is busy")
        try:
            if self._closed or cancelled():
                raise RuntimeError("window list read was cancelled")
            if self._child is not None and (self._helper != helper or self._child.poll() is not None):
                self._stop()
            if self._child is None:
                if time.monotonic() < self._retry_at:
                    raise RuntimeError("window list helper is waiting to restart")
                self._retry_at = time.monotonic() + HELPER_RETRY_SECONDS
                self._child = subprocess.Popen(
                    [str(helper), "--onscreen-windows-stdio"],
                    stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, bufsize=0,
                )
                self._helper = helper
            try:
                return self._exchange(self._child, until, cancelled)
            except BaseException:
                self._stop()
                raise
        except OSError as error:
            raise RuntimeError(f"window list helper failed (OS error {error.errno})") from error
        finally:
            self._lock.release()

    def _exchange(self, child: subprocess.Popen[bytes], until: float, cancelled: Callable[[], bool]) -> str:
        assert child.stdin is not None and child.stdout is not None
        child.stdin.write(b"\n")
        reply = bytearray()
        with selectors.DefaultSelector() as selector:
            selector.register(child.stdout, selectors.EVENT_READ)
            while not reply.endswith(b"\n"):
                remaining = until - time.monotonic()
                if remaining <= 0 or self._closed or cancelled():
                    raise RuntimeError("window list read timed out or was cancelled")
                if not selector.select(min(remaining, 0.05)):
                    continue
                part = os.read(child.stdout.fileno(), 65536)
                if not part:
                    raise RuntimeError("window list helper exited")
                reply.extend(part)
                if len(reply) > MAX_REPLY_BYTES:
                    raise RuntimeError("window list reply exceeded its bound")
        return reply.decode("utf-8", errors="replace")

    def _stop(self) -> None:
        child, self._child = self._child, None
        if child is None:
            return
        child.kill()
        child.wait()
        for stream in (child.stdin, child.stdout):
            if stream is not None:
                stream.close()

    def close(self) -> None:
        # Set first: a read in progress notices it and releases the lock.
        self._closed = True
        with self._lock:
            self._stop()


onscreen_window_reader = OnscreenWindowReader()
atexit.register(onscreen_window_reader.close)


def onscreen_window_rows(
    *,
    timeout: float,
    cancelled: Callable[[], bool] = lambda: False,
    helper_path: Path | None = None,
    reader: OnscreenWindowReader | None = None,
) -> list[OnScreenWindowRow]:
    helper = helper_path or compiled_helper_path()
    # Packaged builds always include this verifier-checked sibling helper.
    # Returning no transient marker is the safe fallback for source runs or a
    # damaged package: core frontmost-app tracking remains available and we do
    # not invoke Apple's developer-tool shims on a user's Mac.
    if helper is None:
        return []
    try:
        raw_rows = json.loads((reader or onscreen_window_reader).read(helper, timeout=timeout, cancelled=cancelled))
    except (RuntimeError, json.JSONDecodeError):
        return []

    if not isinstance(raw_rows, list):
        return []

    rows: list[OnScreenWindowRow] = []
    for raw_row in raw_rows:
        if not isinstance(raw_row, dict):
            continue
        rows.append(
            {
                "owner_name": json_text(raw_row.get("owner_name")),
                "layer": json_int(raw_row.get("layer")),
                "name": json_text(raw_row.get("name")),
            }
        )
    return rows


def row_name(row: OnScreenWindowRow) -> str:
    return (row["name"] or "").strip()


def has_readable_window_names(rows: Sequence[OnScreenWindowRow]) -> bool:
    """Report whether this process can actually read window names.

    ``kCGWindowName`` is only populated when Screen Recording permission is
    granted. Without it every row arrives with a ``None`` name, which is
    indistinguishable from a genuinely untitled window once ``row_name``
    collapses both to ``""``. Any marker that treats "no name" as evidence must
    first confirm names are observable at all.
    """
    return any(row["name"] is not None for row in rows)


def is_dock_window(row: OnScreenWindowRow) -> bool:
    return row["owner_name"] == "Dock"


def is_mission_control_marker(row: OnScreenWindowRow) -> bool:
    return is_dock_window(row) and (row["layer"] == 18 or (row["layer"] == 17 and row_name(row) == "appicon"))


def is_app_switcher_marker(row: OnScreenWindowRow) -> bool:
    # Layer 20 is the Dock's own window level, so a permanently visible Dock
    # also sits here. The empty name is what separates the switcher overlay
    # from the Dock itself -- but an unreadable name is not an empty one, so
    # require a real "" rather than a missing value.
    return is_dock_window(row) and row["layer"] == 20 and row["name"] is not None and row_name(row) == ""


def system_transient_activity_from_rows(rows: Sequence[OnScreenWindowRow]) -> SystemTransientActivity | None:
    if any(is_mission_control_marker(row) for row in rows):
        return "mission_control"
    # Without readable names the switcher is undetectable. Suppressing drift
    # alarms forever is far worse than missing a brief switcher overlay, so
    # report "nothing transient" instead of guessing.
    if has_readable_window_names(rows) and any(is_app_switcher_marker(row) for row in rows):
        return "app_switcher"
    return None
