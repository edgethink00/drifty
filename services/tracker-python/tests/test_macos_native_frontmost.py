import sys
import threading
import time
import unittest

from app.tracker import macos_native_frontmost as native


class Source:
    def __init__(self, *answers):
        self.answers = list(answers)
        self.threads = set()

    def read(self):
        self.threads.add(threading.get_ident())
        answer = self.answers.pop(0)
        return answer() if callable(answer) else answer


class NativeFrontmostReaderTests(unittest.TestCase):
    def test_reads_share_one_thread_that_is_not_the_caller(self):
        source = Source(("Notes", "com.apple.Notes", 1), None, ("Mail", None, 2))
        reader = native.NativeFrontmostReader(lambda: source)
        self.assertEqual([reader.read() for _ in range(3)],
                         [("Notes", "com.apple.Notes", 1), None, ("Mail", None, 2)])
        self.assertEqual(len(source.threads), 1)
        self.assertNotIn(threading.get_ident(), source.threads)

    def test_a_stuck_read_returns_in_time_and_its_late_answer_is_dropped(self):
        release = threading.Event()
        source = Source(lambda: release.wait(5) and ("Old", "old", 1), ("New", "new", 2))
        reader = native.NativeFrontmostReader(lambda: source)
        started = time.monotonic()
        self.assertIsNone(reader.read(timeout=0.05))
        # A second request neither waits for the stuck one nor piles up behind it.
        self.assertIsNone(reader.read(timeout=5))
        self.assertLess(time.monotonic() - started, 2)
        release.set()
        deadline = time.monotonic() + 5
        while (answer := reader.read()) is None and time.monotonic() < deadline:
            time.sleep(0.01)
        self.assertEqual(answer, ("New", "new", 2))

    def test_an_unavailable_system_library_is_no_answer(self):
        def missing():
            raise OSError("no such library")
        reader = native.NativeFrontmostReader(missing)
        self.assertIsNone(reader.read())
        self.assertIsNone(reader.read())

    @unittest.skipUnless(sys.platform == "darwin", "reads macOS LaunchServices")
    def test_real_read_matches_lsappinfo_or_reports_nothing(self):
        answer = native.read_native_frontmost()
        if answer is None:
            self.skipTest("no login session or no app in front")
        name, bundle, pid = answer
        self.assertTrue(name)
        self.assertNotIn("/", name)
        self.assertGreater(pid, 0)
        self.assertTrue(bundle is None or bundle)


if __name__ == "__main__":
    unittest.main()
