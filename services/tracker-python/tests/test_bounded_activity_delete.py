from datetime import datetime, timedelta, timezone
import unittest

from app.storage.bounded_activity_delete import RetainedActivity, subtract_activity_window


class BoundedActivityDeletionTests(unittest.TestCase):
    base = datetime(2026, 12, 26, 14, tzinfo=timezone.utc)

    def at(self, seconds):
        return self.base + timedelta(seconds=seconds)

    def test_whole_or_touching_rows_and_both_cut_edges(self):
        day_range = (self.at(600), self.at(1200))
        subtract = lambda a, b, d: subtract_activity_window(self.at(a), self.at(b), d, *day_range)
        self.assertIsNone(subtract(0, 600, 600))
        self.assertIsNone(subtract(1200, 1800, 600))
        self.assertEqual(subtract(600, 1200, 600), ())
        self.assertEqual(subtract(0, 780, 780), (RetainedActivity(self.at(0), self.at(600), 600),))
        self.assertEqual(subtract(1080, 1500, 420), (RetainedActivity(self.at(1200), self.at(1500), 300),))
        self.assertEqual(subtract(0, 1800, 900), (
            RetainedActivity(self.at(0), self.at(600), 300),
            RetainedActivity(self.at(1200), self.at(1800), 300),
        ))

    def test_first_capture_sample_extends_forward_beyond_a_point_timestamp(self):
        self.assertEqual(
            subtract_activity_window(self.at(599), self.at(599), 5, self.at(600), self.at(602)),
            (RetainedActivity(self.at(599), self.at(600), 1), RetainedActivity(self.at(602), self.at(604), 2)),
        )
        self.assertEqual(subtract_activity_window(self.at(600), self.at(600), 0, self.at(600), self.at(602)), ())
        self.assertIsNone(subtract_activity_window(self.at(602), self.at(602), 0, self.at(600), self.at(602)))

    def test_subsecond_edges_never_regrow_into_the_gap(self):
        start, end = self.at(600), self.at(601)
        first, last = self.at(599.7), self.at(601.7)
        pieces = subtract_activity_window(first, last, 2, start, end)
        self.assertEqual(pieces, (RetainedActivity(first, start, 0), RetainedActivity(end, last, 0)))
        for piece in pieces:
            self.assertIsNone(subtract_activity_window(piece.started_at, piece.ended_at, piece.duration_seconds, start, end))

    def test_boundaries_are_absolute_across_the_repeated_dst_hour(self):
        dt = datetime.fromisoformat
        pieces = subtract_activity_window(
            dt("2026-11-01T01:15:00-04:00"), dt("2026-11-01T01:45:00-05:00"), 5400,
            dt("2026-11-01T01:30:00-04:00"), dt("2026-11-01T01:30:00-05:00"),
        )
        self.assertEqual(pieces, (
            RetainedActivity(dt("2026-11-01T05:15:00+00:00"), dt("2026-11-01T05:30:00+00:00"), 900),
            RetainedActivity(dt("2026-11-01T06:30:00+00:00"), dt("2026-11-01T06:45:00+00:00"), 900),
        ))

    def test_invalid_or_unqualified_bounds_fail_closed(self):
        with self.assertRaises(ValueError):
            subtract_activity_window(self.at(0), self.at(1800), 100, self.at(700), self.at(600))
        with self.assertRaises(ValueError):
            subtract_activity_window(self.at(0), self.at(1800), 100, self.at(600).replace(tzinfo=None), self.at(700))
