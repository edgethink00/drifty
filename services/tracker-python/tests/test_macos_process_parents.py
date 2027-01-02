from __future__ import annotations

import errno
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from app.tracker import macos_audio_activity
from app.tracker.macos_audio_activity import FrontmostProcess, process_is_owned_by_frontmost, process_rows
from app.tracker.macos_process_parents import ProcBsdShortInfo, native_parent_reader, read_parents


class ReadParentsTests(unittest.TestCase):
    def test_reads_only_the_given_processes_and_their_ancestors(self) -> None:
        table = {30: 20, 20: 10, 10: 1, 99: 1}
        asked: list[int] = []

        def parent(pid: int) -> int | None:
            asked.append(pid)
            return table.get(pid)

        self.assertEqual(read_parents([30, 20], parent), {30: 20, 20: 10, 10: 1})
        self.assertNotIn(99, asked)
        self.assertNotIn(1, asked)

    def test_a_process_that_is_gone_has_no_row(self) -> None:
        self.assertEqual(read_parents([30, 40], {30: 20}.get), {30: 20})

    def test_a_loop_of_parents_ends(self) -> None:
        self.assertEqual(read_parents([30], {30: 20, 20: 30}.get), {30: 20, 20: 30})

    def test_a_number_reused_between_two_reads_is_not_trusted(self) -> None:
        # 20 exits after 30 was read, and 20 then names a child of the front app (397).
        first = {30: 20, 20: 397, 397: 1}

        def parent(pid: int) -> int | None:
            return first.pop(pid) if first else {30: 1, 20: 397, 397: 1}[pid]

        self.assertEqual(read_parents([30], parent), {30: 1})

    def test_an_answer_that_keeps_changing_is_unknown(self) -> None:
        numbers = iter(range(1000, 2000))
        with self.assertRaises(OSError):
            read_parents([30], lambda pid: next(numbers) if pid == 30 else None)

    def test_an_unreadable_process_is_unknown(self) -> None:
        def denied(pid: int) -> int | None:
            raise OSError(errno.EPERM, "denied")

        with self.assertRaises(OSError):
            read_parents([30], denied)


class ProcessRowsTests(unittest.TestCase):
    def rows(self, front: FrontmostProcess, command: str | None):
        with patch.object(macos_audio_activity, "native_parent_reader", lambda: {900: 1}.get), \
                patch.object(macos_audio_activity, "macos_process_command", return_value=command) as read:
            return process_rows(frozenset({900}), front), read

    def test_safari_helper_is_owned_by_its_path_only_when_readable(self) -> None:
        safari = FrontmostProcess(723, "com.apple.Safari", "/Applications/Safari.app")
        for command, owned in (
            ("/Applications/Safari.app/Contents/XPCServices/Helper", True),
            ("/System/Library/Helper", False),
            (None, False),
        ):
            rows, _ = self.rows(safari, command)
            self.assertEqual(process_is_owned_by_frontmost(900, safari, rows), owned)

    def test_other_apps_never_have_command_lines_read(self) -> None:
        chrome = FrontmostProcess(397, "com.google.Chrome", "/Applications/Google Chrome.app")
        rows, read = self.rows(chrome, "/Applications/Google Chrome.app/Contents/Helper")
        self.assertFalse(process_is_owned_by_frontmost(900, chrome, rows))
        read.assert_not_called()


@unittest.skipUnless(sys.platform == "darwin", "macOS process records")
class NativeParentTests(unittest.TestCase):
    def test_reads_own_child_exited_child_and_another_accounts_process(self) -> None:
        parent = native_parent_reader()
        self.assertEqual(parent(os.getpid()), os.getppid())
        self.assertEqual(parent(1), 0)
        child = subprocess.Popen(["/bin/sleep", "60"])
        try:
            self.assertEqual(parent(child.pid), os.getpid())
        finally:
            child.kill()
            child.wait()
        self.assertIsNone(parent(child.pid))

    @unittest.skipUnless(shutil.which("clang"), "clang")
    def test_record_layout_matches_the_system_headers(self) -> None:
        names = [name for name, _ in ProcBsdShortInfo._fields_]
        source = "#include <stdio.h>\n#include <stddef.h>\n#include <libproc.h>\nint main(void){" + "".join(
            f'printf("%zu ", offsetof(struct proc_bsdshortinfo, {name}));' for name in names
        ) + 'printf("%zu %d", sizeof(struct proc_bsdshortinfo), PROC_PIDT_SHORTBSDINFO);}'
        with tempfile.TemporaryDirectory() as directory:
            binary = Path(directory) / "layout"
            subprocess.run(["clang", "-x", "c", "-", "-o", str(binary)], input=source, text=True,
                           check=True, capture_output=True, timeout=120)
            found = subprocess.run([str(binary)], capture_output=True, text=True, check=True, timeout=60).stdout
        expected = [getattr(ProcBsdShortInfo, name).offset for name in names]
        self.assertEqual([int(part) for part in found.split()], [*expected, 64, 13])


if __name__ == "__main__":
    unittest.main()
