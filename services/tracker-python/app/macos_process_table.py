"""Mac process command lines read from the kernel, without starting ps(1).

Right after a restart or under heavy load a new ps can take longer than a
request may wait, and even a killed one can take seconds to go away. The kernel
calls below do not need that new process.

They must not ask for every process's full record (KERN_PROC_ALL), as ps does.
While the kernel builds that list it waits, without a limit, for any program
that is just being started. After a restart launchd starts hundreds, and one
slow start held the list for 37 seconds. Listing only the numbers and asking for
each short record waits only for the brief moment a program is swapped in, not
for the whole start.

``None`` means the answer is unknown and the caller must ask ps instead. ps is
set-uid root, so it can also read other accounts' processes, which these calls
cannot.

ABI source: macOS SDK libproc.h, sys/proc_info.h (proc_bsdshortinfo),
sys/sysctl.h (KERN_PROCARGS2) and sys/proc.h (SZOMB). The native test compares
the offsets with compiled headers. ``macos_processes.rs`` uses the same calls.
"""

from __future__ import annotations

import ctypes
import errno
import os
import sys
import time
from collections.abc import Iterator
from typing import Final, NamedTuple

__all__ = ["macos_process_command", "macos_process_is_zombie", "macos_process_table"]

_CTL_KERN: Final = 1
_KERN_PROCARGS2: Final = 49
_ARG_MAX: Final = 1 << 20
_SZOMB: Final = 5
_PROC_PIDT_SHORTBSDINFO: Final = 13
_INFO_SIZE: Final = 64
_PID_OFFSET: Final = 0
_STAT_OFFSET: Final = 12
_COMM_OFFSET: Final = 16
_COMM_SIZE: Final = 16
_UID_OFFSET: Final = 36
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
        library = ctypes.CDLL(None, use_errno=True)
        self._sysctl = library.sysctl
        self._sysctl.argtypes = (
            ctypes.POINTER(ctypes.c_int), ctypes.c_uint, ctypes.c_void_p,
            ctypes.POINTER(ctypes.c_size_t), ctypes.c_void_p, ctypes.c_size_t,
        )
        self._sysctl.restype = ctypes.c_int
        self._list = library.proc_listallpids
        self._list.argtypes = (ctypes.c_void_p, ctypes.c_int)
        self._list.restype = ctypes.c_int
        self._info = library.proc_pidinfo
        self._info.argtypes = (ctypes.c_int, ctypes.c_int, ctypes.c_uint64, ctypes.c_void_p, ctypes.c_int)
        self._info.restype = ctypes.c_int
        self._arguments = ctypes.create_string_buffer(_ARG_MAX)
        self._record_buffer = ctypes.create_string_buffer(_INFO_SIZE)

    def pids(self) -> list[int]:
        for _ in range(3):
            # Leave room for processes that start between the two calls.
            capacity = self._list(None, 0) * 2
            if capacity <= 0:
                raise _Unknown
            found = (ctypes.c_int * capacity)()
            count = self._list(found, ctypes.sizeof(found))
            if count <= 0:
                raise _Unknown
            if count < capacity:
                # An incomplete or misread list must not look like a missing daemon.
                if os.getpid() not in found[:count]:
                    raise _Unknown
                return [pid for pid in found[:count] if pid > 0]
        raise _Unknown

    def process(self, pid: int) -> _Process | None:
        """The process, a zombie included, or ``None`` only when it is gone."""
        ctypes.set_errno(0)
        # The 1 asks for a process that has exited but is not reaped as well.
        size = self._info(pid, _PROC_PIDT_SHORTBSDINFO, 1, self._record_buffer, _INFO_SIZE)
        if size <= 0 and ctypes.get_errno() == errno.ESRCH:
            return None
        data = self._record_buffer.raw

        def number(offset: int) -> int:
            return int.from_bytes(data[offset:offset + 4], sys.byteorder)

        if size != _INFO_SIZE or number(_PID_OFFSET) != pid:
            raise _Unknown
        name = data[_COMM_OFFSET:_COMM_OFFSET + _COMM_SIZE].partition(b"\0")[0]
        return _Process(pid, number(_STAT_OFFSET) == _SZOMB, number(_UID_OFFSET), os.fsdecode(name))

    def processes(self) -> Iterator[_Process]:
        for pid in self.pids():
            process = self.process(pid)
            if process is not None:
                yield process

    def command(self, pid: int) -> str | None:
        """The arguments joined as ps prints them, or ``None`` if unreadable."""
        query = (ctypes.c_int * 3)(_CTL_KERN, _KERN_PROCARGS2, pid)
        length = ctypes.c_size_t(_ARG_MAX)
        if self._sysctl(query, len(query), self._arguments, ctypes.byref(length), None, 0):
            return None
        size = length.value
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
