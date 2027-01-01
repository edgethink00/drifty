"""Reuse one native helper process instead of starting one per question.

macOS 27.2 leaves a WindowServer port behind for every process that has listed
windows or scripted System Events, and ends the login session when they pile up.
"""
from __future__ import annotations

import atexit
import json
import os
import selectors
import subprocess
import threading
import time
from collections.abc import Callable
from pathlib import Path

# A helper that just failed is not replaced at once: on macOS 27.2 each new one
# costs WindowServer a port that it does not give back.
HELPER_RETRY_SECONDS = 60.0
MAX_REPLY_BYTES = 4 * 1024 * 1024


class HelperUnavailable(RuntimeError):
    """The helper could not be started at all."""


class HelperStream:
    """One helper command answering a line per request, reused for the life of this process.

    Every failure closes the helper, so a late reply can never answer a later
    request. The helper exits by itself when this process, and with it the only
    write end of its stdin, goes away.
    """

    def __init__(self, argument: str, label: str, retry_seconds: float = HELPER_RETRY_SECONDS) -> None:
        self._argument = argument
        self._label = label
        self._retry_seconds = retry_seconds
        self._lock = threading.Lock()
        self._child: subprocess.Popen[bytes] | None = None
        self._helper: Path | None = None
        self._retry_at = 0.0
        self._closed = False

    def read(self, helper: Path, request: bytes = b"", *, timeout: float,
             cancelled: Callable[[], bool] = lambda: False) -> str:
        until = time.monotonic() + timeout
        if not self._lock.acquire(timeout=max(0.0, timeout)):
            raise RuntimeError(f"{self._label} helper is busy")
        try:
            if self._closed or cancelled():
                raise RuntimeError(f"{self._label} read was cancelled")
            if self._child is not None and (self._helper != helper or self._child.poll() is not None):
                self._stop()
            if self._child is None:
                if time.monotonic() < self._retry_at:
                    raise RuntimeError(f"{self._label} helper is waiting to restart")
                self._retry_at = time.monotonic() + self._retry_seconds
                try:
                    self._child = subprocess.Popen(
                        [str(helper), self._argument],
                        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, bufsize=0,
                    )
                except OSError as error:
                    raise HelperUnavailable(f"{self._label} helper failed (OS error {error.errno})") from error
                self._helper = helper
            try:
                return self._exchange(self._child, request, until, cancelled)
            except BaseException:
                self._stop()
                raise
        except OSError as error:
            raise RuntimeError(f"{self._label} helper failed (OS error {error.errno})") from error
        finally:
            self._lock.release()

    def _exchange(self, child: subprocess.Popen[bytes], request: bytes, until: float, cancelled: Callable[[], bool]) -> str:
        assert child.stdin is not None and child.stdout is not None
        child.stdin.write(request + b"\n")
        reply = bytearray()
        with selectors.DefaultSelector() as selector:
            selector.register(child.stdout, selectors.EVENT_READ)
            while not reply.endswith(b"\n"):
                remaining = until - time.monotonic()
                if remaining <= 0 or self._closed or cancelled():
                    raise RuntimeError(f"{self._label} read timed out or was cancelled")
                if not selector.select(min(remaining, 0.05)):
                    continue
                part = os.read(child.stdout.fileno(), 65536)
                if not part:
                    raise RuntimeError(f"{self._label} helper exited")
                reply.extend(part)
                if len(reply) > MAX_REPLY_BYTES:
                    raise RuntimeError(f"{self._label} reply exceeded its bound")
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


onscreen_window_reader = HelperStream("--onscreen-windows-stdio", "window list")
# Titles come from here every sample, so a stuck app must not cost a minute of them.
applescript_reader = HelperStream("--applescript-stdio", "AppleScript", retry_seconds=0.0)
atexit.register(onscreen_window_reader.close)
atexit.register(applescript_reader.close)


def run_applescript(script: str, *, timeout: float, cancelled: Callable[[], bool] = lambda: False,
                    helper: Path | None, reader: HelperStream | None = None) -> str | None:
    """Run one script in the shared helper. None means there is no helper to ask."""
    if helper is None:
        return None
    try:
        reply = (reader or applescript_reader).read(
            helper, json.dumps({"script": script}).encode("utf-8"), timeout=timeout, cancelled=cancelled)
    except HelperUnavailable:
        return None
    try:
        answer = json.loads(reply)
    except ValueError as error:
        raise RuntimeError("AppleScript helper reply was not readable") from error
    if not isinstance(answer, dict) or answer.get("ok") is not True:
        detail = answer.get("error") if isinstance(answer, dict) else None
        raise RuntimeError(detail if isinstance(detail, str) and detail else "osascript failed")
    return str(answer.get("value") or "").strip()
