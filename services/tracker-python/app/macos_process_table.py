"""Mac process command lines read from the kernel, without starting ps(1).

Right after a restart or under heavy load a new ps can take longer than a
request may wait, and even a killed one can take seconds to go away. The kernel
calls below are the ones ps makes itself, minus the new process.

``None`` means the answer is unknown and the caller must ask ps instead. ps is
set-uid root, so it can also read other accounts' processes, which these calls
cannot.

ABI source: macOS SDK sys/sysctl.h (kinfo_proc, KERN_PROC, KERN_PROCARGS2) and
sys/proc.h (SZOMB). The native test compares the offsets with compiled headers.
"""

from __future__ import annotations

import ctypes
import errno
import os
import sys
import time
from typing import Final, NamedTuple

__all__ = ["macos_process_command", "macos_process_is_zombie", "macos_process_table"]

_CTL_KERN: Final = 1
_KERN_PROC: Final = 14
_KERN_PROC_ALL: Final = 0
_KERN_PROC_PID: Final = 1
_KERN_PROCARGS2: Final = 49
_ARG_MAX: Final = 1 << 20
_SZOMB: Final = 5
_KINFO_SIZE: Final = 648
_STAT_OFFSET: Final = 36
_PID_OFFSET: Final = 40
_COMM_OFFSET: Final = 243
_COMM_SIZE: Final = 17
_UID_OFFSET: Final = 420
# A process replacing its image or exiting is unreadable for a moment.
_TRANSIENT_RETRIES: Final = 10
_TRANSIENT_WAIT_SECONDS: Final = 0.005


class _Process(NamedTuple):
    pid: int
    zombie: bool
    uid: int
    name: str


class _Unknown(Exception):
    """The kernel did not give an answer that can be relied on."""


class _Kernel:
    def __init__(self) -> None:
        self._sysctl = ctypes.CDLL(None, use_errno=True).sysctl
        self._sysctl.argtypes = (
            ctypes.POINTER(ctypes.c_int), ctypes.c_uint, ctypes.c_void_p,
            ctypes.POINTER(ctypes.c_size_t), ctypes.c_void_p, ctypes.c_size_t,
        )
        self._sysctl.restype = ctypes.c_int
        self._arguments = ctypes.create_string_buffer(_ARG_MAX)

    def _read(self, query: tuple[int, ...], buffer, capacity: int) -> int:
        size = ctypes.c_size_t(capacity)
        ctypes.set_errno(0)
        if self._sysctl((ctypes.c_int * len(query))(*query), len(query), buffer, ctypes.byref(size), None, 0):
            raise OSError(ctypes.get_errno() or errno.EIO, "sysctl")
        return size.value

    def _records(self, *query: int) -> list[_Process]:
        for _ in range(3):
            # The size-only answer already has headroom; double it for bursts.
            capacity = max(self._read((_CTL_KERN, _KERN_PROC, *query), None, 0), _KINFO_SIZE) * 2
            buffer = ctypes.create_string_buffer(capacity)
            try:
                data = ctypes.string_at(buffer, self._read((_CTL_KERN, _KERN_PROC, *query), buffer, capacity))
            except OSError as error:
                if error.errno == errno.ENOMEM:
                    continue
                raise
            if len(data) % _KINFO_SIZE:
                raise _Unknown
            return [self._record(data[start:start + _KINFO_SIZE]) for start in range(0, len(data), _KINFO_SIZE)]
        raise _Unknown

    @staticmethod
    def _record(data: bytes) -> _Process:
        def number(offset: int) -> int:
            return int.from_bytes(data[offset:offset + 4], sys.byteorder)

        name = data[_COMM_OFFSET:_COMM_OFFSET + _COMM_SIZE].partition(b"\0")[0]
        return _Process(number(_PID_OFFSET), data[_STAT_OFFSET] == _SZOMB, number(_UID_OFFSET), os.fsdecode(name))

    def processes(self) -> list[_Process]:
        found = self._records(_KERN_PROC_ALL)
        # An incomplete or misread list must not look like a missing daemon.
        if not any(process.pid == os.getpid() and process.uid == os.geteuid() for process in found):
            raise _Unknown
        return found

    def process(self, pid: int) -> _Process | None:
        return next((process for process in self._records(_KERN_PROC_PID, pid) if process.pid == pid), None)

    def command(self, pid: int) -> str | None:
        """The arguments joined as ps prints them, or ``None`` if unreadable."""
        try:
            size = self._read((_CTL_KERN, _KERN_PROCARGS2, pid), self._arguments, _ARG_MAX)
        except OSError:
            return None
        if not 4 < size < _ARG_MAX:
            return None
        # The environment follows the arguments. Never read past the count.
        data = ctypes.string_at(self._arguments, size)
        count = int.from_bytes(data[:4], sys.byteorder, signed=True)
        _executable, separator, rest = data[4:].partition(b"\0")
        arguments = rest.lstrip(b"\0").split(b"\0", max(count, 0))
        if not separator or count <= 0 or len(arguments) <= count:
            return None
        return os.fsdecode(b" ".join(arguments[:count])).strip() or None


def _may_be_tracker(name: str) -> bool:
    # The only executables a daemon command can start with; see
    # ``_tracker_runtime_from_prefix`` in app.main. The kernel keeps the name of
    # the file that was run, so moving or deleting it later changes nothing. A
    # virtual environment's python can be a link to PyPy.
    name = name.casefold()
    return "python" in name or "pypy" in name or name.startswith("drifty-tracker")


def _settled_command(kernel: _Kernel, process: _Process) -> str | None:
    """One listed process's command, or ``None`` when it is not a live daemon."""
    for attempt in range(_TRANSIENT_RETRIES):
        command = kernel.command(process.pid)
        if command is not None:
            return command
        current = kernel.process(process.pid)
        if current is None or current.zombie:
            return None
        if current.uid != os.geteuid():
            raise _Unknown  # Only ps may read another account's process.
        if attempt + 1 < _TRANSIENT_RETRIES:
            time.sleep(_TRANSIENT_WAIT_SECONDS)
    raise _Unknown


def macos_process_table(*, deadline: float | None = None) -> dict[int, str] | None:
    """Every command line that can be a tracker daemon's, or ``None`` if unknown.

    Unrelated programs are not read: reading arguments waits for the target's
    memory, so one stuck app could otherwise hold up every request. A possible
    daemon that cannot be read makes the whole answer unknown.
    """
    try:
        kernel = _Kernel()
        table: dict[int, str] = {}
        for process in kernel.processes():
            if deadline is not None and time.monotonic() >= deadline:
                return None
            if process.zombie or not _may_be_tracker(process.name):
                continue
            command = _settled_command(kernel, process)
            if command is not None:
                table[process.pid] = command
        return table
    except Exception:  # noqa: BROAD_EXCEPT_OK - any doubt is answered by ps.
        return None


def macos_process_command(pid: int) -> str | None:
    """The command line of ``pid``, or ``None`` if ps must decide."""
    try:
        return _Kernel().command(pid)
    except Exception:  # noqa: BROAD_EXCEPT_OK - any doubt is answered by ps.
        return None


def macos_process_is_zombie(pid: int) -> bool | None:
    """Whether ``pid`` has exited but is not reaped yet; ``None`` if unknown."""
    try:
        process = _Kernel().process(pid)
        return process is not None and process.zombie
    except Exception:  # noqa: BROAD_EXCEPT_OK - any doubt is answered by ps.
        return None
