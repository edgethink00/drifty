"""Tests for the Windows process-table backend and the platform lock shim.

Both modules replace a Unix primitive the tracker depends on for correctness,
not convenience: the process table decides whether a second daemon may start,
and the locks serialize PID-record edits. The cases below pin the properties
that make those decisions safe, especially the difference between "no daemons
are running" and "the process list could not be read".
"""

from __future__ import annotations

import json
import subprocess
import sys
import threading
import time
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from app import platform_locks  # noqa: E402
from app import windows_process_table as wpt  # noqa: E402


def _completed(stdout: str, returncode: int = 0, *, encoding: str = "utf-16le") -> subprocess.CompletedProcess:
    return subprocess.CompletedProcess(args=[], returncode=returncode, stdout=stdout.encode(encoding))


def _without_native_reader(test: unittest.TestCase) -> None:
    """Exercise the WMI fallback, on Windows as well."""
    native = patch.object(wpt, "_native_process_table", return_value=None)
    native.start()
    test.addCleanup(native.stop)


class WindowsProcessTableTests(unittest.TestCase):
    def setUp(self) -> None:
        # The module caches its snapshot, so each case starts from a cold one.
        wpt.invalidate_process_table_cache()
        self.addCleanup(wpt.invalidate_process_table_cache)
        _without_native_reader(self)

    def test_parses_pid_and_command_line_pairs(self) -> None:
        payload = (
            '[{"ProcessId":1234,"CommandLine":"python.exe main.py daemon --db C:\\\\db.sqlite3"},'
            '{"ProcessId":22,"CommandLine":"explorer.exe"}]'
        )
        with patch.object(wpt.subprocess, "run", return_value=_completed(payload)):
            table = wpt.windows_process_table()
        self.assertEqual(table[22], "explorer.exe")
        self.assertIn("--db", table[1234])

    def test_single_process_object_is_accepted(self) -> None:
        # ConvertTo-Json emits an object, not a list, for a one-row result.
        payload = '{"ProcessId":7,"CommandLine":"solo.exe"}'
        with patch.object(wpt.subprocess, "run", return_value=_completed(payload)):
            self.assertEqual(wpt.windows_process_table(), {7: "solo.exe"})

    def test_null_command_lines_are_dropped(self) -> None:
        # System processes report a null command line and are never daemons.
        payload = '[{"ProcessId":4,"CommandLine":null},{"ProcessId":9,"CommandLine":"  "}]'
        with patch.object(wpt.subprocess, "run", return_value=_completed(payload)):
            self.assertEqual(wpt.windows_process_table(), {})

    def test_unreadable_snapshot_reports_none_not_empty(self) -> None:
        """The distinction that prevents a duplicate daemon.

        An empty table means "nothing is running" and lets the caller start a
        daemon. A failed query must never be reported that way.
        """
        for outcome in (
            _completed("", returncode=1),
            _completed(""),
            _completed("not json at all"),
        ):
            with patch.object(wpt.subprocess, "run", return_value=outcome):
                self.assertIsNone(wpt.windows_process_table())

    def test_query_failure_reports_none(self) -> None:
        with patch.object(wpt.subprocess, "run", side_effect=OSError("powershell missing")):
            self.assertIsNone(wpt.windows_process_table())

    def test_timeout_reports_none(self) -> None:
        with patch.object(
            wpt.subprocess, "run", side_effect=subprocess.TimeoutExpired(cmd="powershell", timeout=20)
        ):
            self.assertIsNone(wpt.windows_process_table())

    def test_generic_query_keeps_twenty_second_timeout(self) -> None:
        with patch.object(wpt.subprocess, "run", return_value=_completed("[]")) as run:
            self.assertEqual(wpt.windows_process_table(), {})
        self.assertGreater(run.call_args.kwargs["timeout"], 19)
        self.assertLessEqual(run.call_args.kwargs["timeout"], 20)

    def test_native_query_preserves_unicode_quotes_and_control_characters(self) -> None:
        command = 'tracker.exe --db C:\\한글 😀\\"qa"\tline\nend.sqlite3'
        payload = '\ufeff' + json.dumps([{"ProcessId":1234,"CommandLine":command}], ensure_ascii=False)
        result = subprocess.CompletedProcess(args=[], returncode=0, stdout=payload.encode("utf-16le"))
        with patch.object(wpt.subprocess, "run", return_value=result) as run:
            self.assertEqual(wpt.windows_process_table(), {1234: command})
        self.assertNotIn("encoding", run.call_args.kwargs)
        self.assertNotIn("text", run.call_args.kwargs)

    def test_query_script_is_private_static_and_cleaned_up(self) -> None:
        script_path = None

        def inspect_query(args, **kwargs):
            nonlocal script_path
            script_path = Path(args[-1])
            self.assertEqual(script_path.read_text(encoding="ascii"), wpt._SCRIPT_HOST_QUERY)
            self.assertIn("//B", args)
            self.assertIn("//U", args)
            return _completed("[]")

        with patch.object(wpt.subprocess, "run", side_effect=inspect_query):
            self.assertEqual(wpt.windows_process_table(), {})
        self.assertFalse(script_path.parent.exists())

    def test_disabled_script_host_falls_back_without_changing_policy(self) -> None:
        with patch.object(wpt.subprocess, "run", side_effect=[
            _completed("Windows Script Host access is disabled", returncode=1),
            _completed('[{"ProcessId":7,"CommandLine":"owned.exe"}]', encoding="utf-8"),
        ]) as run:
            self.assertEqual(wpt.windows_process_table(), {7: "owned.exe"})
        self.assertEqual(run.call_args_list[1].args[0][0], "powershell")
        self.assertNotIn("//S", run.call_args_list[0].args[0])

    def test_fallback_preserves_unicode_command_lines(self) -> None:
        command = 'tracker.exe --db "C:\한글 日本語 🚀\tracker.sqlite3"'
        payload = json.dumps({"ProcessId": 7, "CommandLine": command}, ensure_ascii=False).encode("utf-8")
        result = subprocess.CompletedProcess(args=[], returncode=0, stdout=payload)
        with patch.object(wpt, "_script_host_process_table", return_value=None), patch.object(
            wpt.subprocess, "run", return_value=result
        ) as run:
            self.assertEqual(wpt.windows_process_command(7), command)
            self.assertEqual(wpt.windows_process_table(), {7: command})
        for call in run.call_args_list:
            self.assertIn("[Console]::OutputEncoding", call.args[0][-1])
            self.assertNotIn("text", call.kwargs)
            self.assertNotIn("encoding", call.kwargs)
        self.assertIn("-Filter 'ProcessId = 7'", run.call_args_list[0].args[0][-1])

    def test_fallback_rejects_invalid_utf8_instead_of_caching_a_damaged_path(self) -> None:
        run = subprocess.run
        payload = b'[{"ProcessId":7,"CommandLine":"invalid\xff.exe"}]'
        child = f"import sys; sys.stdout.buffer.write({payload!r})"

        def query(args, **kwargs):
            self.assertEqual(args[0], "powershell")
            return run([sys.executable, "-c", child], **kwargs)

        with patch.object(wpt, "_script_host_process_table", return_value=None), patch.object(
            wpt.subprocess, "run", side_effect=query
        ):
            self.assertIsNone(wpt.windows_process_table())
        self.assertIsNone(wpt._cached_table)

    def test_invalid_native_output_falls_back(self) -> None:
        with patch.object(wpt.subprocess, "run", side_effect=[
            _completed("not json"), _completed("[]", encoding="utf-8"),
        ]) as run:
            self.assertEqual(wpt.windows_process_table(), {})
        self.assertEqual(run.call_count, 2)

    def test_native_query_ignores_non_utf16_diagnostics_on_stderr(self) -> None:
        run = subprocess.run
        payload = '[{"ProcessId":7,"CommandLine":"owned.exe"}]'.encode("utf-16le")
        child = f"import sys; sys.stdout.buffer.write({payload!r}); sys.stderr.buffer.write(b'warning\\n!')"

        def query(args, **kwargs):
            self.assertNotEqual(args[0], "powershell")
            return run([sys.executable, "-c", child], **kwargs)

        with patch.object(wpt.subprocess, "run", side_effect=query) as helper, patch.object(
            threading, "excepthook"
        ) as thread_error:
            self.assertEqual(wpt.windows_process_table(), {7: "owned.exe"})
        helper.assert_called_once()
        thread_error.assert_not_called()

    def test_truncated_utf16_snapshot_falls_back_without_caching(self) -> None:
        run = subprocess.run
        payload = '[]'.encode("utf-16le") + b'\n'
        child = f"import sys; sys.stdout.buffer.write({payload!r})"

        def query(args, **kwargs):
            if args[0] == "powershell":
                return _completed("", returncode=1)
            return run([sys.executable, "-c", child], **kwargs)

        with patch.object(wpt.subprocess, "run", side_effect=query) as helper, patch.object(
            threading, "excepthook"
        ) as thread_error:
            self.assertIsNone(wpt.windows_process_table())
        self.assertEqual(helper.call_count, 2)
        thread_error.assert_not_called()
        self.assertIsNone(wpt._cached_table)

    def test_fallback_shares_remaining_stop_deadline(self) -> None:
        clock = [10.0]

        def query(args, **kwargs):
            if args[0] != "powershell":
                self.assertEqual(kwargs["timeout"], 3.0)
                clock[0] = 11.25
                raise OSError("script host unavailable")
            self.assertEqual(kwargs["timeout"], 1.75)
            return _completed("[]", encoding="utf-8")

        with patch.object(wpt.time, "monotonic", side_effect=lambda: clock[0]), patch.object(
            wpt.subprocess, "run", side_effect=query
        ) as run:
            self.assertEqual(wpt.windows_process_table(deadline=13.0), {})
        self.assertEqual(run.call_count, 2)

    def test_native_timeout_does_not_grant_fallback_another_budget(self) -> None:
        clock = [10.0]

        def query(*args, **kwargs):
            clock[0] = 13.0
            raise subprocess.TimeoutExpired(cmd="cscript", timeout=3)

        with patch.object(wpt.time, "monotonic", side_effect=lambda: clock[0]), patch.object(
            wpt.subprocess, "run", side_effect=query
        ) as run:
            self.assertIsNone(wpt.windows_process_table(deadline=13.0))
        run.assert_called_once()
        self.assertIsNone(wpt._cached_table)

    def test_snapshot_completed_after_deadline_is_not_cached(self) -> None:
        clock = [10.0]

        def query(*args, **kwargs):
            clock[0] = 13.0
            return _completed("[]")

        with patch.object(wpt.time, "monotonic", side_effect=lambda: clock[0]), patch.object(
            wpt.subprocess, "run", side_effect=query
        ):
            self.assertIsNone(wpt.windows_process_table(deadline=13.0))
        self.assertIsNone(wpt._cached_table)

    def test_stop_deadline_bounds_a_real_slow_query(self) -> None:
        run = subprocess.run

        def slow_query(*args, **kwargs):
            return run([sys.executable, "-c", "import time; time.sleep(2); print('[]')"], **kwargs)

        started = time.monotonic()
        with patch.object(wpt.subprocess, "run", side_effect=slow_query) as query:
            self.assertIsNone(wpt.windows_process_table(deadline=started + 0.2))
        elapsed = time.monotonic() - started
        self.assertGreaterEqual(elapsed, 0.15)
        self.assertLess(elapsed, 1.25, "query must not spend the generic 20s allowance")
        query.assert_called_once()
        self.assertIsNone(wpt._cached_table)

    def test_expired_stop_budget_refuses_even_a_cached_snapshot(self) -> None:
        with patch.object(wpt, "_cached_table", {501: "owned command"}), patch.object(
            wpt, "_cached_at", 10.0
        ), patch.object(wpt.time, "monotonic", return_value=10.0), patch.object(
            wpt.subprocess, "run"
        ) as run:
            self.assertIsNone(wpt.windows_process_command(501, deadline=10.0))
        run.assert_not_called()

    def test_process_command_returns_none_for_unknown_pid(self) -> None:
        payload = '[{"ProcessId":10,"CommandLine":"a.exe"}]'
        with patch.object(wpt.subprocess, "run", return_value=_completed(payload)):
            self.assertEqual(wpt.windows_process_command(10), "a.exe")
            self.assertIsNone(wpt.windows_process_command(11))

    def test_process_command_propagates_unreadable_snapshot(self) -> None:
        with patch.object(wpt.subprocess, "run", return_value=_completed("", returncode=1)):
            self.assertIsNone(wpt.windows_process_command(10))

    def test_cold_command_query_filters_only_the_requested_pid(self) -> None:
        def query(args, **kwargs):
            self.assertEqual(args[-1], "501")
            script = Path(args[-2])
            self.assertEqual(script.read_text(encoding="ascii"), wpt._SCRIPT_HOST_QUERY)
            self.assertIn("WHERE ProcessId = ", script.read_text(encoding="ascii"))
            return _completed('[{"ProcessId":501,"CommandLine":"owned.exe"}]')

        with patch.object(wpt.subprocess, "run", side_effect=query) as run:
            self.assertEqual(wpt.windows_process_command(501), "owned.exe")
        run.assert_called_once()
        self.assertIsNone(wpt._cached_table)

    def test_partial_command_query_does_not_hide_other_daemons_from_discovery(self) -> None:
        with patch.object(wpt.subprocess, "run", side_effect=[
            _completed('[{"ProcessId":501,"CommandLine":"first.exe"}]'),
            _completed('[{"ProcessId":501,"CommandLine":"first.exe"},'
                       '{"ProcessId":502,"CommandLine":"second.exe"}]'),
        ]) as run:
            self.assertEqual(wpt.windows_process_command(501), "first.exe")
            self.assertEqual(wpt.windows_process_table(), {501: "first.exe", 502: "second.exe"})
        self.assertEqual(run.call_count, 2)

    def test_filtered_fallback_keeps_the_pid_and_remaining_deadline(self) -> None:
        clock = [10.0]

        def query(args, **kwargs):
            if args[0] != "powershell":
                self.assertEqual(args[-1], "501")
                self.assertEqual(kwargs["timeout"], 3.0)
                clock[0] = 11.25
                return _completed("disabled", returncode=1)
            self.assertIn("-Filter 'ProcessId = 501'", args[-1])
            self.assertEqual(kwargs["timeout"], 1.75)
            return _completed('[{"ProcessId":501,"CommandLine":"owned.exe"}]', encoding="utf-8")

        with patch.object(wpt.time, "monotonic", side_effect=lambda: clock[0]), patch.object(
            wpt.subprocess, "run", side_effect=query
        ):
            self.assertEqual(wpt.windows_process_command(501, deadline=13.0), "owned.exe")
        self.assertIsNone(wpt._cached_table)

    def test_filtered_query_finishing_after_deadline_is_not_ownership_evidence(self) -> None:
        clock = [10.0]

        def query(*args, **kwargs):
            clock[0] = 13.0
            return _completed('[{"ProcessId":501,"CommandLine":"owned.exe"}]')

        with patch.object(wpt.time, "monotonic", side_effect=lambda: clock[0]), patch.object(
            wpt.subprocess, "run", side_effect=query
        ):
            self.assertIsNone(wpt.windows_process_command(501, deadline=13.0))
        self.assertIsNone(wpt._cached_table)

    def test_command_query_rejects_noninteger_pid_before_starting_a_process(self) -> None:
        with patch.object(wpt.subprocess, "run") as run:
            for pid in (True, 0, -1, 501.0, "501 OR ProcessId = 502"):
                self.assertIsNone(wpt.windows_process_command(pid))
        run.assert_not_called()


class ProcessTableCacheTests(unittest.TestCase):
    """The cache exists for latency but must not change what callers observe."""

    def setUp(self) -> None:
        wpt.invalidate_process_table_cache()
        self.addCleanup(wpt.invalidate_process_table_cache)
        _without_native_reader(self)

    def test_repeated_reads_share_one_snapshot(self) -> None:
        payload = '[{"ProcessId":1,"CommandLine":"a.exe"}]'
        with patch.object(wpt.subprocess, "run", return_value=_completed(payload)) as run:
            wpt.windows_process_table()
            wpt.windows_process_table()
            wpt.windows_process_command(1)
        self.assertEqual(run.call_count, 1)

    def test_invalidation_forces_a_fresh_query(self) -> None:
        """A caller that just changed process state must be able to re-observe."""
        payload = '[{"ProcessId":1,"CommandLine":"a.exe"}]'
        with patch.object(wpt.subprocess, "run", return_value=_completed(payload)) as run:
            wpt.windows_process_table()
            wpt.invalidate_process_table_cache()
            wpt.windows_process_table()
        self.assertEqual(run.call_count, 2)

    def test_failures_are_not_cached(self) -> None:
        """Caching an unreadable snapshot would extend a transient failure."""
        with patch.object(wpt.subprocess, "run", return_value=_completed("", returncode=1)):
            self.assertIsNone(wpt.windows_process_table())
        payload = '[{"ProcessId":2,"CommandLine":"b.exe"}]'
        with patch.object(wpt.subprocess, "run", return_value=_completed(payload)):
            self.assertEqual(wpt.windows_process_table(), {2: "b.exe"})

    def test_callers_cannot_mutate_the_cached_snapshot(self) -> None:
        payload = '[{"ProcessId":1,"CommandLine":"a.exe"}]'
        with patch.object(wpt.subprocess, "run", return_value=_completed(payload)):
            first = wpt.windows_process_table()
            first[999] = "injected.exe"
            self.assertNotIn(999, wpt.windows_process_table())


class PlatformLockTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tempdir = TemporaryDirectory()
        self.path = Path(self.tempdir.name) / "test.lock"

    def tearDown(self) -> None:
        self.tempdir.cleanup()

    def test_exclusive_lock_round_trip(self) -> None:
        with self.path.open("a+") as handle:
            platform_locks.lock_exclusive(handle)
            platform_locks.unlock(handle)

    def test_nonblocking_lock_reports_acquisition(self) -> None:
        with self.path.open("a+") as handle:
            self.assertTrue(platform_locks.lock_exclusive_nonblocking(handle))
            platform_locks.unlock(handle)

    def test_context_manager_releases_on_exception(self) -> None:
        with self.path.open("a+") as handle:
            with self.assertRaises(RuntimeError):
                with platform_locks.exclusive_lock(handle):
                    raise RuntimeError("boom")
            # Releasing must have happened, so the lock is takeable again.
            self.assertTrue(platform_locks.lock_exclusive_nonblocking(handle))
            platform_locks.unlock(handle)

    def test_unlock_is_safe_when_not_held(self) -> None:
        """Teardown paths unlock defensively; a double unlock must not raise."""
        with self.path.open("a+") as handle:
            platform_locks.lock_exclusive(handle)
            platform_locks.unlock(handle)
            platform_locks.unlock(handle)


if __name__ == "__main__":
    unittest.main()
