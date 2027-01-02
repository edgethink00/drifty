from __future__ import annotations

import os
import sys
import tempfile
import threading
import time
from pathlib import Path
from unittest import TestCase, skipIf
from unittest.mock import patch

from app.tracker import macos_system_activity as activity
from app.tracker.macos_system_activity import onscreen_window_rows
from app.tracker.macos_helper_stream import APPLESCRIPT_HOST, OSASCRIPT, HelperStream, run_applescript, shared_osascript

HELPER = Path("/Applications/drifty.app/Contents/MacOS/chatgpt-session-ax")


class FixedReader:
    def __init__(self, reply: str | RuntimeError) -> None:
        self.reply = reply
        self.helpers: list[Path] = []

    def read(self, helper, *, timeout, cancelled):
        self.helpers.append(helper)
        if isinstance(self.reply, RuntimeError):
            raise self.reply
        return self.reply


class OnscreenWindowRowsTests(TestCase):
    def rows(self, reply, **kwargs):
        reader = FixedReader(reply)
        return onscreen_window_rows(timeout=1, reader=reader, **kwargs), reader

    def test_uses_the_packaged_native_helper_instead_of_swift(self) -> None:
        rows, reader = self.rows('[{"owner_name":"Dock","layer":18,"name":"Mission Control"}]', helper_path=HELPER)
        self.assertEqual(reader.helpers, [HELPER])
        self.assertEqual(rows, [{"owner_name": "Dock", "layer": 18, "name": "Mission Control"}])

    def test_returns_no_rows_without_a_native_helper(self) -> None:
        with patch.object(activity, "compiled_helper_path", return_value=None):
            rows, reader = self.rows("[]")
        self.assertEqual((rows, reader.helpers), ([], []))

    def test_uses_the_default_packaged_helper_resolver(self) -> None:
        with patch.object(activity, "compiled_helper_path", return_value=HELPER):
            rows, reader = self.rows("[]")
        self.assertEqual((rows, reader.helpers), ([], [HELPER]))

    def test_rejects_malformed_helper_output(self) -> None:
        self.assertEqual(self.rows("not-json", helper_path=HELPER)[0], [])

    def test_treats_a_failed_helper_as_no_transient_activity(self) -> None:
        self.assertEqual(self.rows(RuntimeError("helper unavailable"), helper_path=HELPER)[0], [])


@skipIf(sys.platform == "win32", "the Mac helper uses POSIX pipes")
class HelperStreamTests(TestCase):
    """Real child processes standing in for the Swift helper."""

    def setUp(self) -> None:
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.reader = HelperStream(("--onscreen-windows-stdio",), "window list")
        self.addCleanup(self.reader.close)

    def helper(self, body: str) -> Path:
        path = self.root / "helper"
        path.write_text(
            f"#!{sys.executable}\nimport os,sys,time\n"
            f"open({str(self.root / 'starts')!r},'a').write(str(os.getpid())+'\\n')\n"
            f"assert sys.argv[1:] == {list(self.reader._arguments)!r}\n"
            f"for n, line in enumerate(sys.stdin):\n    {body}\n", encoding="utf-8")
        path.chmod(0o755)
        return path

    def starts(self) -> list[int]:
        path = self.root / "starts"
        return [int(line) for line in path.read_text().split()] if path.exists() else []

    def assert_gone(self, pid: int) -> None:
        with self.assertRaises(ProcessLookupError):
            os.kill(pid, 0)

    def test_repeated_reads_share_one_helper(self) -> None:
        helper = self.helper("print([n], flush=True)")
        replies = [self.reader.read(helper, timeout=5).strip() for _ in range(20)]
        self.assertEqual(replies, [f"[{n}]" for n in range(20)])
        self.assertEqual(len(self.starts()), 1)

    def test_a_large_reply_arrives_whole(self) -> None:
        helper = self.helper("print('x' * 300_000, flush=True)")
        self.assertEqual(len(self.reader.read(helper, timeout=5).strip()), 300_000)

    def test_a_timeout_stops_the_helper_and_delays_its_replacement(self) -> None:
        helper = self.helper("time.sleep(30)")
        started = time.monotonic()
        with self.assertRaises(RuntimeError):
            self.reader.read(helper, timeout=1)
        self.assertLess(time.monotonic() - started, 5)
        for pid in self.starts():
            self.assert_gone(pid)
        before = len(self.starts())
        with self.assertRaises(RuntimeError):
            self.reader.read(helper, timeout=1)
        self.assertEqual(len(self.starts()), before)

    def test_a_crashed_helper_is_replaced_after_the_delay(self) -> None:
        helper = self.helper("print('[]', flush=True); sys.exit(1)")
        self.reader.read(helper, timeout=5)
        self.reader._child.wait(5)
        with self.assertRaises(RuntimeError):
            self.reader.read(helper, timeout=5)
        self.reader._retry_at = 0
        self.assertEqual(self.reader.read(helper, timeout=5).strip(), "[]")
        self.assertEqual(len(self.starts()), 2)

    def test_cancelling_one_read_never_leaks_its_reply_into_the_next(self) -> None:
        helper = self.helper("time.sleep(.5 if n == 1 else 0); print([n], flush=True)")
        self.reader.read(helper, timeout=5)
        with self.assertRaises(RuntimeError):
            polls = iter([False, False])
            self.reader.read(helper, timeout=5, cancelled=lambda: next(polls, True))
        self.reader._retry_at = 0
        self.assertEqual(self.reader.read(helper, timeout=5).strip(), "[0]")

    def test_close_interrupts_a_read_and_allows_no_new_helper(self) -> None:
        helper = self.helper("print('[]', flush=True) if n == 0 else time.sleep(30)")
        self.reader.read(helper, timeout=5)
        errors: list[RuntimeError] = []

        def read() -> None:
            try:
                self.reader.read(helper, timeout=20)
            except RuntimeError as error:
                errors.append(error)

        thread = threading.Thread(target=read)
        thread.start()
        time.sleep(0.2)
        self.reader.close()
        thread.join(5)
        self.assertFalse(thread.is_alive())
        self.assertEqual(len(errors), 1)
        self.assert_gone(self.starts()[0])
        self.reader._retry_at = 0
        with self.assertRaises(RuntimeError):
            self.reader.read(helper, timeout=5)
        self.assertEqual(len(self.starts()), 1)

    def test_a_missing_helper_is_reported_as_unavailable(self) -> None:
        with self.assertRaises(RuntimeError):
            self.reader.read(self.root / "missing", timeout=1)


@skipIf(sys.platform == "win32", "the Mac helper uses POSIX pipes")
class RunAppleScriptTests(HelperStreamTests):
    """The same process rules, plus the script request and its answers."""

    def setUp(self) -> None:
        super().setUp()
        self.reader = HelperStream(("-e", "host script"), "AppleScript", retry_seconds=60)
        self.addCleanup(self.reader.close)

    def run_script(self, script: str, helper: Path | None, timeout: float = 5) -> str | None:
        return run_applescript(script, timeout=timeout, helper=helper, reader=self.reader)

    def test_multiline_scripts_share_one_helper(self) -> None:
        helper = self.helper("import json; print(json.dumps({'ok': True, 'value': json.loads(line)['script'] + '\\n'}), flush=True)")
        for script in ("one\ntwo", "제목 \"é\"", "three"):
            self.assertEqual(self.run_script(script, helper), script)
        self.assertEqual(len(self.starts()), 1)

    def test_a_script_error_keeps_its_text_and_the_helper(self) -> None:
        helper = self.helper("print('{\"ok\": false, \"error\": \"Not authorized (-1743)\"}', flush=True)")
        for _ in range(2):
            with self.assertRaisesRegex(RuntimeError, "-1743"):
                self.run_script("x", helper)
        self.assertEqual(len(self.starts()), 1)

    def test_a_stuck_script_is_stopped_and_the_next_one_answered_at_once(self) -> None:
        self.reader._retry_seconds = 0
        helper = self.helper("time.sleep(30) if 'stuck' in line else print('{\"ok\": true, \"value\": \"v\"}', flush=True)")
        self.assertEqual(self.run_script("fine", helper), "v")
        with self.assertRaises(RuntimeError):
            self.run_script("stuck", helper, timeout=0.5)
        self.assert_gone(self.starts()[0])
        self.assertEqual(self.run_script("fine", helper), "v")
        self.assertEqual(len(self.starts()), 2)

    def test_no_usable_helper_leaves_the_caller_to_run_osascript(self) -> None:
        self.assertIsNone(self.run_script("x", None))
        self.assertIsNone(self.run_script("x", self.root / "missing"))


@skipIf(sys.platform != "darwin", "needs osascript")
class AppleScriptHostTests(TestCase):
    """The real osascript. These scripts touch no other app, so they need no permission."""

    def setUp(self) -> None:
        self.reader = HelperStream(("-e", APPLESCRIPT_HOST), "AppleScript", retry_seconds=0)
        self.addCleanup(self.reader.close)

    def run_script(self, script: str) -> str | None:
        return run_applescript(script, timeout=20, helper=OSASCRIPT, reader=self.reader)

    def test_answers_match_osascript_and_come_from_one_process(self) -> None:
        self.assertEqual(self.run_script('return "a" & linefeed & "é 제목 \\"q\\""'), 'a\né 제목 "q"')
        child = self.reader._child
        self.assertEqual(self.run_script("set x to 1\nset y to x + 1\nreturn y"), "2")
        self.assertEqual(self.run_script("if false then return 1"), "")
        self.assertEqual(self.run_script(f'return "{"x" * 200_000}"'), "x" * 200_000)
        for script, number in (('error "no" number -1743', "-1743"), ("syntax (", "-27")):
            with self.assertRaisesRegex(RuntimeError, number):
                self.run_script(script)
        self.assertEqual(self.run_script('return "after"'), "after")
        self.assertIs(self.reader._child, child)

    def test_it_exits_when_the_tracker_goes_away(self) -> None:
        self.run_script("return 1")
        child = self.reader._child
        child.stdin.close()
        self.assertEqual(child.wait(10), 0)


class SharedOsascriptTests(TestCase):
    def test_only_the_installed_app_shares_an_osascript_outside_its_bundle(self) -> None:
        with patch("app.tracker.macos_helper_stream._runtime_is_frozen", return_value=True):
            self.assertEqual(shared_osascript(), Path("/usr/bin/osascript"))
        with patch("app.tracker.macos_helper_stream._runtime_is_frozen", return_value=False):
            self.assertIsNone(shared_osascript())
