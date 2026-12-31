"""Numbers Windows can still tell after a storage read or allocation failed.

Read only while reporting an error. Returns sizes and Windows error numbers,
never a path, a name or file contents.
"""
from __future__ import annotations

import ctypes
import threading
import time
from ctypes import wintypes
from pathlib import Path

_MIB = 1024 * 1024
_READ_BYTES = 256 * 1024
_READ_SECONDS = 1.0
_PROBE_SECONDS = 2.5
_GENERIC_READ = 0x80000000
_SHARE_ALL = 0x7  # read, write and delete: never block SQLite or a file move
_OPEN_EXISTING = 3
_INVALID_HANDLE = ctypes.c_void_p(-1).value


class _MemoryStatus(ctypes.Structure):
    _fields_ = [("length", wintypes.DWORD), ("load", wintypes.DWORD)] + [
        (name, ctypes.c_uint64) for name in (
            "total_physical", "available_physical", "commit_limit", "available_commit",
            "total_virtual", "available_virtual", "available_extended")]


class _ProcessMemory(ctypes.Structure):
    _fields_ = [("length", wintypes.DWORD), ("page_faults", wintypes.DWORD)] + [
        (name, ctypes.c_size_t) for name in (
            "peak_working_set", "working_set", "peak_paged_pool", "paged_pool",
            "peak_nonpaged_pool", "nonpaged_pool", "commit", "peak_commit", "private")]


def _kernel32():
    return ctypes.WinDLL("kernel32", use_last_error=True)


def memory_context() -> dict[str, int]:
    kernel32 = _kernel32()
    context = {}
    status = _MemoryStatus(length=ctypes.sizeof(_MemoryStatus))
    if kernel32.GlobalMemoryStatusEx(ctypes.byref(status)):
        context["memory_free_mib"] = status.available_physical // _MIB
        context["memory_commit_free_mib"] = status.available_commit // _MIB
    process = _ProcessMemory(length=ctypes.sizeof(_ProcessMemory))
    kernel32.GetCurrentProcess.restype = wintypes.HANDLE
    kernel32.K32GetProcessMemoryInfo.argtypes = (wintypes.HANDLE, ctypes.c_void_p, wintypes.DWORD)
    if kernel32.K32GetProcessMemoryInfo(
            kernel32.GetCurrentProcess(), ctypes.byref(process), ctypes.sizeof(process)):
        context["memory_process_mib"] = process.private // _MIB
        context["memory_process_peak_mib"] = process.peak_commit // _MIB
    return context


def _read_again(kernel32, path: str) -> tuple[int, int]:
    """The first Windows error reading the file again (0: none) and bytes read.

    Stops at the first error, or between reads once the time is used up.
    """
    handle = kernel32.CreateFileW(path, _GENERIC_READ, _SHARE_ALL, None, _OPEN_EXISTING, 0, None)
    if handle == _INVALID_HANDLE:
        return ctypes.get_last_error(), 0
    total = 0
    try:
        buffer = ctypes.create_string_buffer(_READ_BYTES)
        read = wintypes.DWORD()
        expires = time.monotonic() + _READ_SECONDS
        while time.monotonic() < expires:
            if not kernel32.ReadFile(handle, buffer, _READ_BYTES, ctypes.byref(read), None):
                return ctypes.get_last_error(), total
            if not read.value:
                break
            total += read.value
        return 0, total
    finally:
        kernel32.CloseHandle(handle)


def unreadable_file_context(database_path: Path) -> dict[str, int]:
    """Read again what SQLite could not, because it keeps the number to itself.

    This is the state just after the failure: 0 means that much reads again.
    Windows only: closing a second handle there does not drop SQLite's locks.
    A failing disk can hold one read for a long time, so the caller waits only
    briefly and reports what is known by then.
    """
    context: dict[str, int] = {}

    def probe() -> None:
        for name, suffix in (("db", ""), ("wal", "-wal")):
            error, size = _read_again(kernel32, str(database_path) + suffix)
            context[f"windows_{name}_read_error"] = error
            context[f"windows_{name}_read_mib"] = (size + _MIB - 1) // _MIB

    kernel32 = _kernel32()
    kernel32.CreateFileW.argtypes = (wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, ctypes.c_void_p,
                                     wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE)
    kernel32.CreateFileW.restype = ctypes.c_void_p
    kernel32.ReadFile.argtypes = (ctypes.c_void_p, ctypes.c_void_p, wintypes.DWORD, ctypes.c_void_p, ctypes.c_void_p)
    kernel32.CloseHandle.argtypes = (ctypes.c_void_p,)
    thread = threading.Thread(target=probe, name="storage-failure-probe", daemon=True)
    thread.start()
    thread.join(_PROBE_SECONDS)
    known = dict(context)
    if thread.is_alive():
        known["windows_read_unfinished"] = True
    return known
