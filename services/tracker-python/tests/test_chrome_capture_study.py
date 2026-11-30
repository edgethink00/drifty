import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from app.tracker import chrome_capture_study as study_module
from app.tracker import macos_workspace as workspace
from app.tracker.capture_contract import Snapshot
from app.tracker.macos_capture import FrontmostApplication


class ChromeCaptureObservationTests(unittest.TestCase):
    def test_outcome_uses_the_time_budget_and_keeps_only_one_bucket(self):
        for site, denied, finish, expected in (
            (True, False, 103.0, "siteWithin3s"),
            (True, False, 103.8, "siteAfter3s"),
            (False, False, 104.0, "timeoutAt4s"),
            (False, True, 102.0, "permissionDenied"),
            (False, False, 102.0, "noSiteWithin3s"),
            (False, False, 103.5, "noSiteAfter3s"),
        ):
            with self.subTest(expected=expected):
                sample = study_module.ChromeCaptureObservation()
                sample.observe(has_site=site, denied=denied, finished=finish,
                               baseline_deadline=103.0, study_deadline=104.0)
                self.assertEqual(vars(sample), {"outcome": expected})

    def test_four_second_budget_only_for_chrome_during_a_study(self):
        for bundle, measuring, budget, expected in (
            ("com.google.Chrome", False, 3.0, None),
            ("com.google.Chrome", True, 4.0, "siteAfter3s"),
            ("com.google.Chrome.canary", True, 3.0, None),
            ("com.apple.Safari", True, 3.0, None),
            ("com.apple.finder", True, 3.0, None),
        ):
            with self.subTest(bundle=bundle, measuring=measuring):
                identity = FrontmostApplication("Fixture", bundle, 42)
                snapshot = Snapshot(observed_at="2026-11-30T00:00:00+00:00",
                                    app_name="Fixture", bundle_id=bundle, window_title="Fixture", source="accessibility",
                                    site_domain="fixture.test", site_url="https://fixture.test")
                probe = study_module.ChromeCaptureObservation() if measuring else None
                with patch.object(workspace.time, "monotonic", side_effect=[100.0, 103.25]), patch.object(
                    workspace, "read_frontmost_application", return_value=identity,
                ), patch.object(workspace.context_worker, "read", return_value=snapshot) as read:
                    self.assertIs(workspace.current_snapshot(False, chrome_study=probe), snapshot)
                self.assertEqual(read.call_args.kwargs["deadline"], 100.0 + budget)
                self.assertEqual(probe.outcome if probe else None, expected)


@unittest.skipUnless(hasattr(os, "O_NOFOLLOW"), "Study file handling requires Unix")
class ChromeCaptureStudyTests(unittest.TestCase):
    def setUp(self):
        fixture = TemporaryDirectory()
        self.addCleanup(fixture.cleanup)
        self.database = Path(fixture.name) / "tracker.sqlite3"
        self.study = study_module.ChromeCaptureStudy(self.database)
        clock_patch = patch.object(study_module.time, "time", return_value=1000.0)
        self.clock = clock_patch.start()
        self.addCleanup(clock_patch.stop)

    def test_manual_start_stop_and_aggregate_only_report(self):
        self.assertIsNone(self.study.active_session())
        self.assertFalse(self.study.path.exists())
        self.study.start(2)
        session = self.study.active_session()
        self.assertIsNotNone(session)
        with self.assertRaises(ValueError):
            self.study.start(2)
        self.study.record(session, "siteAfter3s")
        self.study.record(session, "timeoutAt4s")

        restarted = study_module.ChromeCaptureStudy(self.database)
        report = restarted.summary()
        self.assertEqual(set(report), {"active", "counts", "total"})
        self.assertEqual(set(report["counts"]), set(study_module.OUTCOMES))
        self.assertEqual(report["total"], 2)
        self.assertEqual(report["counts"]["siteAfter3s"], 1)
        self.assertEqual(report["counts"]["timeoutAt4s"], 1)
        self.assertEqual(self.study.path.stat().st_mode & 0o777, 0o600)
        self.assertNotIn(session, json.dumps(report))

        restarted.stop()
        self.study.record(session, "siteAfter3s")
        self.assertFalse(restarted.summary()["active"])
        self.assertEqual(restarted.summary()["total"], 2)

    def test_expiry_and_new_session_ignore_old_in_flight_sample(self):
        self.study.start(1)
        first = self.study.active_session()
        self.clock.return_value += 60
        self.assertIsNone(self.study.active_session())
        self.study.record(first, "timeoutAt4s")
        self.assertEqual(self.study.summary()["total"], 0)
        self.study.start(1)
        second = self.study.active_session()
        self.assertNotEqual(first, second)
        self.study.record(first, "siteAfter3s")
        self.study.record(second, "siteWithin3s")
        self.assertEqual(self.study.summary()["total"], 1)

    def test_study_scope_is_the_selected_database_in_a_shared_directory(self):
        self.study.start(1)
        other = study_module.ChromeCaptureStudy(self.database.with_name("other.sqlite3"))
        self.assertIsNone(other.active_session())

    def test_invalid_files_disable_measurement(self):
        self.study.path.parent.mkdir()
        self.study.path.write_bytes(b"[" * 2000)
        self.assertIsNone(self.study.active_session())
        self.study.path.unlink()
        os.mkfifo(self.study.path)
        self.assertIsNone(self.study.active_session())
