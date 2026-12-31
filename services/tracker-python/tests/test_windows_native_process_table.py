"""Reading process command lines from the kernel instead of WMI."""

import subprocess
import sys
import unittest
from contextlib import contextmanager
from pathlib import Path
from unittest.mock import patch

SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from app import windows_native_process_table as native
from app import windows_process_table as wpt


class FakeApi:
    def __init__(self, processes, commands):
        self._processes, self._commands = processes, commands

    def processes(self):
        if isinstance(self._processes, Exception):
            raise self._processes
        return self._processes

    def command(self, pid):
        value = self._commands.get(pid)
        if isinstance(value, Exception):
            raise value
        return value


class NativeProcessTableTests(unittest.TestCase):
    def read(self, processes, commands, **kwargs):
        with patch.object(native, "_NativeApi", return_value=FakeApi(processes, commands)):
            return native.native_process_table(**kwargs)

    def test_processes_without_a_command_line_are_left_out(self) -> None:
        self.assertEqual(
            self.read([(4, "System"), (7, "a.exe"), (8, "python.exe")], {4: native._Unreadable(), 7: "a.exe -x"}),
            {7: "a.exe -x"},
        )

    def test_an_unreadable_possible_daemon_makes_the_answer_unknown(self) -> None:
        for name in ("python.exe", "pythonw3.13.exe", "Drifty-Tracker.exe", "drifty-tracker-x86_64-pc-windows-msvc.exe"):
            with self.subTest(name=name):
                self.assertIsNone(self.read([(7, "a.exe"), (9, name)], {7: "a.exe", 9: native._Unreadable()}))

    def test_an_incomplete_process_list_is_unknown_not_empty(self) -> None:
        self.assertIsNone(self.read(OSError("snapshot"), {}))

    def test_one_pid_distinguishes_gone_from_unreadable(self) -> None:
        self.assertEqual(self.read([], {7: "a.exe"}, pid=7), {7: "a.exe"})
        self.assertEqual(self.read([], {}, pid=8), {})
        self.assertIsNone(self.read([], {9: native._Unreadable()}, pid=9))


class NativeReaderSelectionTests(unittest.TestCase):
    def setUp(self) -> None:
        wpt.invalidate_process_table_cache()
        self.addCleanup(wpt.invalidate_process_table_cache)

    def test_a_native_answer_starts_no_helper_process(self) -> None:
        with patch.object(wpt, "_native_process_table", return_value={7: "a.exe"}) as reader, patch.object(
            wpt.subprocess, "run"
        ) as run:
            self.assertEqual(wpt.windows_process_command(7), "a.exe")
            self.assertEqual(wpt.windows_process_table(), {7: "a.exe"})
        self.assertEqual([call.kwargs for call in reader.call_args_list], [{"pid": 7}, {}])
        run.assert_not_called()

    def test_an_unknown_native_answer_asks_wmi(self) -> None:
        with patch.object(wpt, "_native_process_table", return_value=None), patch.object(
            wpt, "_script_host_process_table", return_value={7: "b.exe"}
        ) as wmi:
            self.assertEqual(wpt.windows_process_command(7), "b.exe")
            self.assertEqual(wpt.windows_process_table(), {7: "b.exe"})
        self.assertEqual(wmi.call_count, 2)


@unittest.skipUnless(sys.platform == "win32", "reads real Windows processes")
class RealWindowsProcessTests(unittest.TestCase):
    @contextmanager
    def child(self, *arguments):
        process = subprocess.Popen(
            [sys.executable, "-c", "input()", *arguments], stdin=subprocess.PIPE, stderr=subprocess.DEVNULL
        )
        try:
            yield process
        finally:
            process.stdin.close()
            process.wait(10)

    def test_real_command_lines_match_what_was_launched(self) -> None:
        for argument in ('C:\\한글 日本語 🚀\\a "b".sqlite3', "x" * 8000):
            with self.subTest(length=len(argument)), self.child(argument) as process:
                expected = subprocess.list2cmdline(process.args)
                self.assertEqual(native.native_process_table(pid=process.pid), {process.pid: expected})
                self.assertEqual(native.native_process_table()[process.pid], expected)

    def test_an_exited_process_with_an_open_handle_is_gone(self) -> None:
        with self.child() as process:
            pass
        # ``process`` still holds its handle, as the tracker does for its daemon.
        self.assertEqual(native.native_process_table(pid=process.pid), {})
        self.assertNotIn(process.pid, native.native_process_table())

    def test_wmi_finds_no_python_process_the_kernel_reader_misses(self) -> None:
        with self.child("marker") as process:
            wmi = wpt._script_host_process_table(wpt.time.monotonic() + 30)
            table = native.native_process_table()
        self.assertEqual(wmi[process.pid], table[process.pid])


if __name__ == "__main__":
    unittest.main()
