"""The kernel process check agrees with ps and never guesses a daemon is absent."""
from __future__ import annotations

import errno
import json
import os
import shutil
import signal
import subprocess
import sys
import threading
import time
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import macos_process_table as native
from app import main

OWN = 501


class FakeKernel:
    """Listed processes plus, per pid, the successive answers to a read."""

    def __init__(self, listed, commands=None, later=None):
        self.listed, self.commands, self.later = listed, commands or {}, later or {}
        self.read = []

    def processes(self):
        return self.listed

    def process(self, pid):
        return self.later.get(pid, next((p for p in self.listed if p.pid == pid), None))

    def command(self, pid):
        self.read.append(pid)
        answers = self.commands.get(pid, [None])
        return answers.pop(0) if len(answers) > 1 else answers[0]


def process(pid, name="drifty-tracker", uid=OWN, zombie=False):
    return native._Process(pid, zombie, uid, name)


class ProcessTableDecisionTests(unittest.TestCase):
    def table(self, kernel, **kwargs):
        with patch.object(native, "_Kernel", return_value=kernel), patch.object(
                native.os, "geteuid", return_value=OWN, create=True), patch.object(native.time, "sleep"):
            return native.macos_process_table(**kwargs)

    def test_reads_every_possible_daemon_and_nothing_else(self):
        names = {10: "drifty-tracker", 11: "drifty-tracker-a", 12: "Python", 13: "python3.12", 14: "pypy3.10",
                 20: "Safari", 21: "bash"}
        kernel = FakeKernel([process(pid, name) for pid, name in names.items()],
                            {pid: [f"command {pid}"] for pid in names})
        self.assertEqual(self.table(kernel), {pid: f"command {pid}" for pid in (10, 11, 12, 13, 14)})
        self.assertEqual(kernel.read, [10, 11, 12, 13, 14])

    def test_a_live_possible_daemon_that_cannot_be_read_makes_the_answer_unknown(self):
        for uid in (OWN, 0, 502):
            for name in ("drifty-tracker", "Python"):
                with self.subTest(uid=uid, name=name):
                    self.assertIsNone(self.table(FakeKernel(
                        [process(9), process(10, name, uid)], {9: ["command 9"]})))

    def test_an_unreadable_process_that_is_gone_or_exited_is_not_a_daemon(self):
        self.assertEqual(self.table(FakeKernel([process(10)], later={10: None})), {})
        self.assertEqual(self.table(FakeKernel([process(10)], later={10: process(10, zombie=True)})), {})
        self.assertEqual(self.table(FakeKernel([process(10, zombie=True)])), {})

    def test_a_momentarily_unreadable_process_is_read_again(self):
        self.assertEqual(self.table(FakeKernel([process(10)], {10: [None, None, "command"]})), {10: "command"})

    def test_a_reused_pid_is_judged_by_the_process_that_has_it_now(self):
        # Another account took the number after the list was read.
        self.assertIsNone(self.table(FakeKernel([process(10)], later={10: process(10, "sshd", 0)})))
        # A readable replacement answers with its own command.
        self.assertEqual(self.table(FakeKernel([process(10)], {10: ["/bin/other"]})), {10: "/bin/other"})

    def test_a_passed_deadline_or_a_failed_list_is_unknown(self):
        kernel = FakeKernel([process(10)], {10: ["command"]})
        self.assertIsNone(self.table(kernel, deadline=time.monotonic() - 1))
        self.assertEqual(kernel.read, [])
        with patch.object(native, "_Kernel", side_effect=OSError(errno.EPERM, "denied")):
            self.assertIsNone(native.macos_process_table())
            self.assertIsNone(native.macos_process_command(10))
            self.assertIsNone(native.macos_process_is_zombie(10))


@unittest.skipUnless(sys.platform == "darwin", "requires the macOS kernel interface")
class NativeProcessTableTests(unittest.TestCase):
    def spawn(self, *arguments, **kwargs):
        child = subprocess.Popen(arguments, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                 stderr=subprocess.DEVNULL, **kwargs)
        self.addCleanup(lambda: (child.kill(), child.wait(timeout=5)))
        return child

    def sleeper(self, *arguments, executable=sys.executable, **kwargs):
        child = self.spawn(executable, "-c", "import time; time.sleep(60)", *arguments, **kwargs)
        expected = arguments[-1] if arguments else "sleep(60)"
        end = time.monotonic() + 10
        while expected not in (native.macos_process_command(child.pid) or ""):
            self.assertLess(time.monotonic(), end)
            time.sleep(0.01)
        return child

    def ps(self, *arguments):
        return subprocess.run(["ps", *arguments], capture_output=True, text=True, encoding="utf-8",
                              env={**os.environ, "LC_ALL": "en_US.UTF-8"}, timeout=30).stdout

    def test_a_command_matches_ps_and_never_includes_the_environment(self):
        database = "/tmp/Made Up Folder/it's \"quoted\"/한글 기록/tracker.sqlite3"
        child = self.sleeper("", "daemon", "--db", database, env={**os.environ, "QA_PRIVATE": "must-not-appear"})
        end = time.monotonic() + 10
        # The python command may start a second executable before it settles.
        while (command := native.macos_process_command(child.pid)) != self.ps(
                "-ww", "-p", str(child.pid), "-o", "command=").strip():
            self.assertLess(time.monotonic(), end, command)
        self.assertTrue(command.endswith(f"daemon --db {database}"))
        self.assertNotIn("must-not-appear", command)

    def test_a_long_command_is_complete_and_a_stopped_process_is_still_read(self):
        child = self.sleeper("x" * 200_000)
        os.kill(child.pid, signal.SIGSTOP)
        self.assertTrue(native.macos_process_command(child.pid).endswith("x" * 200_000))

    def test_the_table_finds_the_same_daemons_as_ps(self):
        with TemporaryDirectory() as directory:
            database = Path(directory).resolve() / "Made Up 기록" / "tracker.sqlite3"
            script = Path(directory).resolve() / "services/tracker-python/app/main.py"
            script.parent.mkdir(parents=True)
            script.write_text("import time; time.sleep(60)")
            children = [self.spawn(sys.executable, str(script), "daemon", "--db", str(path))
                        for path in (database, database, database.with_name("other.sqlite3"))]
            with patch.object(main, "DB_PATH", database), patch.object(
                    native._Kernel, "processes", autospec=True, side_effect=self.own_processes):
                end = time.monotonic() + 10
                expected = sorted(child.pid for child in children[:2])
                while (table := native.macos_process_table()) is None or main._matching_tracker_daemon_pids(table) != expected:
                    self.assertLess(time.monotonic(), end, "table never matched")
                    time.sleep(0.05)
                listed = {int(line.split(None, 1)[0]): line.split(None, 1)[1].strip()
                          for line in self.ps("-axww", "-o", "pid=", "-o", "command=").splitlines()
                          if len(line.split(None, 1)) == 2}
                self.assertEqual(main._matching_tracker_daemon_pids(listed), expected)

    def test_a_renamed_or_deleted_executable_is_still_a_possible_daemon(self):
        with TemporaryDirectory() as directory:
            executable = Path(directory) / "drifty-tracker-aarch64-apple-darwin"
            shutil.copy("/bin/cat", executable)
            subprocess.run(["codesign", "-f", "-s", "-", str(executable)], check=True, capture_output=True, timeout=30)
            with subprocess.Popen([str(executable), "-u"], stdin=subprocess.PIPE, stdout=subprocess.PIPE) as child:
                # macOS kills a program whose file disappears before it runs.
                child.stdin.write(b"running\n")
                child.stdin.flush()
                self.assertEqual(child.stdout.readline(), b"running\n")
                kernel, renamed = native._Kernel(), executable.with_name("old")
                for change in (lambda: None, lambda: executable.rename(renamed), renamed.unlink):
                    change()
                    self.assertTrue(native._may_be_tracker(kernel.process(child.pid).name))
                    self.assertEqual(native.macos_process_command(child.pid), f"{executable} -u")

    def test_another_accounts_process_is_unreadable_and_left_to_ps(self):
        kernel = native._Kernel()
        if os.geteuid() == 0:
            self.skipTest("root may read every process")
        launchd = kernel.process(1)
        self.assertEqual((launchd.uid, launchd.name), (0, "launchd"))
        self.assertIsNone(native.macos_process_command(1))
        self.assertIn("launchd", main._process_command(1))
        with patch.object(native._Kernel, "processes", return_value=[launchd]), patch.object(
                native, "_may_be_tracker", return_value=True):
            self.assertIsNone(native.macos_process_table())

    def test_an_exited_process_is_a_zombie_until_it_is_reaped_and_then_gone(self):
        child = self.spawn(sys.executable, "-c", "pass")
        end = time.monotonic() + 10
        while native.macos_process_is_zombie(child.pid) is not True:
            self.assertLess(time.monotonic(), end)
            time.sleep(0.01)
        self.assertIsNone(native.macos_process_command(child.pid))
        self.assertNotIn(child.pid, native.macos_process_table() or {})
        child.wait(timeout=5)
        self.assertIs(native.macos_process_is_zombie(child.pid), False)
        self.assertIs(native.macos_process_is_zombie(os.getpid()), False)

    def test_short_lived_processes_do_not_make_the_table_unknown(self):
        stop = threading.Event()

        def churn():
            while not stop.is_set():
                subprocess.run([sys.executable, "-c", "pass"], timeout=30)

        workers = [threading.Thread(target=churn) for _ in range(4)]
        steady = self.sleeper("steady")
        for worker in workers:
            worker.start()
        try:
            with patch.object(native._Kernel, "processes", autospec=True, side_effect=self.own_processes):
                for _ in range(100):
                    self.assertIn(steady.pid, native.macos_process_table())
        finally:
            stop.set()
            for worker in workers:
                worker.join(timeout=30)

    _all_processes = native._Kernel.processes

    @classmethod
    def own_processes(cls, kernel):
        # Another account's Python on the test machine is correctly unknown.
        return [found for found in cls._all_processes(kernel) if found.uid == os.geteuid()]

    def test_the_first_request_succeeds_while_ps_never_finishes(self):
        for bound in (True, False):
            with self.subTest(bound=bound), patch.object(main, "_BOUND_MACOS_SERVE_PS", bound), patch.object(
                    native._Kernel, "processes", autospec=True, side_effect=self.own_processes), patch.object(
                    main.subprocess, "run", side_effect=AssertionError("ps must not start")):
                self.assertIn(os.getpid(), main._process_table(deadline=time.monotonic() + 3))
                self.assertIsNotNone(main._process_command(os.getpid(), deadline=time.monotonic() + 3))

    def test_the_table_never_asks_for_a_list_that_waits_for_starting_programs(self):
        # KERN_PROC waits without a limit for a program that is being started.
        # Do not reproduce that here: it blocks ps for the whole machine.
        kernel = native._Kernel()
        queries, sysctl = [], kernel._sysctl

        def record(query, *arguments):
            queries.append(tuple(query)[:2])
            return sysctl(query, *arguments)

        kernel._sysctl = record
        with patch.object(native, "_Kernel", return_value=kernel), patch.object(
                native._Kernel, "processes", autospec=True, side_effect=self.own_processes):
            self.assertIn(os.getpid(), native.macos_process_table())
        self.assertEqual(set(queries), {(native._CTL_KERN, native._KERN_PROCARGS2)})

    def test_a_stalled_kernel_read_is_bounded_and_named(self):
        release, slot = threading.Event(), threading.Lock()
        with patch.object(main, "_BOUND_MACOS_SERVE_PS", True), patch.object(
                main, "_MACOS_PS_IN_FLIGHT", slot), patch.object(
                native._Kernel, "processes", lambda _self: release.wait(10) and []):
            try:
                started = time.monotonic()
                self.assertIsNone(main._process_table(deadline=started + 0.3))
                self.assertLess(time.monotonic() - started, 1.5)
                self.assertEqual(main._PS_FAILURE["process_check_blocked"], "kernel")
                self.assertIsNone(main._process_table(deadline=time.monotonic() + 3))
                self.assertEqual(main._PS_FAILURE["process_check"], "previous_unfinished")
            finally:
                release.set()
                self.assertTrue(slot.acquire(timeout=10))
                slot.release()
                main._PS_FAILURE = None

    @unittest.skipUnless(shutil.which("xcrun"), "requires the macOS SDK")
    def test_offsets_match_the_compiled_sdk(self):
        source = r"""
#include <libproc.h>
#include <sys/proc.h>
#include <sys/proc_info.h>
#include <sys/sysctl.h>
#include <stddef.h>
#include <stdio.h>
int main(void) {
    printf("[%zu,%zu,%zu,%zu,%zu,%zu,%d,%d,%d,%d]", sizeof(struct proc_bsdshortinfo),
        offsetof(struct proc_bsdshortinfo, pbsi_status), offsetof(struct proc_bsdshortinfo, pbsi_pid),
        offsetof(struct proc_bsdshortinfo, pbsi_comm), sizeof(((struct proc_bsdshortinfo *)0)->pbsi_comm),
        offsetof(struct proc_bsdshortinfo, pbsi_uid),
        PROC_PIDT_SHORTBSDINFO, CTL_KERN, KERN_PROCARGS2, SZOMB);
}
"""
        with TemporaryDirectory() as directory:
            code, program = Path(directory) / "check.c", Path(directory) / "check"
            code.write_text(source)
            subprocess.run(["xcrun", "clang", str(code), "-o", str(program)], check=True, capture_output=True, timeout=60)
            output = subprocess.run([str(program)], check=True, capture_output=True, text=True, timeout=10).stdout
        self.assertEqual(json.loads(output), [
            native._INFO_SIZE, native._STAT_OFFSET, native._PID_OFFSET, native._COMM_OFFSET, native._COMM_SIZE,
            native._UID_OFFSET, native._PROC_PIDT_SHORTBSDINFO, native._CTL_KERN, native._KERN_PROCARGS2,
            native._SZOMB])


if __name__ == "__main__":
    unittest.main()
