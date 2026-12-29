from __future__ import annotations

import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from app.storage.db import MANUAL_CORRECTION_REASON, TrackerDatabase
from tests.support_cleanup import cleanup_temp_dir


class ClassificationCorrectionsTests(unittest.TestCase):
    """What the calendar corrected is what the next classification hears about."""

    def setUp(self) -> None:
        self.tempdir = TemporaryDirectory()
        self.db = TrackerDatabase(Path(self.tempdir.name) / "tracker.sqlite3")
        for index, (app, site, seconds) in enumerate([
            ("Orbit", None, 900), ("orbit", None, 600), ("Chat", None, 60), ("Safari", "docs.example.com", 300),
        ]):
            self.db.insert_segment({
                "started_at": f"2026-04-06T{9 + index:02d}:00:00+00:00", "ended_at": f"2026-04-06T{9 + index:02d}:20:00+00:00",
                "duration_seconds": seconds, "app_name": app, "site_domain": site,
            })
        self.ids = [row["id"] for row in self.db.fetch_timeline("2026-04-06")]

    def tearDown(self) -> None:
        self.db.close()
        cleanup_temp_dir(self.tempdir)

    def correct(self, indexes: list[int], at: str, category: str = "workspace", productivity: str = "focus",
                reason: str = MANUAL_CORRECTION_REASON, source: str = "manual") -> None:
        self.db.save_classifications([{
            "segmentId": self.ids[index], "category": category, "productivity": productivity, "source": source,
            "confidence": 1, "reason": reason, "inputFingerprint": f"test:{index}", "classifiedAt": at,
        } for index in indexes])

    def summary(self, since: str = "2026-04-01T00:00:00.000Z") -> list[tuple]:
        return [(row["surface"].lower(), row["category"], row["productivity"], row["count"])
                for row in self.db.get_classification_corrections(since)]

    def test_a_mixed_block_counts_only_for_the_app_that_fills_it(self) -> None:
        self.correct([0, 1, 2], "2026-04-06T15:00:00.000Z")
        self.assertEqual(self.summary(), [("orbit", "workspace", "focus", 1)])

    def test_counts_edits_not_the_records_in_them(self) -> None:
        self.correct([0, 1], "2026-04-06T15:00:00.000Z")
        self.assertEqual(self.summary(), [("orbit", "workspace", "focus", 1)])
        self.correct([1], "2026-04-06T15:01:00.000Z")
        self.assertEqual(self.summary(), [("orbit", "workspace", "focus", 2)])

    def test_names_the_site_and_the_latest_correction_first(self) -> None:
        self.correct([0], "2026-04-06T15:00:00.000Z")
        self.correct([3], "2026-04-06T16:00:00.000Z", "learning")
        self.assertEqual(self.summary(), [("docs.example.com", "learning", "focus", 1), ("orbit", "workspace", "focus", 1)])

    def test_undo_other_sources_and_old_corrections_do_not_count(self) -> None:
        self.correct([0], "2026-04-06T15:00:00.000Z")
        self.correct([0], "2026-04-06T15:01:00.000Z", "unknown", "neutral", "Classification correction undone.")
        self.correct([1], "2026-04-06T15:02:00.000Z", source="llm")
        self.correct([3], "2026-03-01T00:00:00.000Z")
        self.assertEqual(self.summary(), [])

    def test_correcting_again_replaces_the_earlier_value(self) -> None:
        self.correct([0], "2026-04-06T15:00:00.000Z", productivity="neutral")
        self.correct([0], "2026-04-06T15:01:00.000Z")
        self.assertEqual(self.summary(), [("orbit", "workspace", "focus", 1)])


if __name__ == "__main__":
    unittest.main()
