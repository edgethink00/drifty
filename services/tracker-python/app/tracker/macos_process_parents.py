"""The few processes that are playing sound, and the ones that started them.

ps lists every process to answer this. macOS can hold that list while any
program on the Mac is starting, and then even a killed ps does not go away.
Reading single processes needs neither the list nor a new process.

ABI source: macOS SDK libproc.h and sys/proc_info.h (proc_bsdshortinfo). The
native test compares the layout with compiled headers.
"""
from __future__ import annotations

import ctypes
import errno
from collections.abc import Callable, Iterable

ParentReader = Callable[[int], "int | None"]
_PROC_PIDT_SHORTBSDINFO = 13
_INCLUDE_EXITED = 1
_READS = 4


class ProcBsdShortInfo(ctypes.Structure):
    _fields_ = [
        ("pbsi_pid", ctypes.c_uint32),
        ("pbsi_ppid", ctypes.c_uint32),
        ("pbsi_pgid", ctypes.c_uint32),
        ("pbsi_status", ctypes.c_uint32),
        ("pbsi_comm", ctypes.c_char * 16),
        ("pbsi_flags", ctypes.c_uint32),
        ("pbsi_uid", ctypes.c_uint32),
        ("pbsi_gid", ctypes.c_uint32),
        ("pbsi_ruid", ctypes.c_uint32),
        ("pbsi_rgid", ctypes.c_uint32),
        ("pbsi_svuid", ctypes.c_uint32),
        ("pbsi_svgid", ctypes.c_uint32),
        ("pbsi_rfu", ctypes.c_uint32),
    ]


def native_parent_reader() -> ParentReader:
    """Read one parent PID: ``None`` if the process is gone, ``OSError`` if unknown."""
    proc_pidinfo = ctypes.CDLL(None, use_errno=True).proc_pidinfo
    proc_pidinfo.argtypes = (ctypes.c_int, ctypes.c_int, ctypes.c_uint64, ctypes.c_void_p, ctypes.c_int)
    proc_pidinfo.restype = ctypes.c_int

    def parent(pid: int) -> int | None:
        info = ProcBsdShortInfo()
        ctypes.set_errno(0)
        size = proc_pidinfo(pid, _PROC_PIDT_SHORTBSDINFO, _INCLUDE_EXITED, ctypes.byref(info), ctypes.sizeof(info))
        if size == ctypes.sizeof(info) and info.pbsi_pid == pid:
            return info.pbsi_ppid
        error = ctypes.get_errno()
        if size <= 0 and error == errno.ESRCH:
            return None
        raise OSError(error or errno.EIO, "proc_pidinfo")

    return parent


def read_parents(pids: Iterable[int], parent: ParentReader) -> dict[int, int]:
    """Map each process and its ancestors to their parents.

    The processes are read one after another, so one can exit and its number go
    to another program in between. Only an answer that reads the same twice
    describes a single moment; otherwise ``OSError``.
    """
    wanted = tuple(pids)
    previous: dict[int, int] | None = None
    for _ in range(_READS):
        parents: dict[int, int] = {}
        for cursor in wanted:
            while cursor > 1 and cursor not in parents:
                above = parent(cursor)
                if above is None:
                    break
                parents[cursor] = above
                cursor = above
        if parents == previous:
            return parents
        previous = parents
    raise OSError(errno.EAGAIN, "process parents kept changing")
