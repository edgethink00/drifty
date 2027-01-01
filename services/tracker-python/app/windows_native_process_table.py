"""Windows process command lines read through the kernel, without WMI.

A WMI query starts a script host and waits for the WMI service. On an idle
desktop that costs about a second; with every core busy it can cost several,
and one tracker start needs up to three fresh snapshots. The kernel answers
the same question in milliseconds.

``None`` means the answer is unknown and the caller must ask WMI instead. A
process this account may not open is left out, as WMI reports no command line
for it either.
"""

from __future__ import annotations

import ctypes
from contextlib import contextmanager
from ctypes import wintypes as W
from typing import Final

__all__ = ["native_process_table"]

_TH32CS_SNAPPROCESS: Final = 0x2
_INVALID_HANDLE: Final = ctypes.c_void_p(-1).value
_PROCESS_QUERY_LIMITED_INFORMATION: Final = 0x1000
_STILL_ACTIVE: Final = 259
_ERROR_ACCESS_DENIED: Final = 5
_ERROR_NO_MORE_FILES: Final = 18
_ERROR_INVALID_PARAMETER: Final = 87
# Available since Windows 8.1. Needs only limited query access.
_PROCESS_COMMAND_LINE_INFORMATION: Final = 60
_STATUS_INFO_LENGTH_MISMATCH: Final = 0xC0000004
_MAX_COMMAND_BYTES: Final = 1 << 17


class _ProcessEntry(ctypes.Structure):
    _fields_ = [
        ("dwSize", W.DWORD), ("cntUsage", W.DWORD), ("th32ProcessID", W.DWORD),
        ("th32DefaultHeapID", ctypes.c_size_t), ("th32ModuleID", W.DWORD),
        ("cntThreads", W.DWORD), ("th32ParentProcessID", W.DWORD),
        ("pcPriClassBase", W.LONG), ("dwFlags", W.DWORD), ("szExeFile", W.WCHAR * 260),
    ]


class _UnicodeString(ctypes.Structure):
    _fields_ = [("Length", W.USHORT), ("MaximumLength", W.USHORT), ("Buffer", ctypes.c_void_p)]


class _Unreadable(Exception):
    """A live process whose command line could not be read."""


class _NativeApi:
    def __init__(self) -> None:
        self.k = k = ctypes.WinDLL("kernel32", use_last_error=True)
        self.query = ctypes.WinDLL("ntdll").NtQueryInformationProcess
        k.CreateToolhelp32Snapshot.argtypes = [W.DWORD, W.DWORD]
        k.CreateToolhelp32Snapshot.restype = W.HANDLE
        for step in (k.Process32FirstW, k.Process32NextW):
            step.argtypes = [W.HANDLE, ctypes.POINTER(_ProcessEntry)]
            step.restype = W.BOOL
        k.OpenProcess.argtypes = [W.DWORD, W.BOOL, W.DWORD]
        k.OpenProcess.restype = W.HANDLE
        k.GetExitCodeProcess.argtypes = [W.HANDLE, ctypes.POINTER(W.DWORD)]
        k.GetExitCodeProcess.restype = W.BOOL
        k.CloseHandle.argtypes = [W.HANDLE]
        k.CloseHandle.restype = W.BOOL
        self.query.argtypes = [W.HANDLE, ctypes.c_int, ctypes.c_void_p, W.ULONG, ctypes.POINTER(W.ULONG)]
        self.query.restype = ctypes.c_long

    def processes(self) -> list[tuple[int, str]]:
        """Every running pid with its executable name; raises if incomplete."""
        snapshot = self.k.CreateToolhelp32Snapshot(_TH32CS_SNAPPROCESS, 0)
        if not snapshot or snapshot == _INVALID_HANDLE:
            raise ctypes.WinError(ctypes.get_last_error())
        try:
            entry = _ProcessEntry()
            entry.dwSize = ctypes.sizeof(entry)
            found = []
            more = self.k.Process32FirstW(snapshot, ctypes.byref(entry))
            while more:
                found.append((entry.th32ProcessID, entry.szExeFile))
                more = self.k.Process32NextW(snapshot, ctypes.byref(entry))
            if ctypes.get_last_error() != _ERROR_NO_MORE_FILES or not found:
                raise ctypes.WinError(ctypes.get_last_error())
            return found
        finally:
            self.k.CloseHandle(snapshot)

    @contextmanager
    def _open(self, pid: int):
        handle = self.k.OpenProcess(_PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
        if not handle:
            if ctypes.get_last_error() not in (_ERROR_ACCESS_DENIED, _ERROR_INVALID_PARAMETER):
                raise _Unreadable
            yield None  # Another account's process, or already gone.
            return
        try:
            yield handle
        finally:
            self.k.CloseHandle(handle)

    def command(self, pid: int) -> str | None:
        """The command line, or ``None`` when no readable process has this pid."""
        with self._open(pid) as handle:
            if handle is None:
                return None
            command = self._read_command(handle)
            if command:
                return command
            # A handle, including the one kept for a launched daemon, keeps an
            # exited process listed after its command line is gone.
            exit_code = W.DWORD()
            if self.k.GetExitCodeProcess(handle, ctypes.byref(exit_code)) and exit_code.value != _STILL_ACTIVE:
                return None
            raise _Unreadable

    def _read_command(self, handle) -> str | None:
        size = W.ULONG(2048)
        for _ in range(3):
            buffer = ctypes.create_string_buffer(size.value)
            status = self.query(
                handle, _PROCESS_COMMAND_LINE_INFORMATION, buffer, size.value, ctypes.byref(size)
            ) & 0xFFFFFFFF
            if status == _STATUS_INFO_LENGTH_MISMATCH and len(buffer) < size.value <= _MAX_COMMAND_BYTES:
                continue
            if status != 0:
                return None
            value = _UnicodeString.from_buffer(buffer)
            if not value.Buffer or not value.Length:
                return None
            # WMI also ends the text at an embedded NUL.
            return ctypes.wstring_at(value.Buffer, value.Length // 2).partition("\0")[0].strip()
        return None


def _may_be_tracker(executable: str) -> bool:
    # The only executables a daemon command can start with; see
    # ``_tracker_runtime_from_prefix`` in app.main.
    name = executable.casefold()
    return "python" in name or name.startswith("drifty-tracker")


def native_process_table(*, pid: int | None = None) -> dict[int, str] | None:
    """Command lines for every process, or only ``pid``; ``None`` if unknown."""
    try:
        api = _NativeApi()
        if pid is not None:
            command = api.command(pid)
            return {pid: command} if command else {}
        table: dict[int, str] = {}
        for found, executable in api.processes():
            try:
                command = api.command(found)
            except _Unreadable:
                # System processes have no readable command line. Missing a
                # possible daemon would let a second one start beside it.
                if _may_be_tracker(executable):
                    return None
                continue
            if command:
                table[found] = command
        return table
    except Exception:
        return None
