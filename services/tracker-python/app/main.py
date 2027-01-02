from __future__ import annotations

import argparse
import errno
import hashlib
import json
import math
import os
import re
import secrets
import shlex
import shutil
import signal
import sqlite3
import stat
import subprocess
import sys
import threading
import time
import traceback
from contextlib import closing, contextmanager, nullcontext
from contextvars import copy_context
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import TYPE_CHECKING, Callable, Literal

APP_DIR = Path(__file__).resolve().parent
PACKAGE_ROOT = APP_DIR.parent
if str(PACKAGE_ROOT) not in sys.path:
    sys.path.insert(0, str(PACKAGE_ROOT))

from app.frozen_archive import pin_frozen_archive

pin_frozen_archive()

# Isolated optional activity reader, before DB/daemon/telemetry initialization.
# The owning native parent supplies this app's DB path and reaps on deadline.
if __name__ == "__main__" and len(sys.argv) > 1 and sys.argv[1] == "screen-context-activity-reader-v2":
    from app.storage.screen_activity_reader import main as screen_activity_reader_main
    raise SystemExit(screen_activity_reader_main(sys.argv[2:]))

# Separate native opt-in schema preparation; never a WebView serve command.
if __name__ == "__main__" and len(sys.argv) > 1 and sys.argv[1] == "screen-context-activity-prepare-v1":
    from app.storage.screen_activity_prepare import main as screen_activity_prepare_main
    raise SystemExit(screen_activity_prepare_main(sys.argv[2:]))

# Disposable metadata reader: dispatch before DB/daemon/telemetry initialization.
if __name__ == "__main__" and len(sys.argv) > 1 and sys.argv[1] == "browser-public-description":
    from app.tracker.browser_public_description import main as description_reader_main
    raise SystemExit(description_reader_main(sys.argv[2:]))

from app.capture_health import CaptureHealthPublisher, gap_cause, public_health
from app.capture_watchdog import CaptureWatchdog
from app.tracker.capture_contract import WINDOWS_INPUT_DESKTOP_ELSEWHERE, WINDOWS_SESSION_LOCKED
from app.fs_safety import ensure_directory
from app.daemon_maintenance import DaemonMaintenance
from app import tracking_pause_gate
from app.storage.timeline_response import EncodedTimeline, TimelineTooLarge
from app.storage import sync_push_recovery
from app.storage.db import (
    TRACKER_REQUEST_FILE_UNAVAILABLE,
    BrowserHistoryBackfillConfig,
    TrackerDatabase,
    TrackerRequestFileUnavailable,
)
from app.storage.activity_block_labels import ActivityBlockLabelError
from app.storage.screen_activity_deletions import collect_deletion_effects
from app.storage.database_maintenance import initialize_closed_wal_sidecars
from app.tracker.app_exclusion import match_exclusion, redact_snapshot
from app.tracker.capture_policy import (
    CapturePolicy,
    capture_decision,
    load_capture_policy,
    save_capture_policy,
)
from app.platform_locks import (
    lock_exclusive,
    lock_exclusive_nonblocking,
    unlock,
)
from app.tracker.adaptive_context.developer_diagnostics import (
    ADAPTIVE_CONTEXT_SOURCE_FAMILIES_ENV,
    ENABLE_ADAPTIVE_CONTEXT_CAPTURE_ENV,
    ENHANCED_CONTEXT_CAPTURE_LOCAL_META_KEY,
    ENHANCED_CONTEXT_ENABLED_META_KEY,
    ENHANCED_CONTEXT_SOURCE_FAMILIES_META_KEY,
    FORCE_BROWSER_HISTORY_URL_FALLBACK_ENV,
    FORCE_BROWSER_HISTORY_URL_FALLBACK_META_KEY,
    FORCE_CHROMIUM_AX_CAPTURE_ENV,
    FORCE_CHROMIUM_AX_CAPTURE_META_KEY,
    FORCE_FRONTMOST_FALLBACK_CAPTURE_ENV,
    FORCE_FRONTMOST_FALLBACK_CAPTURE_META_KEY,
    JsonObject,
    JsonValue,
    apply_developer_diagnostics_defaults as _apply_developer_diagnostics_defaults,
    apply_developer_diagnostics_env as _apply_developer_diagnostics_env,
    save_developer_diagnostics,
)
from app.sentry_setup import capture_tracker_exception, init_tracker_sentry, silence_urllib3_libressl_warning
from app.tracker.windows_idle import is_sleep_gap
from app.tracker.capture_timeline import CaptureMutation, CaptureTimeline
from app.tracker.engagement_policy import (
    FOREGROUND_AUDIO_EVIDENCE,
    EngagementDecision,
    decide_engagement,
)
from app.tracker.macos_console import current_console_sample
from app.tracker.dev_signals.aggregation import peak_concurrency, summarize_agent_time
from app.tracker.dev_signals.discovery import discover_repositories as discover_dev_repositories
from app.tracker.dev_signals.ingest import (
    DEFAULT_BACKFILL_DAYS as DEV_SIGNALS_BACKFILL_DAYS,
    register_repo as register_dev_repo,
    run_ingest as run_dev_signals_ingest,
)
from app.tracker.dev_signals.ssh_sources import (
    collect_ssh_agent_source as collect_ssh_agent_source_metadata,
    list_ssh_agent_sources as list_ssh_agent_source_aliases,
    test_ssh_agent_source as test_ssh_agent_source_connection,
)

if TYPE_CHECKING:
    from app.process_liveness import ProcessOwner
    from app.tracker.macos_workspace import Snapshot
    from app.tracker.power_state import PowerStateSample

DB_PATH = APP_DIR / "drifty_tracker.sqlite3"
SAMPLE_SECONDS = int(os.environ.get("DRIFTY_SAMPLE_SECONDS", "5"))
IDLE_THRESHOLD_SECONDS = int(os.environ.get("DRIFTY_IDLE_THRESHOLD_SECONDS", "180"))
PASSIVE_ACTIVITY_LEASE_SECONDS = 30 * 60
PASSIVE_AUDIO_GAP_GRACE_SECONDS = 15
PASSIVE_AUDIO_LAST_SUPPORTED_AT_META_KEY = "passive_audio_last_supported_at"
DATABASE_BACKUP_CHECK_SECONDS = 60 * 60

#: How often the capture daemon pulls in new agent session turns.
#:
#: Ingestion otherwise runs only when the Your Agents tab asks for it, so the
#: freshness of the view depends on having opened it. The daemon keeps the
#: recent window current on its own.
DEV_SIGNALS_INGEST_INTERVAL_SECONDS = 30 * 60

#: Files one daemon pass may read. This pass shares the capture loop, and a
#: session file costs roughly a quarter second to parse on a real corpus, so
#: the budget stays small enough to keep the worst pass around ten seconds.
#: At 48 passes a day it still covers far more files than a working machine
#: writes; the on-demand pass keeps the larger budget for bulk catch-up, and
#: git commit collection stays out of the daemon entirely.
DEV_SIGNALS_DAEMON_MAX_FILES = 40
TRACKER_RUNTIME_FINGERPRINT_META_KEY = "tracker_runtime_fingerprint"
_START_TOKEN_ENV = "DRIFTY_TRACKER_START_TOKEN"
TRACKER_EXIT_TIMEOUT_SECONDS = 3.0
WINDOWS_STOP_PROCESS_BUDGET_CAP_SECONDS = 24.0
TRACKER_EXIT_POLL_SECONDS = 0.05
# A frozen Windows daemon spends most of its first second in the bootloader
# (plus a Defender look at the fresh files) before it can write its pid
# record, so a fixed post-spawn sleep misreports a healthy start as
# "Tracker daemon did not start" whenever the host is busy. Poll instead.
# Bounded to stay inside the app's 3s recovery budget together with the
# parent's own cold start (~1s measured for the frozen sidecar).
TRACKER_START_TIMEOUT_SECONDS = 1.5
TRACKER_START_POLL_SECONDS = 0.1
# A busy Windows PC can take seconds to run a visible daemon up to its PID record.
WINDOWS_PID_RECORD_TIMEOUT_SECONDS = 10.0
# Requests may wait this long, measured from the launcher's birth, for a Mac
# daemon that is still unpacking. One shared window keeps a daemon that never
# becomes ready from delaying every request, and stays inside the native
# bridge's 30s round trip.
MACOS_PENDING_START_WAIT_SECONDS = 20.0
RuntimeMode = Literal["source", "frozen"]
TrackerProcessOwnership = Literal["tracker", "unrelated", "unknown"]
SENTRY_SMOKE_MODE = "sentry-smoke-test"
SENTRY_SDK_CHECK_MODE = "sentry-sdk-check"
# Discard-port DSN for the release build check. The check captures nothing, so no
# event is ever sent, and the real DSN from the build environment is never used.
SENTRY_SDK_CHECK_DSN = "https://public@127.0.0.1:9/0"
SENTRY_SMOKE_ID_PATTERN = re.compile(r"\Adrifty-sentry-smoke-[A-Za-z0-9_-]{6,48}\Z")


def response(ok: bool, data=None, error: str | None = None):
    return {"ok": ok, "data": data, "error": error}


def sentry_sdk_check() -> dict:
    """Report whether this build can start the Sentry SDK the way the tracker does.

    Release builds run this against the frozen sidecar: a build Python without
    sentry_sdk still produces a working tracker whose errors never reach Sentry.
    Initialization goes through init_tracker_sentry with a discard-port DSN, so
    a bundle that imports the SDK but cannot initialize it also fails.
    """
    try:
        silence_urllib3_libressl_warning()
        from sentry_sdk.consts import VERSION
    except ImportError as error:
        return response(False, {"sentrySdkVersion": None, "initialized": False}, f"Sentry SDK is not bundled: {error}")
    os.environ["DRIFTY_TRACKER_SENTRY_DSN"] = SENTRY_SDK_CHECK_DSN
    if not init_tracker_sentry(SENTRY_SDK_CHECK_MODE):
        return response(
            False,
            {"sentrySdkVersion": VERSION, "initialized": False},
            "Sentry SDK is bundled but the tracker could not initialize it.",
        )
    return response(True, {"sentrySdkVersion": VERSION, "initialized": True})


def sentry_smoke_test(smoke_id: str | None, sentry_initialized: bool) -> dict:
    resolved_smoke_id = smoke_id or f"drifty-sentry-smoke-{secrets.token_hex(8)}"
    if not SENTRY_SMOKE_ID_PATTERN.fullmatch(resolved_smoke_id):
        return response(
            False,
            {"smokeId": None, "captureRequested": False, "deliveryConfirmed": False},
            "Smoke ID must match drifty-sentry-smoke-[A-Za-z0-9_-]{6,48}.",
        )
    if not sentry_initialized:
        return response(
            False,
            {"smokeId": resolved_smoke_id, "captureRequested": False, "deliveryConfirmed": False},
            "Tracker Sentry is not initialized; configure a DSN and install the Sentry SDK.",
        )

    capture_requested = capture_tracker_exception(
        RuntimeError(resolved_smoke_id),
        {"phase": SENTRY_SMOKE_MODE, "smokeId": resolved_smoke_id},
        limit_repeats=False,
    )
    return response(
        capture_requested,
        {
            "smokeId": resolved_smoke_id,
            "captureRequested": capture_requested,
            "deliveryConfirmed": False,
        },
        None if capture_requested else "Tracker Sentry capture or flush request failed.",
    )


def state_dir() -> Path:
    return DB_PATH.parent / ".state"


def pid_path() -> Path:
    return state_dir() / "tracker.pid"


def ready_path() -> Path:
    return state_dir() / "tracker.ready.json"


def pending_path() -> Path:
    return state_dir() / "tracker.start.json"


def _frozen_macos() -> bool:
    return sys.platform == "darwin" and bool(getattr(sys, "frozen", False))


def _macos_process_identity(pid: int) -> tuple[int, int]:
    from app.macos_process_liveness import macos_process_identity
    return macos_process_identity(pid)


def _awake_seconds() -> float:
    """Seconds since boot, not counting time the Mac spent asleep."""
    return time.clock_gettime(time.CLOCK_UPTIME_RAW)


def _write_pending_mac_start(pid: int, fingerprint: str, start_token: str) -> None:
    birth, _ = _macos_process_identity(pid)
    record = {"pid": pid, "birth": birth, "fingerprint": fingerprint, "startToken": start_token,
              "launchedAwakeSeconds": _awake_seconds()}
    with tracker_pid_lock():
        descriptor = os.open(pending_path(), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(descriptor, "w", encoding="utf-8") as target:
            os.fchmod(target.fileno(), 0o600)
            json.dump(record, target)


def _read_pending_mac_start() -> dict | None:
    """Return the recorded launcher while that exact process still lives."""
    try:
        with tracker_pid_lock(), pending_path().open(encoding="utf-8") as source:
            raw = source.read(4097)
        if len(raw) > 4096:
            return None
        record = json.loads(raw)
        if not isinstance(record, dict):
            return None
        pid, birth = record.get("pid"), record.get("birth")
        token = record.get("startToken")
        if (type(pid) is not int or pid <= 0 or type(birth) is not int or birth <= 0
                or not isinstance(token, str) or not re.fullmatch(r"[0-9a-f]{32}", token)):
            return None
        return record if _macos_process_identity(pid)[0] == birth else None
    except (OSError, RuntimeError, ValueError):
        return None


def _pending_mac_start(processes: dict[int, str], fingerprint: str) -> bool:
    record = _read_pending_mac_start()
    # A launch that already published readiness is no longer preparing. If its
    # PID or readiness is gone, Start must retire what is left, not wait for it.
    return (record is not None and record.get("published") is not True
            and record.get("fingerprint") == fingerprint
            and record["pid"] in _matching_tracker_daemon_pids(processes)
            and _running_daemon_matches_current_script(record["pid"]))


# Start and Stop own the daemon's lifecycle, and the rest never open the DB.
_NO_PENDING_START_WAIT = frozenset({
    "start_tracking", "stop_tracking", "verify_current_runtime_running",
    "list_ssh_agent_sources", "test_ssh_agent_source",
})


def _wait_for_pending_mac_start(command: object) -> None:
    """Let a cold request outlast a daemon launch that is already under way.

    A onefile daemon is visible to process discovery for seconds before its
    worker publishes readiness, and the DB guard refuses every request in that
    gap. This only waits. The guard still decides from a fresh observation, so
    an unready or unverified daemon is refused and reported as before.
    """
    if (not _frozen_macos() or command in _NO_PENDING_START_WAIT
            or (_DATABASE_CACHE is not None and _DATABASE_CACHE.db_path == DB_PATH)
            or not pending_path().exists()):
        return
    record = _read_pending_mac_start()
    if record is None:
        return
    pid, birth, token = record["pid"], record["birth"], record["startToken"]
    # A launch makes no progress while the Mac sleeps. Counting that time would
    # end the wait on wake, before the daemon had its seconds to prepare.
    launched = record.get("launchedAwakeSeconds")
    age = (_awake_seconds() - launched if type(launched) in (int, float)
           else time.time() - birth / 1_000_000)
    deadline = time.monotonic() + MACOS_PENDING_START_WAIT_SECONDS - max(0.0, age)
    while time.monotonic() < deadline:
        worker = _read_tracker_pid()
        if worker is not None and _ready_mac_worker(worker, start_token=token) is not None:
            return
        # A saved pause must reach Stop, which queues behind this request.
        if tracking_pause_gate.pause_requested(DB_PATH):
            return
        try:
            if _macos_process_identity(pid)[0] != birth:
                return
        except (OSError, RuntimeError):
            return
        time.sleep(TRACKER_START_POLL_SECONDS)


def _read_tracker_ready_unlocked() -> dict | None:
    try:
        with ready_path().open(encoding="utf-8") as source:
            raw = source.read(4097)
        if len(raw) > 4096:
            return None
        value = json.loads(raw)
        if not isinstance(value, dict):
            return None
        if any(type(value.get(key)) is not int or value[key] <= 0
               for key in ("pid", "birth", "parentPid", "parentBirth")):
            return None
        if not isinstance(value.get("fingerprint"), str) or not re.fullmatch(r"[0-9a-f]{64}", value["fingerprint"]):
            return None
        return value
    except (OSError, ValueError):
        return None


def _read_tracker_ready() -> dict | None:
    with tracker_pid_lock():
        return _read_tracker_ready_unlocked()


def _macos_onedir_runtime() -> bool:
    runtime_home = getattr(sys, "_MEIPASS", None)
    if not isinstance(runtime_home, str):
        return False
    contents = Path(sys.executable).resolve().parent.parent
    return (
        contents.name == "Contents"
        and any((contents / "Frameworks" / name).is_file() for name in ("Python3", "Python"))
        and Path(runtime_home).resolve().is_relative_to(contents)
    )


def _publish_tracker_ready(pid: int, fingerprint: str) -> None:
    birth, parent = _macos_process_identity(pid)
    parent_birth, _ = _macos_process_identity(parent)
    token = os.environ.get(_START_TOKEN_ENV)
    if token is not None and not re.fullmatch(r"[0-9a-f]{32}", token):
        token = None
    with tracker_pid_lock():
        if _read_tracker_pid_unlocked() != pid:
            raise RuntimeError("Tracker readiness no longer owns its PID record.")
        database_stat = DB_PATH.stat()
        record = {"pid": pid, "birth": birth, "parentPid": parent,
                  "parentBirth": parent_birth, "fingerprint": fingerprint, "startToken": token,
                  "databasePath": str(DB_PATH.expanduser().resolve()),
                  "databaseDevice": database_stat.st_dev, "databaseInode": database_stat.st_ino}
        if _macos_onedir_runtime():
            record["onedir"] = True
        descriptor = os.open(ready_path(), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(descriptor, "w", encoding="utf-8") as target:
            os.fchmod(target.fileno(), 0o600)
            json.dump(record, target)
        if token is not None:
            _mark_pending_mac_start_published_unlocked(token)


def _mark_pending_mac_start_published_unlocked(token: str) -> None:
    """Best effort: an unmarked record only keeps the previous waiting behavior."""
    temporary = pending_path().with_suffix(".tmp")
    try:
        record = json.loads(pending_path().read_text(encoding="utf-8"))
        if not isinstance(record, dict) or record.get("startToken") != token:
            return
        descriptor = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(descriptor, "w", encoding="utf-8") as target:
            json.dump({**record, "published": True}, target)
        os.replace(temporary, pending_path())
    except (OSError, ValueError):
        try:
            temporary.unlink(missing_ok=True)
        except OSError:
            pass


def _ready_mac_worker(pid: int, *, fingerprint: str | None = None,
                      start_token: str | None = None) -> dict | None:
    try:
        record = _read_tracker_ready()
        if record is None or record["pid"] != pid:
            return None
        if fingerprint is not None and record["fingerprint"] != fingerprint:
            return None
        if start_token is not None and record.get("startToken") != start_token:
            return None
        birth, parent = _macos_process_identity(pid)
        if birth != record["birth"] or record["parentBirth"] > birth:
            return None
        # An onedir worker carries its own runtime after its request process
        # exits. launchd adopts it without changing its PID or birth time.
        if parent == 1 and record["parentPid"] != 1 and record.get("onedir") is True:
            return record if _macos_onedir_runtime() else None
        if parent != record["parentPid"]:
            return None
        parent_birth, _ = _macos_process_identity(parent)
        if parent_birth != record["parentBirth"]:
            return None
        return record
    except (OSError, RuntimeError, ValueError):
        return None


def lifecycle_lock_path() -> Path:
    return state_dir() / "tracker.lifecycle.lock"


def daemon_lock_path() -> Path:
    return state_dir() / "tracker.daemon.lock"


def pid_lock_path() -> Path:
    return state_dir() / "tracker.pid.lock"


def ensure_state_dir() -> None:
    ensure_directory(state_dir())


@contextmanager
def tracker_lifecycle_lock():
    ensure_state_dir()
    with lifecycle_lock_path().open("a+") as lock_file:
        lock_exclusive(lock_file)
        try:
            yield
        finally:
            unlock(lock_file)


def _acquire_tracker_daemon_lock():
    ensure_state_dir()
    lock_file = daemon_lock_path().open("a+")
    if not lock_exclusive_nonblocking(lock_file):
        lock_file.close()
        return None
    return lock_file


def _release_tracker_daemon_lock(lock_file) -> None:
    unlock(lock_file)
    lock_file.close()


@contextmanager
def tracker_daemon_lock():
    """Try to own the tracker-state sampling lock for this process lifetime."""

    lock_file = _acquire_tracker_daemon_lock()
    if lock_file is None:
        yield None
        return
    try:
        yield lock_file
    finally:
        _release_tracker_daemon_lock(lock_file)


@contextmanager
def tracker_pid_lock():
    """Serialize PID record compare/write/unlink operations across runtimes."""

    ensure_state_dir()
    with pid_lock_path().open("a+") as lock_file:
        lock_exclusive(lock_file)
        try:
            yield
        finally:
            unlock(lock_file)


_DATABASE_CACHE: TrackerDatabase | None = None


def database(*, daemon_bootstrap: bool = False, process_deadline: float | None = None) -> TrackerDatabase:
    """Return the TrackerDatabase for DB_PATH, reusing one instance per path.

    Constructing a TrackerDatabase runs the full schema/migration pass, and
    nearly every command handler calls database(); caching keeps that cost to
    one pass per process instead of one per IPC request. Keyed by the current
    DB_PATH value so tests (and --db overrides) that repoint DB_PATH get a
    fresh instance. Requests must not bootstrap a second database while an
    existing worker can still own the original file. Only the daemon, after
    acquiring its exclusive sampling lock, may initialize its own first DB.
    """
    global _DATABASE_CACHE
    if _DATABASE_CACHE is None or _DATABASE_CACHE.db_path != DB_PATH:
        if not daemon_bootstrap:
            _require_ready_mac_request_file(process_deadline=process_deadline)
            try:
                with _existing_metadata_database() as existing:
                    needs_bootstrap = existing is None
            except sqlite3.DatabaseError:
                # Keep verified startup recovery for an unreadable/corrupt DB,
                # but never attempt that preparation over a possible live owner.
                _require_tracker_absent_for_bootstrap(process_deadline=process_deadline)
            else:
                if needs_bootstrap:
                    _require_tracker_absent_for_bootstrap(process_deadline=process_deadline)
        _DATABASE_CACHE = TrackerDatabase(DB_PATH, pin_request_file=not daemon_bootstrap)
    _require_cached_request_file(process_deadline=process_deadline)
    return _DATABASE_CACHE


@contextmanager
def _read_request_database():
    """Read existing data when Windows cannot initialize WAL."""
    try:
        db = database()
    except sqlite3.OperationalError as error:
        if not _is_windows_sqlite_readonly(error):
            raise
        # These callers only query existing tables. Never cache this handle:
        # restoring write access must let the next mutation open normally.
        with closing(TrackerDatabase(DB_PATH, read_only=True, pin_request_file=True)) as read_only:
            yield read_only
            read_only.require_named_request_file()
    else:
        yield db


def _is_windows_sqlite_readonly(error: Exception) -> bool:
    code = getattr(error, "sqlite_errorcode", None)
    return sys.platform == "win32" and isinstance(error, sqlite3.OperationalError) and (
        code is not None and code == sqlite3.SQLITE_READONLY
    )


def _release_readonly_serve_handle(error: Exception) -> None:
    global _DATABASE_CACHE
    cached = _DATABASE_CACHE
    if cached is None or cached.db_path != DB_PATH or not _is_windows_sqlite_readonly(error):
        return
    # SQLite can open an existing WAL database read-only without rejecting the
    # open. That handle stays read-only after permissions change. Keep this
    # request's failure and let the next request open a fresh connection.
    _DATABASE_CACHE = None
    try:
        cached.close()
    except sqlite3.Error:
        print("[tracker] Could not close the read-only serve connection", file=sys.stderr)


def _require_cached_request_file(*, process_deadline: float | None = None, verify_cold: bool = True) -> None:
    if _DATABASE_CACHE is not None and _DATABASE_CACHE.db_path == DB_PATH:
        _DATABASE_CACHE.require_named_request_file()
    elif verify_cold:
        _require_ready_mac_request_file(process_deadline=process_deadline)


def _require_ready_mac_request_file(
    *, process_deadline: float | None = None, for_retirement: bool = False,
) -> None:
    """A cold Mac request may only open the live worker's verified DB."""
    if not _frozen_macos():
        return
    query_kwargs = {"deadline": process_deadline} if process_deadline is not None else {}
    try:
        pid = _read_tracker_pid()
    except PermissionError:
        pid = None
    if pid is not None and _process_exists(pid):
        ownership = _tracker_process_ownership(pid, **query_kwargs)
        if ownership == "unknown":
            raise TrackerRequestFileUnavailable(TRACKER_REQUEST_FILE_UNAVAILABLE)
        if ownership == "tracker":
            ready = _ready_mac_worker(pid)
            if ready is None:
                if for_retirement:
                    return
                raise TrackerRequestFileUnavailable(TRACKER_REQUEST_FILE_UNAVAILABLE)
            device, inode = ready.get("databaseDevice"), ready.get("databaseInode")
            recorded_path = ready.get("databasePath")
            if type(device) is not int or type(inode) is not int or inode <= 0 or not isinstance(recorded_path, str):
                if for_retirement:
                    return
                raise TrackerRequestFileUnavailable(TRACKER_REQUEST_FILE_UNAVAILABLE)
            try:
                current = DB_PATH.stat()
                current_path = str(DB_PATH.expanduser().resolve())
            except (OSError, RuntimeError) as error:
                raise TrackerRequestFileUnavailable(TRACKER_REQUEST_FILE_UNAVAILABLE) from error
            if current_path != recorded_path or (current.st_dev, current.st_ino) != (device, inode):
                raise TrackerRequestFileUnavailable(TRACKER_REQUEST_FILE_UNAVAILABLE)
            return

    # Moving the DB directory can also move its PID/readiness files. A readable
    # database at the name does not prove it belongs to the still-open process.
    # On a verified first launch or after a verified Stop, no worker remains.
    if for_retirement:
        # Start has its own full process snapshot and can retire a verified
        # older runtime without opening or migrating any database first.
        return
    processes = _process_table(**query_kwargs)
    # Keep separate raise sites so the existing scrubbed stack identifies an
    # unavailable snapshot versus a same-DB daemon with no verified PID record.
    if processes is None:
        raise TrackerRequestFileUnavailable(TRACKER_REQUEST_FILE_UNAVAILABLE)
    if _matching_tracker_daemon_pids(processes):
        raise TrackerRequestFileUnavailable(TRACKER_REQUEST_FILE_UNAVAILABLE)


def _require_tracker_absent_for_bootstrap(*, process_deadline: float | None = None) -> None:
    query_kwargs = {"deadline": process_deadline} if process_deadline is not None else {}
    if _observed_tracker_running(**query_kwargs) is not False:
        # An existing worker can still hold the old inode after its path moves
        # or disappears. Creating another DB at that name would split readers
        # and writers across generations. Unknown process state is not proof
        # that this is a fresh install either.
        raise sqlite3.OperationalError(
            "Tracker database is unavailable while tracker activity is running or unconfirmed."
        )


def _bootstrap_status_database(*, process_deadline: float | None = None) -> TrackerDatabase:
    _require_tracker_absent_for_bootstrap(process_deadline=process_deadline)
    return database(**({"process_deadline": process_deadline} if process_deadline is not None else {}))


@contextmanager
def _existing_metadata_database():
    """Inspect existing tracker metadata without migrations or a cached handle."""
    if not DB_PATH.exists():
        yield None
        return
    db = TrackerDatabase(DB_PATH, read_only=True)
    try:
        metadata_query = "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'tracker_meta'"
        try:
            has_metadata = db.connect().execute(metadata_query).fetchone()
        except sqlite3.OperationalError as error:
            if str(error) != "unable to open database file":
                raise
            db.close()
            if not initialize_closed_wal_sidecars(DB_PATH):
                raise
            # Retry once with the original read-only contract. Never run full
            # startup maintenance just to inspect an established database.
            has_metadata = db.connect().execute(metadata_query).fetchone()
        if has_metadata:
            yield db
        else:
            db.close()
            yield None
    finally:
        db.close()


@contextmanager
def _status_database(*, process_deadline: float | None = None):
    """Read existing status without schema writes or a cached read-only handle."""
    _require_cached_request_file(process_deadline=process_deadline)
    with _existing_metadata_database() as db:
        if db is None:
            # Missing files/schema may bootstrap only after excluding a worker;
            # actual open/read/corruption errors still reach the caller.
            yield _bootstrap_status_database(process_deadline=process_deadline)
        else:
            yield db


def accessibility_granted() -> bool:
    from app.permissions.accessibility import accessibility_granted as read_accessibility_granted

    return read_accessibility_granted()


def seconds_since_last_input() -> float | None:
    from app.tracker.idle import seconds_since_last_input as read_seconds_since_last_input

    return read_seconds_since_last_input()


def current_snapshot(include_system_transient: bool = True) -> Snapshot:
    from app.tracker.platform_workspace import current_snapshot as read_current_snapshot

    return read_current_snapshot(include_system_transient=include_system_transient)


def current_power_state() -> PowerStateSample:
    from app.tracker.power_state import current_power_state as read_current_power_state

    return read_current_power_state()


def current_foreground_audio_sample():
    from app.tracker.macos_audio_activity import foreground_audio_sample

    return foreground_audio_sample()



def fetch_live_tail(
    db: TrackerDatabase,
    start: str | None,
    end: str | None,
    after_segment_id: str | None,
    after_ended_at: str | None,
    limit: int | str | None = 8,
) -> list[JsonObject]:
    from app.storage.live_tail import fetch_live_tail as read_fetch_live_tail

    return read_fetch_live_tail(db, start, end, after_segment_id, after_ended_at, limit)


def backfill_browser_history_context(db: TrackerDatabase, observed_at: str) -> None:
    from app.tracker.browser_history import (
        BROWSER_HISTORY_TITLE_MATCH_WINDOW_SECONDS,
        browser_history_metadata,
        is_retryable_browser_history_window_title,
    )

    # Backfill reads local browser history only. A recovered video identity
    # must not start a separate website request after the page has been left.
    db.backfill_recent_browser_history_context(
        browser_history_metadata,
        is_retryable_browser_history_window_title,
        BrowserHistoryBackfillConfig(
            observed_at=observed_at,
            max_age_seconds=BROWSER_HISTORY_TITLE_MATCH_WINDOW_SECONDS,
        ),
    )


def _bool_meta(value: str | None) -> bool | None:
    if value == "true":
        return True
    if value == "false":
        return False
    return None


def _bool_payload(value: JsonValue) -> bool:
    return value is True


def _int_payload(value: JsonValue, *, default: int, min_value: int, max_value: int, name: str) -> int:
    if value is None:
        return default
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError(f"{name} must be an integer")
    return min(max(value, min_value), max_value)


def _float_meta(value: str | None) -> float | None:
    if value is None:
        return None
    try:
        return float(value)
    except ValueError:
        return None


def day_bounds(payload: dict) -> tuple[str | None, str | None]:
    if payload.get("day"):
        day = payload["day"]
        return f"{day}T00:00:00", f"{day}T23:59:59"
    return payload.get("start"), payload.get("end")


def timeline_page_bounds(payload: object) -> tuple[str, str]:
    if not isinstance(payload, dict):
        raise ValueError("timeline page selector must be an object")

    has_day = "day" in payload
    has_start = "start" in payload
    has_end = "end" in payload
    if has_day:
        if has_start or has_end:
            raise ValueError("timeline page selector cannot mix day with start or end")
        day = payload["day"]
        if not isinstance(day, str) or not day:
            raise ValueError("timeline page selector day must be a non-empty string")
        return f"{day}T00:00:00", f"{day}T23:59:59"

    if has_start != has_end:
        raise ValueError("timeline page selector requires both start and end")
    if not has_start:
        raise ValueError("timeline page selector requires day or both start and end")

    start = payload["start"]
    end = payload["end"]
    if not isinstance(start, str) or not start or not isinstance(end, str) or not end:
        raise ValueError("timeline page selector start and end must be non-empty strings")
    return start, end


def _datetime_payload(value: JsonValue, *, name: str) -> datetime:
    if value is None:
        return datetime.now(timezone.utc)
    if not isinstance(value, str):
        raise ValueError(f"{name} must be a string")
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as exc:
        raise ValueError(f"{name} must be an ISO datetime") from exc
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def _browser_history_profile_roots_payload(value: JsonValue) -> dict[str, Path] | None:
    if value is None:
        return None
    if not isinstance(value, dict):
        raise ValueError("profileRoots must be an object")
    roots: dict[str, Path] = {}
    for browser_name, root in value.items():
        if not isinstance(browser_name, str) or not isinstance(root, str):
            raise ValueError("profileRoots must map browser names to paths")
        roots[browser_name] = Path(root)
    return roots


def _browser_history_import_request(payload: dict):
    from app.tracker.browser_history_import import BrowserHistoryImportRequest, DEFAULT_LOOKBACK_DAYS

    return BrowserHistoryImportRequest(
        lookback_days=_int_payload(
            payload.get("lookbackDays"),
            default=DEFAULT_LOOKBACK_DAYS,
            min_value=1,
            max_value=30,
            name="lookbackDays",
        ),
        observed_at=_datetime_payload(payload.get("observedAt"), name="observedAt"),
        profile_roots=_browser_history_profile_roots_payload(payload.get("profileRoots")),
    )


def is_running(*, deadline: float | None = None) -> bool:
    # Existing boolean callers keep their conservative PID handling and their
    # historical False fallback when discovery is unreadable. Status replies
    # need the distinct unknown observation to avoid confirming a false Pause.
    return _observed_tracker_running(**({"deadline": deadline} if deadline is not None else {})) is True


def _observed_tracker_running(*, deadline: float | None = None) -> bool | None:
    query_kwargs = {"deadline": deadline} if deadline is not None else {}
    try:
        pid = _read_tracker_pid()
    except PermissionError:
        # A denied PID-state directory must not abort a readable live tail.
        # Observation can use the existing exact-DB process scan; PID writes
        # and lifecycle operations still require their locked state access.
        pid = None
    if pid is not None and _process_exists(pid):
        ownership = _tracker_process_ownership(pid, **query_kwargs)
        if ownership != "unrelated":
            if _frozen_macos():
                return True if _ready_mac_worker(pid) is not None else None
            return True
    processes = _process_table(**query_kwargs)
    if processes is None:
        return None
    matches = _matching_tracker_daemon_pids(processes)
    if _frozen_macos() and matches:
        return None  # A bootloader/SDK initialization process is not ready.
    return bool(matches)


def _read_tracker_pid_unlocked() -> int | None:
    try:
        # Explicit encoding: Python's text default follows the system locale,
        # which is cp949 on a Korean Windows install and would make this
        # record's readability depend on the user's regional settings.
        pid = int(pid_path().read_text(encoding="utf-8").strip())
    except Exception:
        return None
    return pid if pid > 0 else None


def _read_tracker_pid() -> int | None:
    with tracker_pid_lock():
        return _read_tracker_pid_unlocked()


def _write_tracker_pid(pid: int) -> None:
    with tracker_pid_lock():
        pid_path().write_text(str(pid), encoding="utf-8")


def _remove_pid_record_if_owned(pid: int) -> bool:
    """Remove the PID record only when it still names ``pid``.

    The short PID-record lock closes the read/unlink race where an exiting old
    daemon could otherwise delete a newly-started daemon's record.
    """

    with tracker_pid_lock():
        if _read_tracker_pid_unlocked() != pid:
            return False
        pid_path().unlink(missing_ok=True)
        ready = _read_tracker_ready_unlocked()
        if ready is not None and ready["pid"] == pid:
            ready_path().unlink(missing_ok=True)
        return True


def _process_exists(pid: int) -> bool:
    # os.kill(pid, 0) reports success for an already-exited process on Windows
    # while any handle to it stays open, so liveness needs the real API there.
    if sys.platform == "win32":
        from app.windows_process_liveness import windows_process_is_alive

        return windows_process_is_alive(pid)
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    except OSError:
        return False
    return True


def _unix_process_query_timeout(deadline: float | None) -> float:
    # Reuse the existing exit-inspection allowance for standalone ps queries.
    # A caller's remaining budget can only shorten it, never start a fresh wait.
    if deadline is None:
        return TRACKER_EXIT_TIMEOUT_SECONDS
    return max(0.0, min(TRACKER_EXIT_TIMEOUT_SECONDS, deadline - time.monotonic()))


_MACOS_PS_IN_FLIGHT = threading.Lock()
# Only persistent serve is owned by a native process group. A short-lived
# CLI request must not exit with a probe still owned by a daemon thread.
_BOUND_MACOS_SERVE_PS = False


# The running bounded query (thread, monotonic start, wall start), and what is
# known about the latest failed one. Fixed codes and numbers for error reports.
_PS_PENDING: tuple[threading.Thread, float, float] | None = None
_PS_FAILURE: dict | None = None


def _ps_blocked_step(thread: threading.Thread) -> str:
    """Whether an unfinished query is in the kernel read, or ps is starting, running or being reaped."""
    frame = sys._current_frames().get(thread.ident)
    names = set()
    module = subprocess.list2cmdline.__code__.co_filename
    while frame is not None:
        if frame.f_code.co_filename == module:
            names.add(frame.f_code.co_name)
        elif frame.f_globals.get("__name__") == "app.macos_process_table":
            return "kernel"
        frame = frame.f_back
    # communicate() itself waits for exit, so look for it before wait().
    for name, step in (("_execute_child", "start"), ("communicate", "run"), ("wait", "reap")):
        if name in names:
            return step
    return "other"


def _note_ps_failure(result: str, started: float, *, pending=None, **numbers: int) -> None:
    global _PS_FAILURE
    try:
        clue = {"process_check": result, "process_check_ms": int((time.monotonic() - started) * 1000), **numbers}
        if pending is not None:
            thread, pending_started, wall_started = pending
            clue["process_check_blocked"] = _ps_blocked_step(thread)
            # The Mac monotonic clock stops during sleep and the wall clock does
            # not, so the two ages also show whether the Mac slept meanwhile.
            clue["process_check_pending_awake_ms"] = int((time.monotonic() - pending_started) * 1000)
            clue["process_check_pending_wall_ms"] = int((time.time() - wall_started) * 1000)
        _PS_FAILURE = clue
    except Exception:  # noqa: BROAD_EXCEPT_OK - a clue must not change the process check.
        _PS_FAILURE = None


def _process_check_clue(error: Exception) -> dict:
    return dict(_PS_FAILURE) if _PS_FAILURE and isinstance(error, TrackerRequestFileUnavailable) else {}


def _run_unix_ps(args: list[str], deadline: float | None, *, native=None):
    """Run ps within the deadline, unless ``native`` answers without it.

    ``native`` takes the monotonic time to stop at and returns ``None`` when ps
    must decide. It shares the bound below because a kernel read can stall too.
    """
    global _PS_FAILURE, _PS_PENDING
    started = time.monotonic()
    timeout = _unix_process_query_timeout(deadline)
    if timeout <= 0:
        _note_ps_failure("no_time_left", started)
        return None
    _PS_FAILURE = None

    # Only the caller records a failure: a query that ends after its caller gave
    # up must not describe a later request.
    def run(timeout: float) -> tuple[object, tuple[str, dict] | None]:
        if native is not None:
            stop = time.monotonic() + timeout
            answer = native(stop)
            if answer is not None:
                return answer, None
            timeout = stop - time.monotonic()
            if timeout <= 0:
                return None, ("timed_out", {})
        try:
            completed = subprocess.run(
                ["ps", *args], capture_output=True, text=True, encoding="utf-8",
                errors="replace", check=False, timeout=timeout,
            )
        except subprocess.TimeoutExpired:
            return None, ("timed_out", {})
        except OSError as error:
            return None, ("start_failed", {"process_check_errno": error.errno or 0})
        except Exception:
            return None, ("failed", {})
        if completed.returncode != 0:
            return completed, ("exited", {"process_check_exit": completed.returncode})
        return completed, None

    def finish(completed, failure):
        if failure is not None:
            _note_ps_failure(failure[0], started, **failure[1])
        return completed

    if not _BOUND_MACOS_SERVE_PS:
        return finish(*run(timeout))

    # subprocess.run's timeout starts after spawn and its SIGKILL path waits
    # without a deadline for the child to be reaped. Keep both outside the DB
    # request's deadline. Never launch another ps while the previous query is
    # still pending; a stalled kernel must not create a new child per request.
    expires = time.monotonic() + timeout
    if not _MACOS_PS_IN_FLIGHT.acquire(blocking=False):
        _note_ps_failure("previous_unfinished", started, pending=_PS_PENDING)
        return None
    done = threading.Event()
    result = (None, ("no_time_left", {}))

    def query() -> None:
        nonlocal result
        try:
            remaining = expires - time.monotonic()
            if remaining > 0:
                result = run(remaining)
        finally:
            _MACOS_PS_IN_FLIGHT.release()
            done.set()

    # Keep subprocess breadcrumbs on the calling serve's diagnostic scope.
    context = copy_context()
    try:
        thread = threading.Thread(target=context.run, args=(query,), name="tracker-ps", daemon=True)
        _PS_PENDING = (thread, time.monotonic(), time.time())
        thread.start()
    except RuntimeError:
        _MACOS_PS_IN_FLIGHT.release()
        _note_ps_failure("thread_failed", started)
        return None
    if not done.wait(max(0.0, expires - time.monotonic())):
        _note_ps_failure("unfinished", started, pending=_PS_PENDING)
        return None
    if time.monotonic() >= expires:
        return finish(None, result[1] or ("finished_late", {}))
    return finish(*result)


def _process_command(pid: int, *, deadline: float | None = None) -> str | None:
    if sys.platform == "win32":
        from app.windows_process_table import windows_process_command

        return windows_process_command(pid, **({"deadline": deadline} if deadline is not None else {}))

    native = None
    if sys.platform == "darwin":
        from app.macos_process_table import macos_process_command

        def native(_stop: float) -> str | None:
            return macos_process_command(pid)

    result = _run_unix_ps(["-p", str(pid), "-o", "command="], deadline, native=native)
    if isinstance(result, str):
        return result
    if result is None or result.returncode != 0:
        return None
    return result.stdout.strip() or None


def _process_table(*, deadline: float | None = None) -> dict[int, str] | None:
    """Return an untruncated process snapshot or ``None`` when inspection fails."""

    # Windows has no ps(1); command lines come from CIM instead. Both backends
    # return the same pid -> full-command-line shape, and both report failure
    # as None so a caller never mistakes an unreadable table for an empty one.
    if sys.platform == "win32":
        from app.windows_process_table import windows_process_table

        return windows_process_table(**({"deadline": deadline} if deadline is not None else {}))

    native = None
    if sys.platform == "darwin":
        from app.macos_process_table import macos_process_table

        def native(stop: float) -> dict[int, str] | None:
            return macos_process_table(deadline=stop)

    result = _run_unix_ps(["-axww", "-o", "pid=", "-o", "command="], deadline, native=native)
    if isinstance(result, dict):
        return result
    if result is None or result.returncode != 0:
        return None

    processes: dict[int, str] = {}
    for line in result.stdout.splitlines():
        match = re.match(r"\s*(\d+)\s+(.+?)\s*$", line)
        if match is None:
            continue
        processes[int(match.group(1))] = match.group(2)
    return processes


def _invalidate_process_table() -> None:
    """Force the next snapshot to be queried fresh.

    The Windows backend caches briefly so one lifecycle operation does not pay
    several subprocess round trips. Wherever we act on a process and then check
    the result, that cache would answer from before the action, so the
    confirmation read has to start cold.
    """
    if sys.platform == "win32":
        from app.windows_process_table import invalidate_process_table_cache

        invalidate_process_table_cache()


def _detached_spawn_kwargs() -> dict:
    """Popen options that outlive the caller without showing a console.

    ``start_new_session`` is POSIX-only; on Windows it is ignored, so the
    daemon would inherit the launching console and flash a window at the user
    on every start. The Windows equivalent is a creation-flag pair:
    ``DETACHED_PROCESS`` so the child does not share our console, and
    ``CREATE_NEW_PROCESS_GROUP`` so a Ctrl-C in the parent's group does not
    reach the tracker.
    """
    if sys.platform == "win32":
        return {
            "creationflags": subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP,
        }
    kwargs = {"start_new_session": True}
    if _frozen_macos():
        # Both one-shot requests and the persistent serve process can exit
        # before the app-owned daemon (EOF, timeout, or bridge replacement).
        # Give the daemon its own onefile supervisor and unpacked runtime;
        # otherwise it loses its parent identity and imports when serve exits.
        kwargs["env"] = {**os.environ, "PYINSTALLER_RESET_ENVIRONMENT": "1"}
    return kwargs


def _current_script_path() -> str:
    return str(Path(__file__).resolve())


def _current_runtime_mode() -> RuntimeMode:
    return "frozen" if getattr(sys, "frozen", False) else "source"


def _daemon_command(mode: str) -> list[str]:
    if _current_runtime_mode() == "frozen":
        return [sys.executable, mode, "--db", str(DB_PATH)]
    return [sys.executable, _current_script_path(), mode, "--db", str(DB_PATH)]


def _tracker_runtime_source_files() -> list[Path]:
    return [
        path
        for path in APP_DIR.rglob("*.py")
        if "__pycache__" not in path.parts
    ]


def _tracker_runtime_fingerprint() -> str:
    digest = hashlib.sha256()
    if _current_runtime_mode() == "frozen":
        executable = Path(sys.executable)
        digest.update(b"frozen\0")
        digest.update(str(executable).encode("utf-8"))
        digest.update(b"\0")
        try:
            digest.update(executable.read_bytes())
        except OSError as exc:
            digest.update(f"read-error:{type(exc).__name__}".encode("utf-8"))
            digest.update(b"\0")
            try:
                executable_stat = executable.stat()
                digest.update(f"{executable_stat.st_size}:{executable_stat.st_mtime_ns}".encode("utf-8"))
            except OSError as stat_exc:
                digest.update(f"stat-error:{type(stat_exc).__name__}".encode("utf-8"))
        return digest.hexdigest()

    digest.update(b"source\0")
    for path in sorted(_tracker_runtime_source_files()):
        digest.update(str(path.relative_to(APP_DIR)).encode("utf-8"))
        digest.update(b"\0")
        digest.update(path.read_bytes())
        digest.update(b"\0")
    return digest.hexdigest()


def _tracker_process_ownership(pid: int, *, deadline: float | None = None) -> TrackerProcessOwnership:
    command = _process_command(pid, **({"deadline": deadline} if deadline is not None else {}))
    if command is None:
        return "unknown"
    if _command_arguments(command) is None:
        return "unknown"
    if not _is_tracker_daemon_command(command):
        return "unrelated"
    return "tracker"


def _command_arguments(command: str) -> list[str] | None:
    """Split a process command line into arguments.

    ``shlex`` implements POSIX shell quoting, where a backslash escapes the
    next character. Windows command lines are full of unquoted backslashes, so
    POSIX splitting silently eats them: ``C:\\Users\\alex\\python.exe``
    becomes ``C:Usersalexpython.exe``. That mangled path then fails to match
    the daemon's real runtime path, so ownership reads as unrelated and the
    tracker refuses to stop its own daemon.

    Windows quoting rules are different enough to need their own splitter,
    which the stdlib does not provide, so a small one lives below.
    """
    if sys.platform == "win32":
        return _windows_command_arguments(command)
    try:
        return shlex.split(command)
    except ValueError:
        return None


def _windows_command_arguments(command: str) -> list[str] | None:
    """Split a Windows command line the way CommandLineToArgvW would.

    Only the rules that matter here are implemented: a double quote toggles
    quoting, a run of backslashes is halved and escapes a following quote only
    when the run is odd, and unquoted whitespace separates arguments. That is
    enough to recover paths and ``--db`` values intact.
    """
    arguments: list[str] = []
    current: list[str] = []
    backslashes = 0
    quoted = False
    started = False

    for character in command:
        if character == "\\":
            backslashes += 1
            continue
        if character == '"':
            current.append("\\" * (backslashes // 2))
            if backslashes % 2:
                current.append('"')
            else:
                quoted = not quoted
                started = True
            backslashes = 0
            continue
        current.append("\\" * backslashes)
        backslashes = 0
        if character.isspace() and not quoted:
            if "".join(current) or started:
                arguments.append("".join(current))
                current = []
                started = False
            continue
        current.append(character)

    current.append("\\" * backslashes)
    if "".join(current) or started:
        arguments.append("".join(current))
    return arguments


def _resolve_command_path(raw_path: str) -> Path | None:
    value = raw_path.strip()
    if not value:
        return None
    if value[0] in {"'", '"'}:
        parsed = _command_arguments(value)
        if parsed is None or len(parsed) != 1:
            return None
        value = parsed[0]
    try:
        return Path(value).expanduser().resolve()
    except OSError:
        return None


# The packaged executable is named drifty-tracker[-<triple>][.exe]: a macOS
# externalBin carries the target triple in the file name, the Windows onedir
# exe is drifty-tracker.exe inside a triple-named directory, and the plain
# name is the fallback on both platforms. A name that misses here makes the
# parent blind to its own frozen daemon: get_status reports stopped, every
# start attempt spawns a replacement that instantly exits on the daemon
# lock, and the reconciliation pass deletes the healthy daemon's pid record.
_TRACKER_EXECUTABLE_NAME = re.compile(
    r"drifty-tracker"
    r"(?:-(?:aarch64|x86_64)-(?:apple-darwin|pc-windows-msvc))?"
    r"(?:\.exe)?"
)


def _tracker_runtime_from_prefix(prefix: str) -> tuple[RuntimeMode, Path] | None:
    """Recognize source or packaged Drifty tracker runtime command prefixes.

    Runtime names are only an additional guard. Callers must also require the
    exact ``daemon`` mode and exact resolved DB path before treating a process
    as signalable.
    """

    arguments = _command_arguments(prefix)
    if arguments:
        if len(arguments) == 1:
            executable = Path(arguments[0]).expanduser().resolve()
            if _TRACKER_EXECUTABLE_NAME.fullmatch(executable.name):
                return "frozen", executable
            if executable.as_posix().endswith("/services/tracker-python/app/main.py"):
                return "source", executable
        if len(arguments) == 2:
            interpreter = Path(arguments[0])
            script = Path(arguments[1]).expanduser().resolve()
            if "python" in interpreter.name.lower() and script.as_posix().endswith(
                "/services/tracker-python/app/main.py"
            ):
                return "source", script

    # ``ps`` on macOS does not quote argv entries containing spaces. Source
    # worktrees can therefore appear as one interpreter token followed by an
    # unquoted script path containing spaces.
    interpreter_raw, separator, script_raw = prefix.partition(" ")
    if separator and "python" in Path(interpreter_raw).name.lower():
        script = Path(script_raw).expanduser().resolve()
        if script.as_posix().endswith("/services/tracker-python/app/main.py"):
            return "source", script

    # The packaged executable path itself can also contain spaces in an app or
    # updater directory. Its basename remains stable across those locations.
    executable = Path(prefix).expanduser().resolve()
    if _TRACKER_EXECUTABLE_NAME.fullmatch(executable.name):
        return "frozen", executable
    return None


def _daemon_command_details(command: str) -> tuple[RuntimeMode, Path, Path] | None:
    prefix, separator, raw_db_path = command.rpartition(" daemon --db ")
    if not separator:
        prefix, separator, raw_db_path = command.rpartition(" daemon --db=")
    if not separator or not prefix.strip():
        return None

    runtime = _tracker_runtime_from_prefix(prefix.strip())
    command_db_path = _resolve_command_path(raw_db_path)
    if runtime is None or command_db_path is None:
        return None
    runtime_mode, runtime_path = runtime
    return runtime_mode, runtime_path, command_db_path


def _matching_tracker_daemon_pids(processes: dict[int, str]) -> list[int]:
    return sorted(
        pid
        for pid, command in processes.items()
        if pid != os.getpid() and _is_tracker_daemon_command(command)
    )


def _logical_tracker_daemon_pids(processes: dict[int, str]) -> list[int]:
    pids = _matching_tracker_daemon_pids(processes)
    if not _frozen_macos():
        return pids
    recorded = _read_tracker_pid()
    if recorded not in pids:
        return pids
    ready = _ready_mac_worker(recorded)
    if ready is None or ready.get("onedir") is True or ready["parentPid"] not in pids:
        return pids
    parent = ready["parentPid"]
    # Only the ready worker's current same-generation, exact-exe/DB parent
    # is a onefile supervisor. Other workers/generations remain duplicates.
    if _daemon_command_details(processes[parent]) != _daemon_command_details(processes[recorded]):
        return pids
    return [pid for pid in pids if pid != parent]


def _reconcile_pid_record(daemon_pids: list[int]) -> None:
    """Drop stale records and adopt a sole verified same-DB daemon."""

    recorded_pid = _read_tracker_pid()
    if recorded_pid is not None and recorded_pid not in daemon_pids:
        _remove_pid_record_if_owned(recorded_pid)
        recorded_pid = None
    if not _frozen_macos() and len(daemon_pids) == 1 and recorded_pid != daemon_pids[0]:
        _write_tracker_pid(daemon_pids[0])


def _process_has_exited(pid: int, *, deadline: float | None = None) -> bool:
    # Windows has no wait/zombie model: os.waitpid and os.WNOHANG do not exist,
    # and a terminated process is simply gone from the table rather than
    # lingering until reaped. Liveness alone is the whole answer there, and
    # asking anything further raises AttributeError, which previously escaped
    # through _wait_for_process_exit and made every stop look like a failure
    # even when the daemon had already exited.
    if sys.platform == "win32":
        return not _process_exists(pid)
    try:
        waited_pid, _ = os.waitpid(pid, os.WNOHANG)
    except (ChildProcessError, OSError):
        waited_pid = 0
    if waited_pid == pid or not _process_exists(pid):
        return True
    native = None
    if sys.platform == "darwin":
        from app.macos_process_table import macos_process_is_zombie

        def native(_stop: float) -> bool | None:
            return macos_process_is_zombie(pid)

    result = _run_unix_ps(["-p", str(pid), "-o", "state="], deadline, native=native)
    if isinstance(result, bool):
        return result
    return result is not None and result.returncode == 0 and result.stdout.strip().startswith("Z")


def _wait_for_process_exit(pid: int, timeout_seconds: float = TRACKER_EXIT_TIMEOUT_SECONDS) -> bool:
    deadline = time.monotonic() + timeout_seconds
    while True:
        if _process_has_exited(pid, deadline=deadline):
            return True
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            return False
        time.sleep(min(TRACKER_EXIT_POLL_SECONDS, remaining))


def _is_tracker_daemon_command(command: str) -> bool:
    details = _daemon_command_details(command)
    if details is None:
        return False
    return details[2] == DB_PATH.expanduser().resolve()


def _running_daemon_matches_current_script(pid: int) -> bool:
    command = _process_command(pid)
    if command is None or not _is_tracker_daemon_command(command):
        return False
    details = _daemon_command_details(command)
    if details is None:
        return False
    runtime_mode, runtime_path, _ = details
    current_runtime_path = (
        Path(sys.executable).expanduser().resolve()
        if _current_runtime_mode() == "frozen"
        else Path(_current_script_path()).expanduser().resolve()
    )
    return runtime_mode == _current_runtime_mode() and runtime_path == current_runtime_path


def _running_daemon_matches_current_runtime(pid: int, db: TrackerDatabase) -> bool:
    if not _running_daemon_matches_current_script(pid):
        return False
    fingerprint = _tracker_runtime_fingerprint()
    if db.get_meta(TRACKER_RUNTIME_FINGERPRINT_META_KEY) != fingerprint:
        return False
    return not _frozen_macos() or _ready_mac_worker(pid, fingerprint=fingerprint) is not None


def _stop_verified_tracker_daemon(pid: int, *, deadline: float | None = None) -> TrackerProcessOwnership:
    if sys.platform == "win32" and deadline is None:
        deadline = time.monotonic() + TRACKER_EXIT_TIMEOUT_SECONDS
    query_kwargs = {"deadline": deadline} if deadline is not None else {}
    if deadline is not None and time.monotonic() >= deadline:
        raise TimeoutError("Tracker daemon stop deadline expired before process inspection.")
    if not _process_exists(pid):
        _remove_pid_record_if_owned(pid)
        return "tracker"
    ownership = _tracker_process_ownership(pid, **query_kwargs)
    if ownership == "unknown":
        return ownership
    if ownership == "unrelated":
        _remove_pid_record_if_owned(pid)
        return ownership
    if sys.platform == "win32":
        from app.windows_daemon_shutdown import stop_windows_tracker_daemon

        command = _process_command(pid, **query_kwargs)
        arguments = _command_arguments(command) if command else None
        details = _daemon_command_details(command) if command else None
        if not arguments or details is None or details[2] != DB_PATH.expanduser().resolve():
            return "unknown"
        executable = Path(arguments[0]).expanduser().resolve()

        def verify_ownership(query_deadline: float = deadline) -> bool:
            _invalidate_process_table()
            fresh_command = _process_command(pid, deadline=query_deadline)
            fresh_arguments = _command_arguments(fresh_command) if fresh_command else None
            return bool(
                fresh_arguments
                and _daemon_command_details(fresh_command) == details
                and Path(fresh_arguments[0]).expanduser().resolve() == executable
            )

        stop_windows_tracker_daemon(
            pid, DB_PATH, executable, verify_ownership, TRACKER_EXIT_TIMEOUT_SECONDS,
            source_runtime=details[0] == "source",
            deadline=deadline,
        )
        _remove_pid_record_if_owned(pid)
        return ownership
    try:
        os.kill(pid, signal.SIGTERM)
    except ProcessLookupError:
        _remove_pid_record_if_owned(pid)
        return ownership
    except OSError:
        # A Windows venv launcher's child can exit between the liveness probe
        # above and TerminateProcess. Windows may report that race as access
        # denied rather than ERROR_INVALID_PARAMETER/ProcessLookupError while
        # the dying process object is still visible. Treat only an independently
        # confirmed exit as success; a live process with the same error remains
        # a hard failure so we never hide a real permission problem.
        if not _process_exists(pid):
            _remove_pid_record_if_owned(pid)
            return ownership
        raise
    if not _wait_for_process_exit(pid):
        raise TimeoutError(f"Tracker daemon {pid} did not exit after SIGTERM.")
    _remove_pid_record_if_owned(pid)
    return ownership


def _stop_tracker_daemons(daemon_pids: list[int], *, deadline: float | None = None) -> list[str]:
    errors: list[str] = []
    for pid in daemon_pids:
        try:
            ownership = _stop_verified_tracker_daemon(pid, **({"deadline": deadline} if deadline is not None else {}))
        except Exception as exc:
            errors.append(str(exc))
            continue
        if ownership == "unknown":
            errors.append(f"Unable to verify tracker daemon {pid}; refusing to signal it.")
    return errors


def start_tracking():
    with tracker_lifecycle_lock():
        return _start_tracking_locked()


# The daemon this process launched last, with the runtime it was launched from.
# Holding the Popen keeps its Windows handle open, so the PID cannot be reused.
_LAUNCHED_DAEMON: tuple[subprocess.Popen, Path, str] | None = None


def _is_launched_current_daemon(pid: int) -> bool:
    """Whether ``pid`` is our own launch of this runtime, even while preparing.

    A daemon publishes its PID before it records its runtime in the database.
    Another start in that gap must not retire it as an older runtime.
    """
    if _LAUNCHED_DAEMON is None or _frozen_macos():
        return False
    process, db_path, fingerprint = _LAUNCHED_DAEMON
    return (process.pid == pid and db_path == DB_PATH and process.poll() is None
            and fingerprint == _tracker_runtime_fingerprint())


def _start_tracking_locked():
    global _LAUNCHED_DAEMON
    # A previous start can return while Windows discovery still caches the
    # table read before its daemon appeared. Acting on that table would delete
    # the live daemon's PID record and then refuse because it is running.
    _invalidate_process_table()
    processes = _process_table()
    if processes is None:
        return response(
            False,
            get_status()["data"],
            "Unable to inspect tracker processes; refusing to start a second daemon.",
        )
    if _frozen_macos():
        fingerprint = _tracker_runtime_fingerprint()
        if _pending_mac_start(processes, fingerprint):
            # Keep waiting only while this generation is still preparing. The
            # pending record can coexist with its already-ready worker.
            ready_pid = _read_tracker_pid()
            if ready_pid not in processes or _ready_mac_worker(ready_pid, fingerprint=fingerprint) is None:
                return response(False, error="Tracker daemon is still preparing its runtime.")

    _require_cached_request_file(verify_cold=False)
    _require_ready_mac_request_file(for_retirement=True)
    daemon_pids = _logical_tracker_daemon_pids(processes)
    _reconcile_pid_record(daemon_pids)

    # Verify an already-running current worker. For a different verified
    # runtime, retire it and confirm exit before opening the database.
    if (len(daemon_pids) == 1
            and (not _frozen_macos() or (
                # Without readiness the DB guard refuses this request, so an
                # orphaned worker could never be replaced.
                _ready_mac_worker(daemon_pids[0]) is not None
                and _running_daemon_matches_current_script(daemon_pids[0])))
            and (_is_launched_current_daemon(daemon_pids[0])
                 or _running_daemon_matches_current_runtime(daemon_pids[0], database()))):
        status_response = get_status()
        if status_response.get("ok") is False:
            return status_response
        return response(True, status_response["data"])

    stop_errors = _stop_tracker_daemons(_matching_tracker_daemon_pids(processes))
    if stop_errors:
        return response(False, get_status()["data"], " ".join(stop_errors))

    _invalidate_process_table()
    remaining_processes = _process_table()
    if remaining_processes is None:
        return response(False, get_status()["data"], "Unable to confirm that old tracker daemons exited.")
    remaining_pids = _matching_tracker_daemon_pids(remaining_processes)
    if remaining_pids:
        return response(False, get_status()["data"], "Old tracker daemons are still running.")

    command = _daemon_command("daemon")
    spawn_kwargs = _detached_spawn_kwargs()
    start_token = secrets.token_hex(16) if _frozen_macos() else None
    if start_token is not None:
        spawn_kwargs["env"] = {**spawn_kwargs.get("env", os.environ), _START_TOKEN_ENV: start_token}
    fingerprint = _tracker_runtime_fingerprint()
    process = subprocess.Popen(
        command,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        stdin=subprocess.DEVNULL,
        **spawn_kwargs,
    )
    _LAUNCHED_DAEMON = (process, DB_PATH, fingerprint)
    deadline = time.monotonic() + TRACKER_START_TIMEOUT_SECONDS
    if start_token is not None:
        _write_pending_mac_start(process.pid, fingerprint, start_token)
    while True:
        time.sleep(TRACKER_START_POLL_SECONDS)
        if _frozen_macos():
            ready_pid = _read_tracker_pid()
            ready = _ready_mac_worker(ready_pid, start_token=start_token) if ready_pid is not None else None
            if ready is None or not _running_daemon_matches_current_runtime(ready_pid, database()):
                if time.monotonic() < deadline:
                    continue
                return response(False, error="Tracker daemon did not finish preparing its runtime.")
        status_response = get_status()
        if status_response.get("ok") is False:
            return status_response
        status = status_response["data"]
        if status.get("running"):
            # Process discovery can see the daemon before it records its PID. The
            # app reads a missing record as a stopped tracker and would recover it.
            if (sys.platform == "win32" and _read_tracker_pid() is None and process.poll() is None
                    and time.monotonic() < deadline + WINDOWS_PID_RECORD_TIMEOUT_SECONDS):
                continue
            return response(True, status)
        if time.monotonic() >= deadline:
            return response(False, status, "Tracker daemon did not start.")


def stop_tracking(payload: dict | None = None):
    # Pause hands over when the pause began. Capture a leftover or older
    # daemon saved after that is removed once its exit is confirmed.
    discard_after = tracking_pause_gate.unix_seconds_cutoff(
        payload.get("discardCaptureAfter") if isinstance(payload, dict) else None
    )
    # The Mac updater only needs every daemon gone before it replaces the app.
    exit_only = isinstance(payload, dict) and payload.get("exitOnly") is True
    with tracker_lifecycle_lock():
        return _stop_tracking_locked(discard_after, exit_only=exit_only)


def _stop_tracking_locked(discard_after: datetime | None = None, *, exit_only: bool = False):
    # Discovery has one 3s allowance. A readable same-DB PID set then determines
    # a single start-anchored budget: discovery + 3s per native Stop + 3s final
    # confirmation, capped below the controller's default 30s round trip.
    # Native Stop still owns its existing 3s limit; prebinding queries share the
    # overall budget. Native calls and database/lock work are not cancellable.
    started = time.monotonic() if sys.platform == "win32" else None
    deadline = started + TRACKER_EXIT_TIMEOUT_SECONDS if started is not None else None
    query_kwargs = {"deadline": deadline} if deadline is not None else {}
    status_kwargs = {"process_deadline": deadline} if deadline is not None else {}

    def failed(error: str):
        if exit_only:
            return response(False, error=error)
        return response(False, get_status(**status_kwargs)["data"], error)

    # A successful start can return while Windows process discovery still
    # caches the empty table read before the new daemon appeared. A new stop
    # operation must inspect a fresh table or it may miss that daemon, remove
    # its pid record, then find it alive during confirmation and fail.
    _invalidate_process_table()
    processes = _process_table(**query_kwargs)
    if processes is None:
        return failed("Unable to inspect tracker processes; refusing to report a successful stop.")
    daemon_pids = _matching_tracker_daemon_pids(processes)
    if started is not None:
        if time.monotonic() >= deadline:
            return failed("Tracker daemon stop deadline expired during process discovery.")
        # The parsed dictionary supplies distinct original same-DB PIDs only.
        # More than six cannot extend the current 24s cap, nor can a retry.
        deadline = started + min(
            WINDOWS_STOP_PROCESS_BUDGET_CAP_SECONDS,
            TRACKER_EXIT_TIMEOUT_SECONDS * (len(daemon_pids) + 2),
        )
        query_kwargs = {"deadline": deadline}
    _reconcile_pid_record(daemon_pids)

    stop_errors = _stop_tracker_daemons(daemon_pids, **query_kwargs)
    if deadline is not None:
        deadline = min(deadline, time.monotonic() + TRACKER_EXIT_TIMEOUT_SECONDS)
        query_kwargs = {"deadline": deadline}
        status_kwargs = {"process_deadline": deadline}
    if stop_errors:
        return failed(" ".join(stop_errors))

    _invalidate_process_table()
    remaining_processes = _process_table(**query_kwargs)
    if remaining_processes is None:
        return failed("Unable to confirm that tracker daemons exited.")
    remaining_pids = _matching_tracker_daemon_pids(remaining_processes)
    if remaining_pids:
        return failed("Tracker daemons are still running.")

    recorded_pid = _read_tracker_pid()
    if recorded_pid is not None:
        _remove_pid_record_if_owned(recorded_pid)
    if _frozen_macos():
        with tracker_pid_lock():
            pending_path().unlink(missing_ok=True)
    if exit_only:
        # Reading the front window's title and preparing the database (check,
        # daily backup) can outlast the updater's wait although recording has
        # already stopped. The next daemon start resets the same metadata.
        return response(True, _stopped_status(False, "Tracker stopped."))
    status_response = get_status(**status_kwargs)
    if status_response.get("ok") is False:
        return status_response
    status = status_response["data"]
    if status.get("running"):
        return response(False, status, "Tracker still reports running after stop.")
    try:
        db = database()
    except TrackerRequestFileUnavailable:
        # Process exit has already been verified. A missing/replaced file does
        # not make Stop fail or justify writing diagnostic metadata to it.
        return response(True, status)
    db.set_meta(PASSIVE_AUDIO_LAST_SUPPORTED_AT_META_KEY, "")
    reset_foreground_audio_diagnostics(db, "tracking_stopped")
    if discard_after is not None:
        _discard_capture_after_pause(db, discard_after, "stop")
    return response(True, status)


def _discard_capture_after_pause(db: TrackerDatabase, cutoff: datetime, origin: str) -> None:
    """Best effort: the daemon and every confirmed Stop both repeat it."""
    try:
        result = db.discard_live_capture_after(cutoff.isoformat())
    except Exception as exc:  # noqa: BLE001 - Stop already succeeded; the next attempt repeats it
        capture_tracker_exception(exc, {"phase": "pause_capture_discard", "origin": origin})
        tracking_pause_gate.record(DB_PATH, "capture_discard_failed", origin=origin, error=type(exc).__name__)
        return
    if result["trimmed"] or result["deleted"]:
        tracking_pause_gate.record(
            DB_PATH, "capture_discarded", origin=origin, trimmed=result["trimmed"], deleted=result["deleted"],
        )


def get_status(payload: dict | None = None, *, process_deadline: float | None = None):
    try:
        with _status_database(process_deadline=process_deadline) as db:
            return _status_from_database(db, payload, process_deadline=process_deadline)
    except TrackerRequestFileUnavailable:
        query_kwargs = {"deadline": process_deadline} if process_deadline is not None else {}
        if _observed_tracker_running(**query_kwargs) is not False:
            raise
        # Confirm stopped only from process observation. Report no DB metadata.
        native_accessibility_supplied = sys.platform == "darwin" and (payload or {}).get("skipAccessibilityProbe") is True
        return response(True, _stopped_status(
            False if native_accessibility_supplied else accessibility_granted(),
            "Tracker stopped. Its database is unavailable.",
        ))


def _stopped_status(accessibility: bool, message: str) -> dict:
    """Status of a confirmed stop, without reading the database."""
    return {
        "running": False,
        "accessibilityGranted": accessibility,
        "lastEventAt": None,
        "databasePath": str(DB_PATH),
        "trackerMode": "idle",
        "idleSeconds": None,
        "idleDetectionAvailable": None,
        "storageFreeBytes": _tracker_storage_free_bytes(),
        "message": message,
    }


def _status_from_database(
    db: TrackerDatabase,
    payload: dict | None = None,
    *,
    process_deadline: float | None = None,
):
    # The Mac bridge replaces this field with a fresh native trust result.
    # CLI/default calls and other platforms still perform the normal probe.
    native_accessibility_supplied = sys.platform == "darwin" and (payload or {}).get("skipAccessibilityProbe") is True
    last_event_at = db.get_meta("last_event_at")
    query_kwargs = {"deadline": process_deadline} if process_deadline is not None else {}
    if sys.platform == "win32" or _frozen_macos():
        running = _observed_tracker_running(**query_kwargs)
        if running is None:
            # The Rust bridge treats a failed envelope as unconfirmed. Do not
            # let its follow-up status read turn an unknown Stop into Paused.
            return response(False, error="Unable to inspect tracker processes; running state is unconfirmed.")
    else:
        running = is_running(**query_kwargs)
    tracker_mode = db.get_meta("tracker_mode") if running else None
    effective_tracker_mode = tracker_mode or ("tracking" if running else "idle")
    message = "Tracker stopped."
    if running:
        message = "Tracker idle due to inactivity." if effective_tracker_mode == "idle" else "Tracker running."

    return response(
        True,
        {
            "running": running,
            "accessibilityGranted": False if native_accessibility_supplied else accessibility_granted(),
            "lastEventAt": last_event_at,
            **public_health(DB_PATH, running),
            "databasePath": str(DB_PATH),
            "trackerMode": effective_tracker_mode,
            "idleSeconds": _float_meta(db.get_meta("idle_seconds")) if running else None,
            "idleDetectionAvailable": _bool_meta(db.get_meta("idle_detection_available")),
            "storageFreeBytes": _tracker_storage_free_bytes(),
            "message": message,
        },
    )


def _tracker_storage_free_bytes() -> int | None:
    """Bytes available on the tracker database's volume, or None if unreadable.

    A full volume makes every capture write fail while reads keep working, so
    status is where the app can learn why recording stopped. SQLite follows a
    database symlink, so measure the target's volume.
    """
    try:
        return int(shutil.disk_usage(DB_PATH.resolve().parent).free)
    except (OSError, RuntimeError, ValueError):
        return None


def verify_current_runtime_running():
    """Confirm the sole daemon belongs to this runtime and database.

    A plain get_status() can report an older daemon as running during an
    upgrade. Startup recovery must not treat that as a successful new start.
    """
    _invalidate_process_table()
    processes = _process_table()
    if processes is None:
        return response(True, False)
    daemon_pids = _logical_tracker_daemon_pids(processes)
    if len(daemon_pids) != 1 or (_frozen_macos() and _read_tracker_pid() != daemon_pids[0]):
        return response(True, False)
    if not DB_PATH.exists():
        return response(True, False)
    # Identity verification must not prepare, migrate or back up the database.
    db = TrackerDatabase(DB_PATH, read_only=True)
    try:
        return response(True, _running_daemon_matches_current_runtime(daemon_pids[0], db))
    finally:
        db.close()


def get_timeline(payload: dict):
    try:
        with _read_request_database() as db:
            if payload.get("day"):
                data = db.encoded_timeline(day=payload["day"])
            else:
                start, end = day_bounds(payload)
                data = db.encoded_timeline(start, end)
    except TimelineTooLarge as exc:
        return response(False, error=str(exc))
    return response(True, data)


def get_compact_timeline(payload: dict):
    try:
        if not isinstance(payload, dict) or "day" in payload:
            raise ValueError("compact timeline requires start and end")
        start, end = timeline_page_bounds(payload)
    except ValueError as exc:
        return response(False, error=str(exc))
    try:
        return response(True, database().encoded_timeline(start, end, share_video_metadata=True))
    except TimelineTooLarge as exc:
        return response(False, error=str(exc))


def _segment_ids(payload: object) -> set[str] | None:
    if not isinstance(payload, dict):
        raise ValueError("payload must be an object")
    if "segmentIds" not in payload:
        return None

    segment_ids = payload["segmentIds"]
    if not isinstance(segment_ids, list):
        raise ValueError("segmentIds must be a list of strings")
    if any(not isinstance(segment_id, str) for segment_id in segment_ids):
        raise ValueError("segmentIds must contain only strings")
    return set(segment_ids)


def get_timeline_page(payload: dict):
    try:
        start, end = timeline_page_bounds(payload)
    except ValueError as exc:
        return response(False, error=str(exc))

    return response(
        True,
        database().timeline_page(
            start=start,
            end=end,
            before_ended_at=payload.get("beforeEndedAt"),
            before_segment_id=payload.get("beforeSegmentId"),
            limit=payload.get("limit"),
        ),
    )


def search_timeline(payload: dict):
    try:
        start, end = timeline_page_bounds(payload)
    except ValueError as exc:
        return response(False, error=str(exc))

    query = payload.get("query", "")
    if not isinstance(query, str):
        query = ""
    return response(
        True,
        database().search_timeline_page(
            query=query,
            start=start,
            end=end,
            before_ended_at=payload.get("beforeEndedAt"),
            before_segment_id=payload.get("beforeSegmentId"),
            limit=payload.get("limit"),
        ),
    )


def get_dashboard_week_timeline(payload: dict):
    db = database()
    start, end = day_bounds(payload)
    snapshot = payload.get("snapshot")
    if isinstance(snapshot, dict):
        return response(True, db.dashboard_week_timeline_snapshot(start, end, snapshot.get("reuse"), encoded=True))
    return response(True, db.dashboard_week_timeline(start, end, encoded=True))


def get_project_trend_timeline(payload: dict):
    db = database()
    start, end = day_bounds(payload)
    return response(True, db.project_trend_timeline(start, end))


def get_live_tail(payload: dict):
    safe_payload = payload if isinstance(payload, dict) else {}
    db = database()
    start, end = day_bounds(safe_payload)
    running = is_running()
    tracker_mode = db.get_meta("tracker_mode") if running else None

    segments = fetch_live_tail(
        db,
        start,
        end,
        safe_payload.get("afterSegmentId"),
        safe_payload.get("afterEndedAt"),
        safe_payload.get("limit", 8),
    )
    return response(
        True,
        {
            "running": running,
            "trackerMode": tracker_mode or ("tracking" if running else "idle"),
            "lastEventAt": db.get_meta("last_event_at"),
            **public_health(DB_PATH, running),
            "storageFreeBytes": _tracker_storage_free_bytes(),
            "segments": segments,
        },
    )


def get_hourly_summary(payload: dict):
    db = database()
    if payload.get("day"):
        return response(True, db.fetch_hourly_summary(payload["day"]))
    start, end = day_bounds(payload)
    return response(True, db.hourly_summary(start, end))


def get_raw_events(payload: dict):
    db = database()
    if payload.get("day"):
        items = db.fetch_timeline(payload["day"], payload.get("limit", 50))
        app_name = payload.get("appName")
        if app_name:
            items = [item for item in items if item["appName"] == app_name]
        return response(True, items)
    start, end = day_bounds(payload)
    rows = db.raw_events(
        start=start,
        end=end,
        app_name=payload.get("appName"),
        limit=payload.get("limit", 50),
    )
    return response(True, [db._serialize_row(row) for row in rows])


def get_top_sites(payload: dict):
    db = database()
    if payload.get("day"):
        return response(True, db.fetch_top_sites(payload["day"], payload.get("limit", 10)))
    start, end = day_bounds(payload)
    return response(True, db.top_sites(start, end, payload.get("limit", 10)))


def get_unclassified_segments(payload: dict):
    try:
        segment_ids = _segment_ids(payload)
    except ValueError as exc:
        return response(False, error=str(exc))

    if segment_ids is not None and not segment_ids:
        return response(True, [])

    start, end = day_bounds(payload)
    # First-run preparation asks for the longest unclassified activity first, so each batch sorts as
    # much of the day as it can; every other caller keeps time order.
    order_kwargs = {"longest_first": True} if payload.get("order") == "longest_first" else {}
    return response(
        True,
        database().fetch_unclassified_segments(
            start,
            end,
            payload.get("limit", 50),
            segment_ids,
            **order_kwargs,
        ),
    )


def save_classifications(payload: dict):
    classifications = payload.get("classifications", [])
    if not isinstance(classifications, list):
        return response(False, error="classifications must be a list")
    db = database()
    try:
        saved = db.save_classifications(classifications)
    except sqlite3.OperationalError as exc:
        code = getattr(exc, "sqlite_errorcode", None)
        # BUSY is external writer contention; LOCKED and other failures need
        # their original error. System Python 3.9 has no sqlite_errorcode.
        busy = (code & 0xFF) == 5 if code is not None else str(exc).lower() == "database is locked"
        if not busy or db.connect().in_transaction:
            raise
        # The storage context rolled back the entire batch, including review
        # audit/counters. Retry only this local save once; guards are rechecked
        # against current rows and no provider request is repeated. Two normal
        # 5s busy waits plus this delay fit within the 30s tracker RPC budget.
        time.sleep(0.15)
        saved = db.save_classifications(classifications)
    return response(True, {"saved": saved})


def get_reusable_ai_classifications(payload: dict):
    input_fingerprints = payload.get("inputFingerprints", payload.get("input_fingerprints", []))
    if not isinstance(input_fingerprints, list):
        return response(False, error="inputFingerprints must be a list")
    fingerprints = [item for item in input_fingerprints if isinstance(item, str)]
    return response(True, database().get_reusable_ai_classifications(fingerprints))


def get_classification_rules(payload: dict):
    with _read_request_database() as db:
        return response(True, db.get_classification_rules())


def get_classification_corrections(payload: dict):
    since = payload.get("since")
    if not isinstance(since, str) or not since:
        return response(False, error="since is required")
    with _read_request_database() as db:
        return response(True, db.get_classification_corrections(since))


def save_classification_rule(payload: dict):
    rule_input = payload.get("input", payload)
    if not isinstance(rule_input, dict):
        return response(False, error="input must be an object")
    rule = database().save_classification_rule(rule_input)
    return response(True, rule)


def preview_classification_rule(payload: dict):
    rule_input = payload.get("input", payload)
    if not isinstance(rule_input, dict):
        return response(False, error="input must be an object")
    return response(True, database().preview_classification_rule(rule_input))


def delete_classification_rule(payload: dict):
    rule_id = payload.get("id")
    if not isinstance(rule_id, str) or not rule_id:
        return response(False, error="id is required")
    deleted = database().delete_classification_rule(rule_id)
    return response(True, {"deleted": deleted})


def get_excluded_apps(payload: dict):
    if payload.get("includeTombstones"):
        return response(True, database().list_excluded_app_records())
    return response(True, database().get_excluded_apps())


def save_excluded_app(payload: dict):
    rule_id = payload.get("id")
    name = payload.get("name")
    if not isinstance(rule_id, str) or not isinstance(name, str):
        return response(False, error="id and name are required")
    bundle_id = payload.get("bundleId") or payload.get("bundle_id")
    source = payload.get("source", "user")
    if payload.get("tombstone"):
        database().apply_excluded_app_record({
            "id": rule_id,
            "name": name,
            "bundleId": bundle_id,
            "source": source,
            "tombstone": True,
            "updatedAt": payload.get("updatedAt"),
        })
        return response(True, {"id": rule_id, "name": name, "bundleId": bundle_id, "source": source, "tombstone": True})
    if payload.get("updatedAt"):
        database().apply_excluded_app_record({
            "id": rule_id,
            "name": name,
            "bundleId": bundle_id,
            "source": source,
            "tombstone": False,
            "updatedAt": payload.get("updatedAt"),
        })
        return response(True, {"id": rule_id, "name": name, "bundleId": bundle_id, "source": source})
    try:
        rule = database().save_excluded_app(rule_id, name, bundle_id, source)
    except ValueError as error:
        return response(False, error=str(error))
    return response(True, rule)


def delete_excluded_app(payload: dict):
    rule_id = payload.get("id")
    if not isinstance(rule_id, str) or not rule_id:
        return response(False, error="id is required")
    deleted = database().delete_excluded_app(rule_id)
    return response(True, {"deleted": deleted})


def get_excluded_app_history_count(payload: dict):
    name = payload.get("name")
    if not isinstance(name, str):
        return response(False, error="name is required")
    bundle_id = payload.get("bundleId") or payload.get("bundle_id")
    site_domain = payload.get("siteDomain") or payload.get("site_domain")
    count = database().get_excluded_app_history_count(name, bundle_id, site_domain)
    return response(True, {"count": count})


def delete_excluded_app_history(payload: dict):
    name = payload.get("name")
    if not isinstance(name, str):
        return response(False, error="name is required")
    bundle_id = payload.get("bundleId") or payload.get("bundle_id")
    site_domain = payload.get("siteDomain") or payload.get("site_domain")
    deleted = database().delete_excluded_app_history(name, bundle_id, site_domain)
    return response(True, {"deleted": deleted})


def get_recent_apps(payload: dict):
    limit = int(payload.get("limit", 50)) if isinstance(payload, dict) else 50
    return response(True, database().get_recent_apps(limit))


def delete_activity_segments(payload: dict):
    raw_ids = payload.get("ids")
    if not isinstance(raw_ids, list):
        return response(False, error="ids is required")
    ids = [segment_id for segment_id in raw_ids if isinstance(segment_id, str) and segment_id]
    deleted = database().delete_activity_segments(ids)
    return response(True, {"deleted": deleted})


def delete_history_range(payload: dict):
    scopes = payload.get("scopes")
    if not isinstance(scopes, dict):
        return response(False, error="scopes is required")
    start = payload.get("start")
    if start is not None and not isinstance(start, str):
        return response(False, error="start must be a string")
    end = payload.get("end")
    if end is not None and not isinstance(end, str):
        return response(False, error="end must be a string")
    result = database().delete_history_range(
        start=start or None,
        end=end or None,
        scopes=scopes,
        dry_run=_bool_payload(payload.get("dryRun")),
    )
    return response(True, result)


def search_classification_rule_candidates(payload: dict):
    query = payload.get("query", "")
    if not isinstance(query, str):
        return response(False, error="query must be a string")
    target_kind = payload.get("targetKind")
    if target_kind is not None and not isinstance(target_kind, str):
        return response(False, error="targetKind must be site or app")
    if target_kind is not None and target_kind not in {"site", "app"}:
        return response(False, error="targetKind must be site or app")
    return response(True, database().search_classification_rule_candidates(query, target_kind=target_kind))


def apply_classification_rules(payload: dict):
    start, end = day_bounds(payload or {})
    return response(True, database().apply_classification_rules(start, end))


def refresh_non_ai_classifications(payload: dict):
    start, end = day_bounds(payload)
    deleted = database().refresh_non_ai_classifications(start, end)
    return response(True, {"deleted": deleted})


def get_classification_metrics(payload: dict):
    start, end = day_bounds(payload)
    return response(True, database().classification_metrics(start, end))


def discover_dev_repos(payload: dict):
    """Scan for git repositories without registering any of them.

    Discovery is a suggestion surface: it reports what exists so the user can
    choose, and never starts tracking on its own.
    """
    roots = payload.get("roots")
    if roots is not None and not isinstance(roots, list):
        return response(False, error="roots must be a list")
    cleaned = [str(root) for root in roots if isinstance(root, str) and root] if roots else None
    tracked = {repo["repo_key"] for repo in database().list_dev_repos()}
    discovered = discover_dev_repositories(cleaned)
    return response(
        True,
        {
            "repos": [
                {
                    "repoKey": repo.repo_key,
                    "repoPath": repo.repo_path,
                    "remoteIdentity": repo.remote_identity,
                    "lastCommitAt": repo.last_commit_at,
                    "worktreeCount": repo.worktree_count,
                    "tracked": repo.repo_key in tracked,
                }
                for repo in discovered
            ]
        },
    )


def get_dev_repos(payload: dict):
    return response(True, {"repos": database().list_dev_repos()})


def save_dev_repo(payload: dict):
    repo_path = payload.get("repoPath", payload.get("repo_path"))
    if not isinstance(repo_path, str) or not repo_path:
        return response(False, error="repoPath is required")
    author_email = payload.get("authorEmail", payload.get("author_email"))
    registered = register_dev_repo(
        database(),
        repo_path,
        author_email if isinstance(author_email, str) and author_email else None,
    )
    if registered is None:
        return response(False, error="path is not a git repository")
    return response(True, registered)


def delete_dev_repo(payload: dict):
    repo_key = payload.get("repoKey", payload.get("repo_key"))
    if not isinstance(repo_key, str) or not repo_key:
        return response(False, error="repoKey is required")
    return response(True, {"deleted": database().delete_dev_repo(repo_key)})


def sync_dev_signals(payload: dict):
    raw_days = payload.get("backfillDays", payload.get("backfill_days"))
    try:
        backfill_days = int(raw_days) if raw_days is not None else DEV_SIGNALS_BACKFILL_DAYS
    except (TypeError, ValueError):
        backfill_days = DEV_SIGNALS_BACKFILL_DAYS
    result = run_dev_signals_ingest(database(), backfill_days=max(1, backfill_days))
    return response(
        True,
        {
            "commitsIngested": result.commits_ingested,
            "agentTurnsIngested": result.agent_turns_ingested,
            "filesScanned": result.files_scanned,
            "skippedFiles": result.skipped_files,
        },
    )


def list_ssh_agent_sources(_payload: dict):
    return response(True, list_ssh_agent_source_aliases())


def test_ssh_agent_source(payload: dict):
    return response(True, test_ssh_agent_source_connection(payload.get("host")))


def collect_ssh_agent_source(payload: dict):
    raw_days = payload.get("backfillDays", payload.get("backfill_days"))
    try:
        backfill_days = int(raw_days) if raw_days is not None else DEV_SIGNALS_BACKFILL_DAYS
    except (TypeError, ValueError):
        backfill_days = DEV_SIGNALS_BACKFILL_DAYS
    return response(
        True,
        collect_ssh_agent_source_metadata(
            database(),
            payload.get("host"),
            backfill_days=max(1, backfill_days),
        ),
    )


def get_dev_signals(payload: dict):
    """Commit markers and agent time for one day.

    Agent turns overlap when sessions run in parallel, so the summary reports
    wall-clock time (real time with at least one agent working) separately from
    the cumulative sum. Only wall-clock is comparable to tracked attention time.
    """
    start, end = day_bounds(payload)
    db = database()
    commits = db.fetch_dev_commit_events(start, end)
    agent_events = db.fetch_agent_session_events(start, end)
    summary = summarize_agent_time(agent_events)
    return response(
        True,
        {
            "commits": commits,
            "agentTurns": agent_events,
            "agentSummary": {
                "wallClockSeconds": summary.wall_clock_seconds,
                "cumulativeSeconds": summary.cumulative_seconds,
                "concurrencyPeak": summary.concurrency_peak,
                "parallelFactor": round(summary.parallel_factor, 2),
                "spans": [
                    {"start": span.start.isoformat(), "end": span.end.isoformat()}
                    for span in summary.spans
                ],
            },
        },
    )


def get_agent_concurrency_peak(payload: dict):
    """Highest concurrent agent-turn count in a date range.

    Your Agents uses this to lock a personal intensity scale without pulling
    every turn body for the lookback window.
    """
    start, end = day_bounds(payload)
    agent_events = database().fetch_agent_session_events(start, end)
    return response(True, {"peak": peak_concurrency(agent_events)})


def get_projects(payload: dict):
    with _read_request_database() as db:
        return response(True, db.get_projects())


def save_project(payload: dict):
    project_input = payload.get("input", payload)
    if not isinstance(project_input, dict):
        return response(False, error="input must be an object")
    try:
        project = database().save_project(project_input)
    except ValueError as exc:
        return response(False, error=str(exc))
    return response(True, project)


def delete_project(payload: dict):
    project_id = payload.get("id")
    if not isinstance(project_id, str) or not project_id:
        return response(False, error="id is required")
    deleted = database().delete_project(project_id)
    return response(True, {"deleted": deleted})


def save_project_anchors(payload: dict):
    project_id = payload.get("projectId", payload.get("project_id"))
    if not isinstance(project_id, str) or not project_id:
        return response(False, error="projectId is required")
    anchors = payload.get("anchors", [])
    if not isinstance(anchors, list):
        return response(False, error="anchors must be a list")
    try:
        result = database().save_project_anchors(project_id, anchors)
    except ValueError as exc:
        return response(False, error=str(exc))
    return response(True, result)


def delete_project_anchor(payload: dict):
    project_id = payload.get("projectId", payload.get("project_id"))
    kind = payload.get("kind")
    value = payload.get("value")
    if not isinstance(project_id, str) or not project_id:
        return response(False, error="projectId is required")
    if not isinstance(kind, str) or not isinstance(value, str):
        return response(False, error="kind and value are required")
    deleted = database().delete_project_anchor(project_id, kind, value)
    return response(True, {"deleted": deleted})


def save_project_assignments(payload: dict):
    if "correction" in payload:
        try:
            return response(True, database().correct_project_assignment(payload["correction"]))
        except ValueError as exc:
            return response(False, error=str(exc))
    assignments = payload.get("assignments", [])
    if not isinstance(assignments, list):
        return response(False, error="assignments must be a list")
    return response(True, database().save_project_assignments(assignments))


def get_project_assignments(payload: dict):
    start, end = day_bounds(payload)
    with _read_request_database() as db:
        return response(True, db.get_project_assignments(start, end))


def save_project_window_assignments(payload: dict):
    assignments = payload.get("assignments", [])
    if not isinstance(assignments, list):
        return response(False, error="assignments must be a list")
    return response(True, database().save_project_window_assignments(assignments))


def get_project_window_assignments(payload: dict):
    start, end = day_bounds(payload)
    with _read_request_database() as db:
        return response(True, db.get_project_window_assignments(start, end))


def get_activity_block_labels(payload: dict):
    start, end = day_bounds(payload)
    return response(True, database().get_activity_block_labels(start, end))


def get_activity_timeline_cards(payload: dict):
    start, end = day_bounds(payload)
    return response(True, database().get_activity_timeline_cards(start, end))


def save_activity_timeline_window(payload: dict):
    window = payload.get("window")
    if not isinstance(window, dict):
        return response(False, error="window must be an object")
    return response(True, database().save_activity_timeline_window(window))


def save_activity_block_user_label(payload: dict):
    try:
        saved = database().save_activity_block_user_label(
            payload.get("label"), payload.get("previousBlockKey")
        )
    except ActivityBlockLabelError as error:
        return response(False, error=str(error))
    return response(True, saved)


def delete_activity_block_user_label(payload: dict):
    try:
        return response(True, database().delete_activity_block_user_label(payload.get("blockKey")))
    except ActivityBlockLabelError as error:
        return response(False, error=str(error))


def upsert_team_projects(payload: dict):
    organization_id = payload.get("organizationId", payload.get("organization_id"))
    if not isinstance(organization_id, str) or not organization_id.strip():
        return response(False, error="organizationId is required")
    projects = payload.get("projects", [])
    if not isinstance(projects, list):
        return response(False, error="projects must be a list")
    try:
        result = database().upsert_team_projects(organization_id, projects)
    except ValueError as exc:
        return response(False, error=str(exc))
    return response(True, result)


def get_team_projects(payload: dict):
    return response(True, database().get_team_projects())


def save_team_project_assignments(payload: dict):
    if "edit" in payload:
        try:
            return response(True, database().edit_team_project_assignments(payload["edit"]))
        except ValueError as exc:
            return response(False, error=str(exc))
    assignments = payload.get("assignments", [])
    if not isinstance(assignments, list):
        return response(False, error="assignments must be a list")
    return response(True, database().save_team_project_assignments(assignments))


def get_team_project_assignments(payload: dict):
    start, end = day_bounds(payload)
    return response(True, database().get_team_project_assignments(start, end))


def record_project_pass(payload: dict):
    pass_input = payload.get("input", payload)
    if not isinstance(pass_input, dict):
        return response(False, error="input must be an object")
    return response(True, database().record_project_pass(pass_input))


def get_project_pass_runs(payload: dict):
    start, end = day_bounds(payload)
    return response(True, database().get_project_pass_runs(start, end))


def save_ai_review_events(payload: dict):
    events = payload.get("events", [])
    if not isinstance(events, list):
        return response(False, error="events must be a list")
    saved = database().save_ai_review_events(events)
    return response(True, {"saved": saved})


def get_ai_review_events(payload: dict):
    start, end = day_bounds(payload)
    return response(True, database().get_ai_review_events(start, end))


def revert_ai_review_event(payload: dict):
    event_id = payload.get("id")
    if not isinstance(event_id, int) or isinstance(event_id, bool):
        return response(False, error="id must be an integer")
    return response(True, database().revert_ai_review_event(event_id))


def activity_import(payload: dict):
    from app.storage.external_history import activity_import as run_import
    from app.tracker.activity_file_import import ImportErrorCode

    try:
        return response(True, run_import(database(), payload))
    except ImportErrorCode as exc:
        return response(False, error=str(exc))
    except (AttributeError, OSError, sqlite3.DatabaseError, TypeError, ValueError):
        # Saved exports can contain private titles and account names. Keep
        # their contents, parser errors and local paths out of tracker reports.
        return response(False, error="import_unavailable")


def preview_browser_history_import(payload: dict):
    from app.tracker.browser_history_import import preview_browser_history_import as preview_import

    try:
        request = _browser_history_import_request(payload)
    except ValueError as exc:
        return response(False, error=str(exc))
    return response(True, preview_import(request).to_payload())


def get_browser_history_environment(payload: dict):
    from app.tracker.browser_history import browser_history_environment

    # Returns booleans only (safariHistoryReadable, defaultBrowserIsSafari) for the
    # Safari onboarding-row decision and Full Disk Access polling. The readable check
    # also registers Drifty in the Full Disk Access list. No paths/URLs/titles.
    return response(True, browser_history_environment())


def import_browser_history(payload: dict):
    from app.tracker.browser_history_import import import_browser_history as run_import

    try:
        request = _browser_history_import_request(payload)
    except ValueError as exc:
        return response(False, error=str(exc))
    return response(True, run_import(database(), request).to_payload())


def set_developer_diagnostics(payload: JsonObject):
    return response(True, save_developer_diagnostics(database(), payload))


def set_capture_policy(payload: JsonObject):
    """Private-window and recording-hours choices from Settings."""
    return response(True, save_capture_policy(database(), payload))


def _failed_foreground_capture(snapshot: Snapshot) -> bool:
    return snapshot.frontmost_capture_source == "unavailable" or (
        snapshot.frontmost_capture_source is None
        and snapshot.source == "unknown"
        and snapshot.app_name.strip() == "Unavailable"
        and not snapshot.bundle_id
    )


def get_current_snapshot():
    db = database() if DB_PATH.exists() else None
    if db is not None:
        _apply_developer_diagnostics_env(db)
    else:
        _apply_developer_diagnostics_defaults()
    snapshot = current_snapshot()
    if snapshot.source == "unknown" and _failed_foreground_capture(snapshot):
        # A failed foreground read is a capture gap, just as in the daemon
        # loop. Limit this response change to Windows' unknown-source failure;
        # macOS frontmost reads retain their existing response contract.
        return response(True)
    if db is None and DB_PATH.exists():
        db = database()
    if db is not None:
        db.require_named_request_file()
    policy = load_capture_policy(db) if db is not None else CapturePolicy()
    if capture_decision(snapshot, policy, datetime.now().astimezone()) == "skip":
        # A confirmed private window or an off-hours moment is invisible
        # to live views too. The default private-window choice applies even
        # before a tracker database has been created.
        return response(True)
    if db is not None:
        excluded_rules = db.get_excluded_app_rules()
        match = match_exclusion(snapshot.app_name, snapshot.bundle_id, snapshot.site_domain, snapshot.site_url, excluded_rules)
        if match:
            snapshot = redact_snapshot(snapshot, match.source)
        db.require_named_request_file()
    return response(
        True,
        {
            "observedAt": snapshot.observed_at,
            "appName": snapshot.app_name,
            "bundleId": snapshot.bundle_id,
            "windowTitle": snapshot.window_title,
            "browserName": snapshot.browser_name,
            "siteDomain": snapshot.site_domain,
            "siteTitle": snapshot.site_title,
            "siteUrl": snapshot.site_url,
            "youtubeVideoId": snapshot.youtube_video_id,
            "youtubePlaylistId": snapshot.youtube_playlist_id,
            "youtubeIsShorts": snapshot.youtube_is_shorts,
            "source": snapshot.source,
            "siteSource": snapshot.site_source,
            "captureConfidence": snapshot.capture_confidence,
            "browserAutomationStatus": snapshot.browser_automation_status,
            "browserAutomationError": snapshot.browser_automation_error,
            "browserHistoryStatus": snapshot.browser_history_status,
            "browserHistoryReason": snapshot.browser_history_reason,
            "browserHistoryDatabaseFound": snapshot.browser_history_database_found,
            "browserHistoryProfileCount": snapshot.browser_history_profile_count,
            "browserHistoryCandidateCount": snapshot.browser_history_candidate_count,
            "browserHistoryErrorCount": snapshot.browser_history_error_count,
            "systemTransientActivity": snapshot.system_transient_activity,
            "frontmostCaptureSource": snapshot.frontmost_capture_source,
            "frontmostCaptureError": snapshot.frontmost_capture_error,
            "frontmostFallbackError": snapshot.frontmost_fallback_error,
            "windowTitleSource": snapshot.window_title_source,
        },
    )


def audio_grace_is_active(
    last_supported_at: str | None,
    now: datetime,
    grace_seconds: int = PASSIVE_AUDIO_GAP_GRACE_SECONDS,
) -> bool:
    if not last_supported_at:
        return False
    try:
        parsed = datetime.fromisoformat(last_supported_at)
    except ValueError:
        return False
    if parsed.tzinfo is None:
        return False
    elapsed = (now - parsed.astimezone(timezone.utc)).total_seconds()
    return 0 <= elapsed <= grace_seconds


def engagement_decision_for_tick(
    db: TrackerDatabase,
    idle_seconds: float | None,
    *,
    now: datetime | None = None,
    interactive_threshold_seconds: int = IDLE_THRESHOLD_SECONDS,
    passive_lease_seconds: int = PASSIVE_ACTIVITY_LEASE_SECONDS,
) -> EngagementDecision:
    reference_time = now or datetime.now(timezone.utc)
    idle_metadata = {"idle_detection_available": str(idle_seconds is not None).lower()}
    if idle_seconds is not None:
        idle_metadata["idle_seconds"] = f"{idle_seconds:.3f}"

    if idle_seconds is None or idle_seconds < interactive_threshold_seconds:
        # One commit keeps intermediate diagnostic writes from using WAL space
        # the activity sample needs. Still clear passive grace before capture.
        db.set_meta_values({
            **idle_metadata,
            PASSIVE_AUDIO_LAST_SUPPORTED_AT_META_KEY: "",
            **_foreground_audio_reset_values(
                "idle_detection_unavailable" if idle_seconds is None else "interactive_input"
            ),
        })
        return decide_engagement(
            idle_seconds=idle_seconds,
            audio_supported=False,
            audio_grace_active=False,
            latest_engagement_evidence=None,
            interactive_threshold_seconds=interactive_threshold_seconds,
            passive_lease_seconds=passive_lease_seconds,
        )

    db.set_meta_values(idle_metadata)
    latest_evidence = db.latest_local_engagement_evidence()
    if latest_evidence != FOREGROUND_AUDIO_EVIDENCE:
        latest_evidence = None
    # Evidence alone never opens grace: the separate supported-at timestamp
    # must also be <=15s old, and is cleared on direct input, daemon start,
    # explicit/engagement stop, and power suppression. That makes an older DB
    # row inert across sessions while still letting the first dropout after a
    # just-recorded passive sample keep its already-supported time.

    audio_supported = False
    grace_active = False
    grace_eligible = True
    remaining_seconds = max(0, math.ceil(passive_lease_seconds - idle_seconds))
    db.set_meta("passive_lease_remaining_seconds", str(remaining_seconds))
    if idle_seconds < passive_lease_seconds:
        try:
            audio_sample = current_foreground_audio_sample()
        except Exception:
            # The native probe already fails closed for expected CoreAudio and
            # process-inspection errors. Keep the daemon alive if an unexpected
            # import/runtime edge escapes that boundary.
            db.set_meta("foreground_audio_detection_available", "false")
            db.set_meta("foreground_audio_active", "false")
            db.set_meta("foreground_audio_reason", "probe_failed")
            # A crashed native probe is stronger uncertainty than a momentary
            # no-output sample. Do not bridge it with the dropout grace.
            grace_eligible = False
        else:
            audio_supported = bool(audio_sample.available and audio_sample.active)
            # Output that definitely belongs to another process is an ownership
            # change, not a dropout in the previously supported foreground app.
            grace_eligible = audio_sample.reason != "active_output_not_owned_by_frontmost"
            db.set_meta("foreground_audio_detection_available", str(bool(audio_sample.available)).lower())
            db.set_meta("foreground_audio_active", str(audio_supported).lower())
            db.set_meta("foreground_audio_reason", audio_sample.reason)
        if audio_supported:
            supported_at = reference_time.isoformat()
            db.set_meta(PASSIVE_AUDIO_LAST_SUPPORTED_AT_META_KEY, supported_at)
            grace_active = True
        elif grace_eligible:
            grace_active = audio_grace_is_active(
                db.get_meta(PASSIVE_AUDIO_LAST_SUPPORTED_AT_META_KEY),
                reference_time,
            )

    return decide_engagement(
        idle_seconds=idle_seconds,
        audio_supported=audio_supported,
        audio_grace_active=grace_active,
        latest_engagement_evidence=latest_evidence,
        interactive_threshold_seconds=interactive_threshold_seconds,
        passive_lease_seconds=passive_lease_seconds,
    )


def _retry_pending_input_cleanup(db: TrackerDatabase, timeline: CaptureTimeline) -> None:
    if timeline.pending_input_trims:
        plans = list(timeline.pending_input_trims.values())
        # Commit the decision before either UPDATE or DELETE. A crash between
        # mutation and acknowledgement safely replays through exact timing/UID
        # guards; a failed journal write never permits a mutation.
        new_plans = [plan for plan in plans if plan.expected.segment_uid not in timeline.journaled_cleanup_uids]
        if new_plans:
            db.persist_capture_cleanup(new_plans)
            timeline.journaled_cleanup_uids.update(plan.expected.segment_uid for plan in new_plans)
        # A user deletion or timing change revokes a journal entry. Never
        # recreate it from this process's older in-memory copy.
        db.trim_captured_segments(plans, require_capture_journal=True)
        db.finish_capture_cleanup(plans)
        timeline.pending_input_trims.clear()
        timeline.journaled_cleanup_uids.clear()
        timeline.cleanup_retry_logged = False


def apply_engagement_stop(
    db: TrackerDatabase,
    decision: EngagementDecision,
    idle_seconds: float | None,
    *,
    now: datetime | None = None,
    input_tick: float | None = None,
) -> None:
    timeline = db.capture_timeline if isinstance(db.capture_timeline, CaptureTimeline) else None
    if decision.kind == "stop_and_trim_to_input" and idle_seconds is not None:
        if input_tick is not None and timeline is not None:
            timeline.queue_input_stop(input_tick - idle_seconds)
        else:
            reference_time = now or datetime.now(timezone.utc)
            idle_started_at = reference_time - timedelta(seconds=idle_seconds)
            db.trim_latest_segment(idle_started_at.isoformat())
    if timeline is not None:
        timeline.pending_capture_boundary = True
        _retry_pending_input_cleanup(db, timeline)
        timeline.clear_observations()
    db.set_meta(PASSIVE_AUDIO_LAST_SUPPORTED_AT_META_KEY, "")
    reset_foreground_audio_diagnostics(db, "engagement_stopped")
    db.set_meta("tracker_mode", "idle")


def _foreground_audio_reset_values(reason: str) -> dict[str, str]:
    return {
        "foreground_audio_detection_available": "false",
        "foreground_audio_active": "false",
        "foreground_audio_reason": reason,
        "passive_lease_remaining_seconds": "",
    }


def reset_foreground_audio_diagnostics(db: TrackerDatabase, reason: str) -> None:
    db.set_meta_values(_foreground_audio_reset_values(reason))


def handle_power_state_sample(db: TrackerDatabase, power_state: PowerStateSample,
                              *, timeline: CaptureTimeline | None = None) -> bool:
    if power_state.should_capture:
        return False

    observed_at = power_state.observed_at.isoformat()
    if timeline is None:
        db.trim_latest_segment(observed_at)
    else:
        timeline.pending_capture_boundary = True
    # Completed samples already end before suppression in capture order.
    # A corrected wall clock is not evidence that their supported time should
    # be shortened. Retain pending input anchors: resuming without new input
    # must still clean up the provisional interactive time before suppression.
    db.set_meta(PASSIVE_AUDIO_LAST_SUPPORTED_AT_META_KEY, "")
    reset_foreground_audio_diagnostics(db, "power_suppressed")
    db.set_meta("tracker_mode", "suppressed")
    db.set_meta("capture_suppressed_reason", power_state.reason)
    db.set_meta("last_capture_suppressed_at", observed_at)
    return True


def sample_seconds_since_previous(previous_tick: float | None, current_tick: float, default_seconds: int = SAMPLE_SECONDS) -> int:
    if previous_tick is None:
        return default_seconds
    return max(default_seconds, int(round(current_tick - previous_tick)))



def get_sync_outbox(payload: dict):
    after_seq = payload.get("afterSeq", 0)
    if not isinstance(after_seq, int) or after_seq < 0:
        return response(False, error="afterSeq must be a non-negative integer")
    limit = payload.get("limit", 500)
    if not isinstance(limit, int) or limit <= 0:
        return response(False, error="limit must be a positive integer")
    hot_grace = payload.get("hotGraceSeconds")
    if hot_grace is not None and (not isinstance(hot_grace, int) or hot_grace < 0):
        return response(False, error="hotGraceSeconds must be a non-negative integer")
    include_context = payload.get("includeContext", False)
    if not isinstance(include_context, bool):
        return response(False, error="includeContext must be a boolean")
    return response(True, database().get_sync_outbox(after_seq, limit, hot_grace, include_context))


def _deletion_scope(payload: dict) -> str | None:
    scope = payload.get("scope", "sync")
    return scope if scope in ("sync", "records") else None


def get_sync_state(payload: dict):
    return response(True, database().get_sync_state())


def set_sync_state(payload: dict):
    entries = payload.get("entries")
    if not isinstance(entries, dict):
        return response(False, error="entries must be an object")
    if "recovery" in payload:
        try:
            return response(True, sync_push_recovery.commit(database(), entries, payload["recovery"]))
        except ValueError as exc:
            return response(False, error=str(exc))
    written = database().set_sync_state(entries)
    return response(True, {"written": written})


def apply_synced_definition(payload: dict):
    definition = payload.get("input", payload)
    try:
        return response(True, database().apply_synced_definition(definition))
    except ValueError as exc:
        return response(False, error=str(exc))


def apply_synced_segments(payload: dict):
    segments = payload.get("segments")
    if not isinstance(segments, list):
        return response(False, error="segments must be a list")
    items = [item for item in segments if isinstance(item, dict)]
    return response(True, database().apply_synced_segments(items))


def get_pending_sync_deletions(payload: dict):
    limit = payload.get("limit", 100)
    if not isinstance(limit, int) or limit <= 0:
        return response(False, error="limit must be a positive integer")
    scope = _deletion_scope(payload)
    if scope is None:
        return response(False, error="scope must be sync or records")
    created_after = payload.get("createdAfter")
    if scope == "records" and (not isinstance(created_after, str) or not created_after.strip()):
        return response(False, error="createdAfter is required for records")
    return response(True, database().get_pending_sync_deletions(limit, scope, created_after))


def mark_sync_deletions_pushed(payload: dict):
    raw_uids = payload.get("deletionUids")
    if not isinstance(raw_uids, list):
        return response(False, error="deletionUids must be a list")
    scope = _deletion_scope(payload)
    if scope is None:
        return response(False, error="scope must be sync or records")
    uids = [uid for uid in raw_uids if isinstance(uid, str) and uid]
    marked = database().mark_sync_deletions_pushed(uids, scope)
    return response(True, {"marked": marked})


def apply_synced_deletions(payload: dict):
    deletions = payload.get("deletions")
    if not isinstance(deletions, list):
        return response(False, error="deletions must be a list")
    items = [item for item in deletions if isinstance(item, dict)]
    return response(True, database().apply_synced_deletions(items))


def purge_remote_segments(payload: dict):
    purged = database().purge_remote_segments()
    return response(True, {"purged": purged})


def backup_for_version_switch(payload: dict):
    from app.storage.database_maintenance import create_rotating_backup
    db = database()
    path = create_rotating_backup(db.connect(), db.db_path, interval_seconds=0)
    if path is None:
        return response(False, error="No verified tracker backup was created")
    return response(True, str(path))


COMMANDS = {
    "backup_for_version_switch": backup_for_version_switch,
    "get_status": get_status,
    "verify_current_runtime_running": lambda payload: verify_current_runtime_running(),
    "start_tracking": lambda payload: start_tracking(),
    "stop_tracking": lambda payload: stop_tracking(payload),
    "get_timeline": get_timeline,
    "get_compact_timeline": get_compact_timeline,
    "get_timeline_page": get_timeline_page,
    "search_timeline": search_timeline,
    "get_dashboard_week_timeline": get_dashboard_week_timeline,
    "get_project_trend_timeline": get_project_trend_timeline,
    "get_live_tail": get_live_tail,
    "get_current_snapshot": lambda payload: get_current_snapshot(),
    "get_hourly_summary": get_hourly_summary,
    "get_raw_events": get_raw_events,
    "get_top_sites": get_top_sites,
    "get_unclassified_segments": get_unclassified_segments,
    "get_reusable_ai_classifications": get_reusable_ai_classifications,
    "get_classification_rules": get_classification_rules,
    "get_classification_corrections": get_classification_corrections,
    "save_classification_rule": save_classification_rule,
    "delete_classification_rule": delete_classification_rule,
    "get_excluded_apps": get_excluded_apps,
    "save_excluded_app": save_excluded_app,
    "delete_excluded_app": delete_excluded_app,
    "get_excluded_app_history_count": get_excluded_app_history_count,
    "delete_excluded_app_history": delete_excluded_app_history,
    "get_recent_apps": get_recent_apps,
    "delete_activity_segments": delete_activity_segments,
    "delete_history_range": delete_history_range,
    "search_classification_rule_candidates": search_classification_rule_candidates,
    "preview_classification_rule": preview_classification_rule,
    "apply_classification_rules": apply_classification_rules,
    "save_classifications": save_classifications,
    "refresh_non_ai_classifications": refresh_non_ai_classifications,
    "get_classification_metrics": get_classification_metrics,
    "get_projects": get_projects,
    "save_project": save_project,
    "delete_project": delete_project,
    "discover_dev_repos": discover_dev_repos,
    "get_dev_repos": get_dev_repos,
    "save_dev_repo": save_dev_repo,
    "delete_dev_repo": delete_dev_repo,
    "sync_dev_signals": sync_dev_signals,
    "list_ssh_agent_sources": list_ssh_agent_sources,
    "test_ssh_agent_source": test_ssh_agent_source,
    "collect_ssh_agent_source": collect_ssh_agent_source,
    "get_dev_signals": get_dev_signals,
    "get_agent_concurrency_peak": get_agent_concurrency_peak,
    "save_project_anchors": save_project_anchors,
    "delete_project_anchor": delete_project_anchor,
    "save_project_assignments": save_project_assignments,
    "get_project_assignments": get_project_assignments,
    "save_project_window_assignments": save_project_window_assignments,
    "get_project_window_assignments": get_project_window_assignments,
    "get_activity_block_labels": get_activity_block_labels,
    "get_activity_timeline_cards": get_activity_timeline_cards,
    "save_activity_timeline_window": save_activity_timeline_window,
    "save_activity_block_user_label": save_activity_block_user_label,
    "delete_activity_block_user_label": delete_activity_block_user_label,
    "upsert_team_projects": upsert_team_projects,
    "get_team_projects": get_team_projects,
    "save_team_project_assignments": save_team_project_assignments,
    "get_team_project_assignments": get_team_project_assignments,
    "record_project_pass": record_project_pass,
    "get_project_pass_runs": get_project_pass_runs,
    "save_ai_review_events": save_ai_review_events,
    "get_ai_review_events": get_ai_review_events,
    "revert_ai_review_event": revert_ai_review_event,
    "preview_browser_history_import": preview_browser_history_import,
    "import_browser_history": import_browser_history,
    "activity_import": activity_import,
    "get_browser_history_environment": get_browser_history_environment,
    "set_developer_diagnostics": set_developer_diagnostics,
    "set_capture_policy": set_capture_policy,
    "get_sync_outbox": get_sync_outbox,
    "get_sync_state": get_sync_state,
    "set_sync_state": set_sync_state,
    "apply_synced_definition": apply_synced_definition,
    "apply_synced_segments": apply_synced_segments,
    "get_pending_sync_deletions": get_pending_sync_deletions,
    "mark_sync_deletions_pushed": mark_sync_deletions_pushed,
    "apply_synced_deletions": apply_synced_deletions,
    "purge_remote_segments": purge_remote_segments,
}


# Set when a tick left a sample out for the capture policy, so the next
# recorded sample cannot merge into the row seen before that gap.
_CAPTURE_POLICY_GAP: dict[str, bool] = {"pending": False}


def _mac_capture_continuity_tick() -> float | None:
    if sys.platform != "darwin":
        return None
    # Python's ordinary monotonic clock on macOS stops during system sleep.
    # Use a separate sleep-inclusive clock for gaps, leaving input timing and
    # duration rounding on their existing awake clock.
    clock_id = getattr(time, "CLOCK_MONOTONIC_RAW", None)
    if clock_id is not None:
        try:
            return time.clock_gettime(clock_id)
        except OSError:
            pass
    return None


def _capture_health(db) -> CaptureHealthPublisher | None:
    value = getattr(db, "capture_health", None)
    return value if isinstance(value, CaptureHealthPublisher) else None


def _capture_outcome(db, state: str, cause: str | None = None) -> None:
    health = _capture_health(db)
    if health is not None:
        health.outcome(state, cause)


def _capture_step(db, step: str) -> None:
    health = _capture_health(db)
    if health is not None:
        health.step = step


def _daemon_tick(
    db: TrackerDatabase,
    last_capture_tick: float | None,
    *,
    capture_allowed: Callable[[], bool] | None = None,
) -> float | None:
    """Run one sampling tick and return the next ``last_capture_tick`` value.

    Returns ``None`` when no snapshot was captured (power-suppressed or idle),
    mirroring a capture gap so the next capture uses the default sample length.
    """
    if capture_allowed is not None and not capture_allowed():
        return None
    # Non-storage adapters used by callers/tests can retain the standalone
    # trim API. The daemon's real database owns one non-persisted generation.
    timeline = db.capture_timeline if isinstance(db.capture_timeline, CaptureTimeline) else None
    if timeline is not None:
        db.restore_capture_cleanup()
    _capture_step(db, "power")
    power_state = current_power_state()
    power_suppressed = (handle_power_state_sample(db, power_state, timeline=timeline)
                        if timeline is not None else handle_power_state_sample(db, power_state))
    if power_suppressed:
        _capture_outcome(db, "suppressed")
        return None

    _capture_step(db, "input")
    console = current_console_sample()
    if not console.in_use:
        # Another account or the login window has the screen.
        from app.tracker.power_state import PowerStateSample

        handle_power_state_sample(
            db,
            PowerStateSample(datetime.now(timezone.utc), False, "session_off_console"),
            timeline=timeline,
        )
        _capture_outcome(db, "suppressed")
        return None
    # Away from the screen, the hardware clock belongs to whoever is there.
    idle_seconds = console.idle_seconds if console.off_console else seconds_since_last_input()
    input_tick = time.monotonic() if timeline is not None else None
    reference_time = datetime.now(timezone.utc)
    engagement = engagement_decision_for_tick(db, idle_seconds, now=reference_time)
    if not engagement.should_capture:
        apply_engagement_stop(db, engagement, idle_seconds, now=reference_time, input_tick=input_tick)
        _capture_outcome(db, "idle")
        return None

    pending_cleanup_failed = False
    if timeline is not None and timeline.pending_input_trims:
        try:
            _retry_pending_input_cleanup(db, timeline)
        except Exception:
            # Cleanup is recoverable maintenance. Keep its frozen plans, but
            # do not lose newly supported activity while a backup is locked.
            # Capture below cannot merge into a still-queued target.
            # The original failed stop already reaches the daemon's error
            # reporter. Do not synchronously flush telemetry on every active
            # retry; it can delay capture while the same error persists.
            if not timeline.cleanup_retry_logged:
                print("tracker idle cleanup retry failed:", file=sys.stderr)
                traceback.print_exc(file=sys.stderr)
                timeline.cleanup_retry_logged = True
            pending_cleanup_failed = True

    _apply_developer_diagnostics_env(db)
    if capture_allowed is not None and not capture_allowed():
        return None
    # Both OS snapshot providers stamp observed_at at the start of inspection.
    # Pair it with monotonic time before a potentially blocking foreground read.
    snapshot_tick = time.monotonic() if timeline is not None else None
    watchdog = getattr(db, "capture_watchdog", None)
    _capture_step(db, "foreground")
    with watchdog.snapshot() if isinstance(watchdog, CaptureWatchdog) else nullcontext():
        snapshot = current_snapshot(include_system_transient=False)
    _capture_step(db, "save")
    # Foreground inspection can block. Discard its result if the owning app
    # exited or cooperative Stop arrived while the OS resolved the snapshot.
    if capture_allowed is not None and not capture_allowed():
        return None
    if snapshot.frontmost_capture_error in (WINDOWS_SESSION_LOCKED, WINDOWS_INPUT_DESKTOP_ELSEWHERE):
        # No activity on the user's desktop can span this observation.
        if timeline is not None:
            timeline.pending_capture_boundary = True
        _capture_outcome(db, "suppressed")
        return None
    if _failed_foreground_capture(snapshot):
        # A failed foreground read is a gap, not an app the user opened.
        _capture_outcome(db, "gap", gap_cause(snapshot.frontmost_capture_error, snapshot.frontmost_fallback_error))
        return None
    decision = capture_decision(snapshot, load_capture_policy(db), datetime.now().astimezone())
    if decision == "skip":
        # Time the user asked Drifty not to record is a gap, like an idle
        # stretch. The next recorded sample starts its own segment, so a row
        # seen before a private window or the off-hours is never stretched
        # across them.
        _CAPTURE_POLICY_GAP["pending"] = True
        _capture_outcome(db, "suppressed")
        return None
    policy_gap = _CAPTURE_POLICY_GAP["pending"]
    _CAPTURE_POLICY_GAP["pending"] = False
    snapshot.engagement_evidence = FOREGROUND_AUDIO_EVIDENCE if engagement.is_passive else None
    capture_tick = time.monotonic()
    mac_capture_tick = _mac_capture_continuity_tick() if timeline is not None else None
    awake_sampling_gap = (
        last_capture_tick is not None
        and is_sleep_gap(capture_tick - last_capture_tick, SAMPLE_SECONDS)
    )
    mac_sampling_gap = (
        (sys.platform == "darwin" and awake_sampling_gap)
        or (
            last_capture_tick is not None
            and mac_capture_tick is not None
            and timeline is not None
            and timeline.last_mac_capture_tick is not None
            and is_sleep_gap(mac_capture_tick - timeline.last_mac_capture_tick, SAMPLE_SECONDS)
        )
    )
    sampling_gap = mac_sampling_gap or (sys.platform == "win32" and awake_sampling_gap)
    if sampling_gap:
        # A long interruption is unobserved time, not activity in the first
        # foreground app seen after resume. Start a fresh sample and segment.
        last_capture_tick = None
    if mac_sampling_gap and timeline is not None:
        timeline.pending_capture_boundary = True
    sample_seconds = (
        timeline.credit_sample_seconds(last_capture_tick, capture_tick, SAMPLE_SECONDS)
        if timeline is not None
        else sample_seconds_since_previous(last_capture_tick, capture_tick)
    )
    capture_options = ({"unmergeable_segment_uids": frozenset(timeline.pending_input_trims)}
                       if pending_cleanup_failed and timeline is not None else {})
    if timeline is not None and timeline.pending_capture_boundary:
        capture_options["force_new_segment"] = True
    if engagement.is_passive:
        passive_merge_gap = PASSIVE_AUDIO_GAP_GRACE_SECONDS if last_capture_tick is not None and not policy_gap else 0
        mutation = db.record_snapshot(snapshot, sample_seconds, max_merge_gap_seconds=passive_merge_gap,
                                      **capture_options)
    else:
        interactive_merge_gap = 0 if sampling_gap or policy_gap else IDLE_THRESHOLD_SECONDS
        if timeline is not None and not timeline.has_recorded_sample:
            # The first sample after a restart has no observed continuity.
            # Tolerate a quick handover, but never use the full idle window to
            # stretch an earlier row across time when no daemon was sampling.
            interactive_merge_gap = min(interactive_merge_gap, 2 * SAMPLE_SECONDS)
        mutation = db.record_snapshot(snapshot, sample_seconds, max_merge_gap_seconds=interactive_merge_gap,
                                      **capture_options)
    if mutation is None and isinstance(db, TrackerDatabase):
        # A delayed sample inside a permanent cut is not a recorded activity.
        if timeline is not None:
            timeline.pending_capture_boundary = True
        return capture_tick
    health = _capture_health(db)
    if health is not None:
        health.recorded(snapshot.observed_at)
    if timeline is not None and isinstance(mutation, CaptureMutation):
        # Only a committed capture consumes a known recording gap.
        timeline.pending_capture_boundary = False
        timeline.last_mac_capture_tick = mac_capture_tick
        timeline.remember(mutation, snapshot_tick,
                          input_tick - idle_seconds if idle_seconds is not None else None,
                          passive=engagement.is_passive, continuous=last_capture_tick is not None)
    _capture_step(db, "after_save")
    backfill_browser_history_context(db, snapshot.observed_at)
    db.set_meta("last_event_at", snapshot.observed_at)
    # Preserve the existing public tracker-mode vocabulary. Passive support is
    # diagnostic evidence for this segment, not a new daemon lifecycle mode.
    db.set_meta("tracker_mode", "tracking")
    return capture_tick


_DAEMON_TICK_CODE = _daemon_tick.__code__


def _maybe_create_periodic_backup(
    maintenance: DaemonMaintenance,
    last_check_wall_seconds: float,
    *,
    now_wall_seconds: float | None = None,
) -> float:
    current = time.time() if now_wall_seconds is None else now_wall_seconds
    elapsed = current - last_check_wall_seconds
    if elapsed < 0:
        # A wall-clock correction should restart the inexpensive hourly check
        # window rather than suppress backups for an unbounded period.
        return current
    if elapsed < DATABASE_BACKUP_CHECK_SECONDS:
        return last_check_wall_seconds
    maintenance.request_backup()
    return current


def _maybe_ingest_dev_signals(
    maintenance: DaemonMaintenance,
    last_check_wall_seconds: float,
    *,
    now_wall_seconds: float | None = None,
) -> float:
    current = time.time() if now_wall_seconds is None else now_wall_seconds
    elapsed = current - last_check_wall_seconds
    if elapsed < 0:
        # A wall-clock correction restarts the window instead of suspending
        # ingestion for an unbounded stretch.
        return current
    if elapsed < DEV_SIGNALS_INGEST_INTERVAL_SECONDS:
        return last_check_wall_seconds
    maintenance.request_agent_ingest()
    return current


def _close_loaded_windows_capture() -> None:
    if sys.platform != "win32":
        return
    capture = sys.modules.get("app.tracker.windows_browser_capture")
    if capture is not None:
        capture.close_browser_capture()
    else:
        # A direct UIA caller can load the host without loading the URL worker.
        # Do not import either module during shutdown and create fresh state.
        uia = sys.modules.get("app.tracker.windows_browser_uia")
        if uia is not None:
            uia._close_host()


def _close_loaded_macos_capture() -> None:
    capture = sys.modules.get("app.tracker.macos_capture")
    if capture is not None:
        capture.context_worker.close()


def daemon():
    from app.process_liveness import tracker_app_owner

    with tracker_app_owner() as owner:
        if owner is not None and not owner.is_alive():
            return
        _daemon_with_owner(owner)


def _is_sqlite_lock_error(error: sqlite3.OperationalError) -> bool:
    code = getattr(error, "sqlite_errorcode", None)
    if code is not None:
        # Primary SQLITE_BUSY / SQLITE_LOCKED, including extended result codes.
        return (code & 0xFF) in (5, 6)
    # System Python 3.9 does not expose sqlite_errorcode.
    message = str(error).lower()
    return message in (
        "database is locked", "database table is locked", "database schema is locked"
    ) or message.startswith(("database table is locked:", "database schema is locked:"))


def _is_sqlite_full_error(error: BaseException) -> bool:
    if not isinstance(error, sqlite3.OperationalError):
        return False
    code = getattr(error, "sqlite_errorcode", None)
    if code is not None:
        return (code & 0xFF) == 13
    # System Python 3.9 does not expose sqlite_errorcode.
    return str(error).lower() == "database or disk is full"


def _reuse_wal_after_full_disk(db: TrackerDatabase) -> None:
    """Try to let the next tick write into log space this database already owns.

    SQLite checkpoints only after a commit that leaves about 1,000 pages in
    the log. On a full disk the log cannot grow, so that commit may never come
    and every later tick fails, although the log itself could be reused.
    """
    try:
        # PASSIVE never waits for another reader or writer.
        db.connect().execute("PRAGMA wal_checkpoint(PASSIVE)").fetchone()
    except sqlite3.Error:
        # The checkpoint can need space too. The failed tick is already
        # reported, committed rows stay in the log, and the next one retries.
        pass


def _daemon_with_owner(owner: ProcessOwner | None) -> None:
    daemon_pid = os.getpid()
    lock_file = _acquire_tracker_daemon_lock()
    if lock_file is None:
        return

    stop_event = None
    maintenance = None
    watchdog = None
    try:
        if owner is not None and not owner.is_alive():
            return
        if sys.platform == "win32":
            from app.windows_daemon_shutdown import WindowsDaemonStopEvent

            # Publish the process-generation event under the daemon lock and
            # before the PID record, including during database initialization.
            stop_event = WindowsDaemonStopEvent(DB_PATH)
        if owner is not None and not owner.is_alive():
            return
        _write_tracker_pid(daemon_pid)

        def capture_allowed() -> bool:
            return (owner is None or owner.is_alive()) and (
                stop_event is None or not stop_event.requested()
            ) and not tracking_pause_gate.pause_requested(DB_PATH)

        def wait_for_next_tick() -> bool:
            if stop_event is not None:
                # One native wait wakes for either cancellation source. Waiting
                # only on the app handle would delay an ordinary Stop by a tick.
                return (
                    stop_event.wait(SAMPLE_SECONDS)
                    if owner is None
                    else stop_event.wait(SAMPLE_SECONDS, owner=owner)
                )
            if owner is not None:
                return owner.wait_until_exit(SAMPLE_SECONDS)
            time.sleep(SAMPLE_SECONDS)
            return False

        startup_lock_reported = False
        while True:
            try:
                db = database(daemon_bootstrap=True)
                if isinstance(db.capture_timeline, CaptureTimeline):
                    db.capture_timeline = CaptureTimeline()
                db.set_meta("tracker_script_path", _current_script_path())
                fingerprint = _tracker_runtime_fingerprint()
                db.set_meta(TRACKER_RUNTIME_FINGERPRINT_META_KEY, fingerprint)
                # A grace window is meaningful only inside one uninterrupted daemon
                # run. Restarts and manual stop/start cycles begin fail-closed.
                db.set_meta(PASSIVE_AUDIO_LAST_SUPPORTED_AT_META_KEY, "")
                reset_foreground_audio_diagnostics(db, "daemon_started")
                if _frozen_macos():
                    if not capture_allowed():
                        return
                    try:
                        _publish_tracker_ready(daemon_pid, fingerprint)
                    except RuntimeError:
                        # The app can exit between the cancellation check and
                        # the native identity reads used to publish readiness.
                        if not capture_allowed():
                            return
                        raise
                break
            except sqlite3.OperationalError as exc:
                if not _is_sqlite_lock_error(exc):
                    raise
                # Initialization can contend with another local writer just
                # like a sampling tick. Keep the sole daemon alive and retry
                # on its existing cadence, without capturing before all startup
                # state is ready or crediting the wait as tracked activity.
                if not capture_allowed():
                    return
                if not startup_lock_reported:
                    # One uninterrupted startup-lock episode needs one remote
                    # report/flush; retain local evidence of every later retry.
                    startup_lock_reported = True
                    capture_tracker_exception(exc, {"phase": "daemon_database_startup"})
                print("tracker database startup locked; retrying:", file=sys.stderr)
                traceback.print_exc(file=sys.stderr)
                if wait_for_next_tick() or not capture_allowed():
                    return

        health = CaptureHealthPublisher(db.db_path) if isinstance(db, TrackerDatabase) else None
        if health is not None:
            db.capture_health = health
            health.publish()
        if owner is not None:
            watchdog = CaptureWatchdog(
                DB_PATH, capture_allowed, on_poll=health.note_stall if health is not None else None).start()
            db.capture_watchdog = watchdog
        last_capture_tick: float | None = None
        maintenance = DaemonMaintenance(DB_PATH, backfill_days=DEV_SIGNALS_BACKFILL_DAYS,
                                        max_files=DEV_SIGNALS_DAEMON_MAX_FILES)
        last_backup_check = time.time()
        # One wall-clock read per loop feeds both maintenance windows.
        last_dev_signals_ingest = last_backup_check

        while capture_allowed():
            backup_check_started_at = time.time()
            try:
                last_backup_check = _maybe_create_periodic_backup(
                    maintenance,
                    last_backup_check,
                    now_wall_seconds=backup_check_started_at,
                )
            except Exception as exc:
                # Maintenance must never suppress the primary capture loop,
                # even if an unexpected backup bug escapes the storage layer.
                last_backup_check = backup_check_started_at
                capture_tracker_exception(exc, {"phase": "database_periodic_backup"})
                print("tracker database periodic backup failed:", file=sys.stderr)
                traceback.print_exc(file=sys.stderr)
            if not capture_allowed():
                break
            try:
                last_dev_signals_ingest = _maybe_ingest_dev_signals(
                    maintenance,
                    last_dev_signals_ingest,
                    now_wall_seconds=backup_check_started_at,
                )
            except Exception as exc:
                # Reading another tool's session logs is best-effort. A parser
                # or permission failure must not interrupt capture.
                last_dev_signals_ingest = backup_check_started_at
                capture_tracker_exception(exc, {"phase": "dev_signals_periodic_ingest"})
                print("tracker dev signals periodic ingest failed:", file=sys.stderr)
                traceback.print_exc(file=sys.stderr)
            if not capture_allowed():
                break
            if health is not None:
                health.begin_tick()
                health.step = "prepare"
            try:
                last_capture_tick = _daemon_tick(db, last_capture_tick, capture_allowed=capture_allowed)
            except Exception as exc:
                # One failed tick (Apple Event failure, a locked database,
                # an unexpected snapshot shape, ...) must not kill tracking
                # until the next app relaunch; log it and keep sampling.
                # KeyboardInterrupt/SystemExit still propagate and stop the loop.
                if health is not None:
                    health.failed(exc)
                    health.step = "report"
                capture_tracker_exception(exc, {"phase": "daemon_tick"}, sqlite_repeat_frame=_DAEMON_TICK_CODE)
                print("tracker daemon tick failed:", file=sys.stderr)
                traceback.print_exc(file=sys.stderr)
                # Reset timing credit and prevent the next successful capture
                # from extending a stored interval across the unobserved gap.
                last_capture_tick = None
                if isinstance(db.capture_timeline, CaptureTimeline):
                    db.capture_timeline.pending_capture_boundary = True
                if _is_sqlite_full_error(exc):
                    _reuse_wal_after_full_disk(db)
            if health is not None:
                health.publish()
                health.step = "wait"
            if not capture_allowed() or wait_for_next_tick():
                break
            if health is not None:
                health.step = "maintenance"
        if tracking_pause_gate.pause_requested(DB_PATH):
            # A saved pause ends capture here even when Stop is late or fails.
            # Remove the little that may have landed after the pause began.
            cutoff = tracking_pause_gate.paused_at(DB_PATH)
            tracking_pause_gate.record(DB_PATH, "capture_stopped_for_pause", cutoff="read" if cutoff else "unreadable")
            if cutoff is not None:
                _discard_capture_after_pause(db, cutoff, "daemon")
    finally:
        try:
            if watchdog is not None:
                watchdog.close()
            if maintenance is not None:
                maintenance.close()
            _close_loaded_macos_capture()
            _close_loaded_windows_capture()
        finally:
            try:
                _remove_pid_record_if_owned(daemon_pid)
            finally:
                try:
                    if stop_event is not None:
                        stop_event.close()
                finally:
                    _release_tracker_daemon_lock(lock_file)


def _bounded_screen_recovery(payload: dict):
    """Internal pipe only. No renderer command and no arbitrary DB path."""
    from app.storage.bounded_history_store import canonical_request_uid, validate_window

    fields = {'operation', 'requestUid', 'start', 'end'}
    if not isinstance(payload, dict) or set(payload) not in (fields, fields | {'deliveryScope'}):
        raise ValueError('invalid_bounded_screen_recovery_request')
    uid = canonical_request_uid(payload['requestUid'])
    lower, upper = validate_window(payload['start'], payload['end'])
    operation = payload['operation']
    if operation not in ('prepare', 'inspect', 'cancel', 'commit', 'acknowledge'):
        raise ValueError('invalid_bounded_screen_recovery_request')
    from app.storage.bounded_sync_inbox import Scope
    scope = Scope(**payload['deliveryScope']) if 'deliveryScope' in payload else None
    if scope is not None and operation == 'cancel':
        raise ValueError('cannot_cancel_accepted_bounded_sync_cut')
    db = database()
    if operation in ('prepare', 'cancel'):
        db._transition_native_cut(uid, lower, upper, operation, delivery_scope=scope)
    elif operation == 'commit':
        with db._durable_native_cut():
            db._cut_bounded_history_local(lower.isoformat(), upper.isoformat(), request_uid=uid,
                                         require_prepared=True, delivery_scope=scope)
    elif operation == 'acknowledge':
        with db._durable_native_cut():
            result = db._inspect_bounded_history_screens(uid, lower, upper, delivery_scope=scope)
            if result['state'] in ('committed', 'acknowledged') and not db._ack_bounded_history_screens(
                uid, delivery_scope=scope, bounds=(lower, upper),
            ):
                raise ValueError('bounded_screen_recovery_receipt_changed')
    result = db._inspect_bounded_history_screens(uid, lower, upper, delivery_scope=scope)
    return response(True, data=result)


def _bounded_sync_checkpoint(payload: dict):
    """Private tracker messages from the trusted native sync coordinator."""
    from app.storage import bounded_sync_inbox

    operation = payload['operation']
    scope = bounded_sync_inbox.Scope(**payload['scope'])
    db = database()
    db.require_named_request_file()
    with db.connect() as conn:
        conn.execute('BEGIN IMMEDIATE')
        if operation == 'load':
            cut_cursor, _ = bounded_sync_inbox.load(conn, scope)
            result = {'cutCursor': cut_cursor}
        elif operation == 'stage-cut':
            cut = bounded_sync_inbox.Delivery(**payload['delivery'])
            bounded_sync_inbox.stage(conn, scope, payload['expected'], cut)
            result = {'receiptUid': bounded_sync_inbox.receipt_uid(scope, cut.uid)}
        elif operation == 'finish-cut':
            result = {'cursor': bounded_sync_inbox.finish(conn, scope, payload['uid'])}
        else:
            raise ValueError('invalid_bounded_sync_checkpoint_request')
        db.require_named_request_file()
    return response(True, data=result)


def _dispatch(request: dict):
    command = request["command"]
    payload = request.get("payload", {})
    if command == 'bounded_sync_checkpoint':
        if request.get('screenContextDeletionEffects') is not True:
            raise ValueError('invalid_bounded_sync_checkpoint_request')
        return _bounded_sync_checkpoint(payload)
    if command == 'bounded_screen_recovery':
        if request.get('screenContextDeletionEffects') is not True:
            raise ValueError('invalid_bounded_screen_recovery_request')
        return _bounded_screen_recovery(payload)
    handler = COMMANDS[command]
    if "screenContextDeletionEffects" in request:
        if (request["screenContextDeletionEffects"] is not True
                or command not in {"delete_activity_segments", "delete_history_range",
                                   "delete_excluded_app_history", "apply_synced_deletions"}):
            raise ValueError("invalid_screen_activity_deletion_request")
        with collect_deletion_effects() as effects:
            envelope = handler(payload)
            # Native-only outer envelope: ordinary data/command contracts stay
            # unchanged, and Rust consumes this before returning data to UI.
            if envelope.get("ok"):
                return {**envelope, "screenContextDeletionEffects": effects.wire()}
            return envelope
    return handler(payload)


def _private_screen_deletion_request(request) -> bool:
    return isinstance(request, dict) and "screenContextDeletionEffects" in request


def _safe_request_command(request: dict | None) -> str:
    if not request:
        return "unknown"
    command = request.get("command")
    return command if isinstance(command, str) else "unknown"


SERVE_RESPONSE_UNAVAILABLE = "tracker_response_unavailable"


def _timeline_response_parts(envelope: dict, data: EncodedTimeline) -> tuple[str, ...]:
    header = {key: value for key, value in envelope.items() if key != "data"}
    return (json.dumps(header)[:-1], ', "data": ', *data.parts, '}')


def _prepare_response(envelope: dict, *, command: str | None) -> str | tuple[str, ...]:
    data = envelope.get("data")
    if isinstance(data, EncodedTimeline) and isinstance(data.body, tuple) and command != "get_dashboard_week_timeline":
        # Finish all SQLite reads, validation and serialization before writing
        # anything. Parts form the same single line without a whole-body copy.
        return _timeline_response_parts(envelope, data)
    return _encode_response(envelope, command=command)


def _encode_response(envelope: dict, *, command: str | None = None) -> str:
    data = envelope.get("data")
    if isinstance(data, EncodedTimeline):
        if command == "get_dashboard_week_timeline":
            # Keep the compact envelope (including its key order and id),
            # allocating only once for the final response.
            prefix, _, suffix = json.dumps({**envelope, "data": None}, separators=(",", ":")).partition('"data":null')
            return "".join((prefix, '"data":', data.json, suffix))
        return "".join(_timeline_response_parts(envelope, data))
    if command == "get_dashboard_week_timeline":
        # These responses can cross the native pipe and webview with tens of
        # thousands of rows. Keep the same JSON values with fewer bytes.
        return json.dumps(envelope, separators=(",", ":"))
    return json.dumps(envelope)


def _response_shape(envelope) -> dict:
    """Describe a response by type and item count only, never by content."""
    data = envelope.get("data") if isinstance(envelope, dict) else None
    items = data.count if isinstance(data, EncodedTimeline) else (
        len(data) if isinstance(data, (list, dict, str)) else None
    )
    return {"response_data_type": type(data).__name__, "response_items": items}


def handle_request(raw_request: str):
    request = None
    try:
        request = json.loads(raw_request)
        # One-shot status reads have their own short native deadline.
        if _safe_request_command(request) != "get_status":
            _wait_for_pending_mac_start(_safe_request_command(request))
        serialized = _prepare_response(_dispatch(request), command=_safe_request_command(request))
    except Exception as exc:
        if _private_screen_deletion_request(request):
            serialized = json.dumps(response(False, error="screen_activity_deletion_unavailable"))
        else:
            capture_tracker_exception(exc, {
                "phase": "request", "command": _safe_request_command(request), **_process_check_clue(exc),
            })
            serialized = json.dumps(response(False, error=str(exc)))
    # A completed command is not a failed command when its caller disconnects.
    # Use the same response-write boundary as the persistent server, including
    # flushing buffered short responses before Python's shutdown flush.
    _write_response_line(serialized)


def serve():
    """Persistent request server (one JSON request per stdin line, one JSON
    response per stdout line).

    Keeps the interpreter warm and modules imported so each query avoids the
    ~200-400ms cold-start cost of spawning a fresh ``python main.py`` process.
    Errors are returned per request and never break the loop; EOF on stdin
    (parent process exit / closed pipe) ends the loop cleanly, as does a
    host that closes its response pipe.
    """
    # The Rust host writes UTF-8 JSON lines. Windows otherwise decodes a piped
    # stdin with the ANSI code page (cp949 on Korean Windows), which turns every
    # non-ASCII request field into lone surrogates that SQLite then rejects.
    # "replace" keeps one malformed byte from raising outside the per-request
    # handler and ending the serve loop.
    reconfigure = getattr(sys.stdin, "reconfigure", None)
    if callable(reconfigure):
        reconfigure(encoding="utf-8", errors="replace")
    # Responses are already ASCII-escaped JSON. UTF-8 preserves their wire
    # bytes and lets Python reuse the ASCII buffer instead of allocating a
    # full-size copy to encode it in the Windows ANSI code page.
    reconfigure_output = getattr(sys.stdout, "reconfigure", None)
    if callable(reconfigure_output):
        reconfigure_output(encoding="utf-8")
    global _PS_FAILURE
    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        request_id = None
        request = None
        _PS_FAILURE = None
        try:
            request = json.loads(line)
            request_id = request.get("id")
            _wait_for_pending_mac_start(_safe_request_command(request))
            envelope = _dispatch(request)
        except Exception as exc:  # never let a single bad request kill the server
            _release_readonly_serve_handle(exc)
            if _private_screen_deletion_request(request):
                envelope = response(False, error="screen_activity_deletion_unavailable")
            else:
                capture_tracker_exception(exc, {
                    "phase": "serve", "command": _safe_request_command(request), **_process_check_clue(exc),
                })
                envelope = response(False, error=str(exc))
        if request_id is not None:
            envelope = {**envelope, "id": request_id}
        try:
            serialized = _prepare_response(envelope, command=_safe_request_command(request))
        except (MemoryError, TypeError, ValueError, RecursionError) as exc:
            shape = _response_shape(envelope)
            # Clear both our reference and completed encoder frames before
            # telemetry/fallback allocate again. Keep the traceback locations.
            envelope = None
            traceback.clear_frames(exc.__traceback__)
            private_deletion = _private_screen_deletion_request(request)
            if not private_deletion:
                capture_tracker_exception(
                    exc, {"phase": "serve_response", "command": _safe_request_command(request), **shape}
                )
            fallback = response(False, error=(
                "screen_activity_deletion_unavailable" if private_deletion else SERVE_RESPONSE_UNAVAILABLE
            ))
            if request_id is not None:
                fallback = {**fallback, "id": request_id}
            serialized = json.dumps(fallback)
        envelope = None
        if not _write_response_line(serialized):
            # There is no reader for this response. Stop before dispatching any
            # more requests; a completed mutation must never be replayed here.
            return
        # Do not keep a flushed response alive while building the next one.
        del serialized


def _write_response_line(serialized: str | tuple[str, ...]) -> bool:
    try:
        if isinstance(serialized, str):
            sys.stdout.write(serialized)
        else:
            for part in serialized:
                sys.stdout.write(part)
        sys.stdout.write("\n")
        sys.stdout.flush()
    except OSError as exc:
        if not _is_closed_serve_pipe(exc):
            raise
        _detach_closed_stdout()
        return False
    return True


def _is_closed_serve_pipe(error: OSError) -> bool:
    if isinstance(error, BrokenPipeError):
        return True
    # The Windows CRT can report a disconnected output pipe as EINVAL rather than
    # BrokenPipeError. Only accept that error at the response-write boundary,
    # on Windows, with stdout confirmed to be a pipe (not a file or console).
    if sys.platform != "win32" or error.errno != errno.EINVAL:
        return False
    try:
        return stat.S_ISFIFO(os.fstat(sys.stdout.fileno()).st_mode)
    except (OSError, ValueError, AttributeError):
        return False


def _detach_closed_stdout() -> None:
    """Prevent Python's exit-time flush from retrying the disconnected pipe."""
    try:
        stdout_fd = sys.stdout.fileno()
        devnull = os.open(os.devnull, os.O_WRONLY)
        try:
            os.dup2(devnull, stdout_fd)
        finally:
            os.close(devnull)
    except (OSError, ValueError, AttributeError):
        # A replaced/closed stream may not expose a usable file descriptor.
        pass


def _is_public_cli_invocation(arguments: list[str]) -> bool:
    if "--request-json" in arguments:
        return False
    legacy_options_with_values = {"--db", "--request-json", "--smoke-id"}
    legacy_modes = {"request", "daemon", "serve", SENTRY_SMOKE_MODE, SENTRY_SDK_CHECK_MODE}
    index = 0
    while index < len(arguments):
        argument = arguments[index]
        if argument in legacy_options_with_values:
            index += 2
            continue
        if any(argument.startswith(f"{option}=") for option in legacy_options_with_values):
            index += 1
            continue
        if argument.startswith("-"):
            index += 1
            continue
        return argument not in legacy_modes
    return True


def main():
    # Native framing bypasses CLI output, telemetry and database initialization.
    if (len(sys.argv) == 3 and sys.argv[1] == "browser-context-host") or (len(sys.argv) == 2 and sys.argv[1].startswith("chrome-extension://")):
        from app.tracker.browser_content_host import run_native_host
        raise SystemExit(run_native_host(sys.argv[-1]))

    user_cli_args = sys.argv[1:]
    if _is_public_cli_invocation(user_cli_args):
        from app.cli import run_cli

        raise SystemExit(run_cli(user_cli_args))

    parser = argparse.ArgumentParser()
    parser.add_argument("mode", nargs="?", default="request")
    parser.add_argument("--request-json", dest="request_json")
    parser.add_argument("--db", dest="db_path")
    parser.add_argument("--smoke-id", dest="smoke_id")
    args = parser.parse_args()

    if args.smoke_id is not None and args.mode != SENTRY_SMOKE_MODE:
        parser.error("--smoke-id is only valid with sentry-smoke-test mode")

    global DB_PATH, _BOUND_MACOS_SERVE_PS
    if args.db_path:
        DB_PATH = Path(args.db_path)

    if args.mode == SENTRY_SDK_CHECK_MODE:
        result = sentry_sdk_check()
        print(json.dumps(result))
        if not result["ok"]:
            raise SystemExit(1)
        return

    sentry_initialized = init_tracker_sentry(
        args.mode, defer_sdk_import=args.mode == "request", database_path=DB_PATH,
    )

    if args.mode == SENTRY_SMOKE_MODE:
        result = sentry_smoke_test(args.smoke_id, sentry_initialized)
        print(json.dumps(result))
        if not result["ok"]:
            raise SystemExit(1)
        return

    if args.mode == "daemon":
        daemon()
        return

    if args.mode == "serve":
        _BOUND_MACOS_SERVE_PS = sys.platform == "darwin"
        try:
            serve()
        finally:
            _BOUND_MACOS_SERVE_PS = False
        return

    if args.request_json:
        handle_request(args.request_json)
        return

    print(json.dumps(response(False, error="No request provided")))


if __name__ == "__main__":
    main()
