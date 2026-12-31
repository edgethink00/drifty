"""Windows process-table snapshot for tracker daemon reconciliation.

``app.main`` identifies its own daemons by *command line*, not by executable
name: two daemons only conflict when they point at the same ``--db`` path, and
a frozen sidecar and a source checkout must be told apart by their runtime
path. The Unix implementation gets that from ``ps -axww -o command=``.

Windows has no ``ps``, and the Toolhelp32 snapshot used elsewhere in this port
exposes only the executable name. Full command lines live in the process
environment block. This module asks the kernel for them first, and falls back
to `Win32_Process.CommandLine` through CIM/WMI, which is present on every
supported Windows install but takes a second or more per query. Neither needs
a third-party package, keeping the tracker stdlib-only.

Failure is reported as ``None`` rather than an empty table. The caller treats
an empty table as "no daemon is running" and would happily start a second one;
an unreadable table must never look like an empty one.
"""

from __future__ import annotations

import json
import os
import subprocess
import tempfile
import time
from pathlib import Path

__all__ = ["windows_process_table", "windows_process_command"]

# CIM is the supported successor to the removed `wmic` utility. Selecting only
# ProcessId/CommandLine keeps the payload small on a busy desktop.
# Windows PowerShell otherwise uses its console code page when writing to the pipe.
_POWERSHELL_QUERY = (
    "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); "
    "Get-CimInstance Win32_Process | "
    "Select-Object ProcessId,CommandLine | "
    "ConvertTo-Json -Compress -Depth 2"
)
_QUERY_TIMEOUT_SECONDS = 20

# Windows PowerShell's managed startup can take over six seconds when our x64
# sidecar runs under ARM emulation, exceeding Stop's three-second inspection
# budget. The native script host queries the same WMI fields without that
# startup cost. Keep PowerShell as a fallback for hosts that disable WSH.
# Serialize explicitly: legacy JScript does not provide JSON.stringify.
_SCRIPT_HOST_QUERY = r'''
function quoted(value) {
    var text = String(value), result = '"';
    for (var i = 0; i < text.length; i++) {
        var ch = text.charAt(i), code = text.charCodeAt(i);
        if (ch === '"' || ch === '\\') result += '\\' + ch;
        else if (code < 32) result += '\\u' + ('0000' + code.toString(16)).slice(-4);
        else result += ch;
    }
    return result + '"';
}
var service = GetObject('winmgmts:{impersonationLevel=impersonate}!\\\\.\\root\\cimv2');
var query = 'SELECT ProcessId,CommandLine FROM Win32_Process';
if (WScript.Arguments.length === 1)
    query += ' WHERE ProcessId = ' + WScript.Arguments(0);
var cursor = new Enumerator(service.ExecQuery(query, 'WQL', 48));
var rows = [];
for (; !cursor.atEnd(); cursor.moveNext()) {
    var item = cursor.item(), pid = Number(item.ProcessId), command = item.CommandLine;
    rows.push('{"ProcessId":' + pid + ',"CommandLine":' +
        (command == null ? 'null' : quoted(command)) + '}');
}
WScript.StdOut.Write('[' + rows.join(',') + ']');
'''

# The fallback CIM snapshot costs ~480ms on the Phase 1 test host, and that is
# PowerShell start-up rather than the query: an equivalent WQL projection
# measured the same. Lifecycle operations read the table more than once by
# design (inspect, act, then confirm the result), and `is_running` sits behind
# `get_status`, which the UI polls. Without a cache a single start_tracking
# call would spend about two seconds shelling out.
#
# The window is deliberately shorter than any interval over which a daemon
# could start or exit and matter: reads inside one lifecycle operation share a
# snapshot, anything later re-queries. Callers that must observe a change they
# just caused invalidate explicitly.
_CACHE_TTL_SECONDS = 0.75
_cached_table: dict | None = None
_cached_at: float = 0.0


def invalidate_process_table_cache() -> None:
    """Drop the cached snapshot before observing a change we just made."""
    global _cached_table, _cached_at
    _cached_table = None
    _cached_at = 0.0


def windows_process_table(*, deadline: float | None = None) -> dict | None:
    """Read commands within an optional monotonic Stop deadline.

    Generic callers keep the existing query timeout. An expired Stop budget is
    an unreadable snapshot, never evidence that no daemon is running.
    """
    global _cached_table, _cached_at
    now = time.monotonic()
    query_deadline = now + _QUERY_TIMEOUT_SECONDS
    if deadline is not None:
        query_deadline = min(query_deadline, deadline)
    if query_deadline <= now:
        return None
    if _cached_table is not None and now - _cached_at < _CACHE_TTL_SECONDS:
        return dict(_cached_table)

    processes = _native_process_table()
    if processes is None:
        processes = _script_host_process_table(query_deadline)
    if processes is None:
        processes = _powershell_process_table(query_deadline)
    completed_at = time.monotonic()
    if processes is None or completed_at >= query_deadline:
        return None
    _cached_table = processes
    _cached_at = completed_at
    return dict(processes)


def _native_process_table(*, pid: int | None = None) -> dict | None:
    from app.windows_native_process_table import native_process_table

    return native_process_table(pid=pid)


def _script_host_process_table(deadline: float, *, pid: int | None = None) -> dict | None:
    try:
        # A private temporary directory prevents a shared, predictable script
        # path. Only static query code is written; command lines stay in memory.
        with tempfile.TemporaryDirectory(prefix="drifty-process-query-") as directory:
            script = Path(directory) / "query.js"
            script.write_text(_SCRIPT_HOST_QUERY, encoding="ascii")
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                return None
            host = Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32" / "cscript.exe"
            result = subprocess.run(
                [str(host), "//Nologo", "//U", "//B", str(script)]
                + ([str(pid)] if pid is not None else []),
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                timeout=remaining,
                check=False,
                creationflags=_no_window_flag(),
            )
            return _parse_process_table(result, encoding="utf-16le")
    except Exception:
        return None


def _powershell_process_table(deadline: float, *, pid: int | None = None) -> dict | None:
    remaining = deadline - time.monotonic()
    if remaining <= 0:
        return None
    try:
        result = subprocess.run(
            [
                "powershell",
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                _POWERSHELL_QUERY if pid is None else _POWERSHELL_QUERY.replace(
                    "Get-CimInstance Win32_Process",
                    f"Get-CimInstance Win32_Process -Filter 'ProcessId = {pid}'",
                ),
            ],
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            timeout=remaining,
            check=False,
            creationflags=_no_window_flag(),
        )
    except Exception:
        return None
    return _parse_process_table(result, encoding="utf-8")


def _parse_process_table(result: subprocess.CompletedProcess, *, encoding: str) -> dict | None:
    if result.returncode != 0:
        return None

    try:
        # Decode outside the pipe reader and reject damaged paths rather than
        # treating them as evidence that an existing daemon belongs to another DB.
        payload = json.loads(result.stdout.decode(encoding).lstrip("\ufeff"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        return None
    # A single process serializes as an object rather than a list.
    if isinstance(payload, dict):
        payload = [payload]
    if not isinstance(payload, list):
        return None

    processes: dict = {}
    for row in payload:
        if not isinstance(row, dict):
            continue
        pid = row.get("ProcessId")
        command = row.get("CommandLine")
        # System processes report a null command line; they are never tracker
        # daemons, and dropping them keeps the table shaped like the Unix one.
        if isinstance(pid, int) and isinstance(command, str) and command.strip():
            processes[pid] = command.strip()
    return processes


def _no_window_flag() -> int:
    """CREATE_NO_WINDOW, so reconciliation never flashes a console window."""
    return getattr(subprocess, "CREATE_NO_WINDOW", 0)


def windows_process_command(pid: int, *, deadline: float | None = None) -> str | None:
    """The command line for one pid, or ``None`` when it cannot be read.

    Reuse a current full snapshot, otherwise query just this PID. Mandatory
    fresh Stop checks must not enumerate every process on a busy desktop.
    Never publish a partial result as the global discovery snapshot.
    """
    # Only an integer PID is admitted to the WQL filter and script argument.
    if type(pid) is not int or pid <= 0:
        return None
    now = time.monotonic()
    query_deadline = now + _QUERY_TIMEOUT_SECONDS
    if deadline is not None:
        query_deadline = min(query_deadline, deadline)
    if query_deadline <= now:
        return None
    if _cached_table is not None and now - _cached_at < _CACHE_TTL_SECONDS:
        return _cached_table.get(pid)
    processes = _native_process_table(pid=pid)
    if processes is None:
        processes = _script_host_process_table(query_deadline, pid=pid)
    if processes is None:
        processes = _powershell_process_table(query_deadline, pid=pid)
    if processes is None or time.monotonic() >= query_deadline:
        return None
    return processes.get(pid)
