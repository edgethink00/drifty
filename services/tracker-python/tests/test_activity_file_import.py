from __future__ import annotations

import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from app.storage.db import TrackerDatabase
from app.storage.external_history import EXTERNAL_HISTORY_SOURCE, activity_import
from app.storage.live_tail import fetch_live_tail
from app.tracker.activity_file_import import ImportErrorCode, parse_activity_file

RIZE_HEADER = "Start Time,End Time,Title,URL,Bundle Id,App Name,Category\n"
RIZE = RIZE_HEADER + '2026-08-08T10:00:00+09:00,2026-08-08T10:30:00+09:00,"QA, 작업",https://example.invalid/page?private=1,test.writer,Example Writer,Work\n'
RESCUE = '"2026-08-08 10:00:00 -0700","Example Editor","No Details","Development","Editor","586"\n'


class ActivityFileParserTests(unittest.TestCase):
    def test_rize_header_only_and_quoted_bom_real_shape(self):
        self.assertEqual(parse_activity_file("rize", RIZE_HEADER, None).records, [])
        result = parse_activity_file("rize", "\ufeff" + RIZE, None)
        self.assertEqual(result.invalid, 0)
        row, = result.records
        self.assertEqual((row.end - row.start, row.title, row.domain), (1800, "QA, 작업", "example.invalid"))
        with self.assertRaisesRegex(ImportErrorCode, "wrong_format"):
            parse_activity_file("rize", "Project,Start,End,Total\nExample,2026-08-08,2026-08-08,2", None)

    def test_site_and_timestamp_location_are_never_guessed(self):
        data = RIZE_HEADER + "2026-08-08 10:00:00,2026-08-08 10:30:00,Proof,,test.writer,Writer,\n"
        with self.assertRaisesRegex(ImportErrorCode, "timezone_required"):
            parse_activity_file("rize", data, None)
        parsed = parse_activity_file("rize", data, "Asia/Seoul")
        self.assertEqual(parsed.records[0].start, parse_activity_file("rize", RIZE, None).records[0].start)
        ambiguous = data.replace("2026-08-08 10:", "2025-11-02 01:")
        self.assertEqual(parse_activity_file("rize", ambiguous, "America/New_York").invalid, 1)

    def test_activitywatch_intersects_afk_and_browser_on_same_host(self):
        def event(time, duration, **data):
            return {"timestamp": f"2026-08-08T01:{time}Z", "duration": duration, "data": data}

        buckets = {
            "aw-watcher-window_sandbox": {"type": "currentwindow", "events": [
                event("00:00", 120, app="Google Chrome", title="Browser"),
            ]},
            "aw-watcher-afk_sandbox": {"type": "afkstatus", "events": [
                event("00:30", 60, status="not-afk"), event("01:30", 30, status="afk"),
            ]},
            "aw-watcher-web-chrome_sandbox": {"type": "web.tab.current", "events": [
                event("00:50", 20, url="https://example.invalid/doc", title="Doc", incognito=False),
            ]},
        }
        parsed = parse_activity_file("activitywatch", json.dumps({"buckets": buckets}), None)
        self.assertEqual([(row.end - row.start, row.domain) for row in parsed.records], [
            (20, ""), (20, "example.invalid"), (20, ""),
        ])
        del buckets["aw-watcher-afk_sandbox"]
        with self.assertRaisesRegex(ImportErrorCode, "activitywatch_missing_afk"):
            parse_activity_file("activitywatch", json.dumps({"buckets": buckets}), None)

    def test_timing_manictime_and_drifty_use_exact_intervals(self):
        samples = [
            ("timing", "Application,Start Date,End Date,Title\nDraft Editor,2026-08-08T10:00:00Z,2026-08-08T10:02:00Z,Draft", 120),
            ("timing", json.dumps([{"application": "Draft Editor", "startDate": "2026-08-08T10:00:00Z",
                                    "endDate": "2026-08-08T10:02:00Z"}]), 120),
            ("manictime", "Group;Name;Start;End;Duration\nDraft Editor;Draft;2026-08-08T10:00:00Z;2026-08-08T10:02:00Z;00:02:00", 120),
            ("drifty", json.dumps({"app": "Drifty", "records": [{"app": "Draft Editor", "started_at": "2026-08-08T10:00:00Z",
                        "ended_at": "2026-08-08T10:02:00Z", "duration_seconds": 99}]}), 99),
        ]
        for provider, contents, seconds in samples:
            with self.subTest(provider=provider):
                row, = parse_activity_file(provider, contents, None).records
                self.assertEqual(row.recorded_seconds or (row.end - row.start), seconds)
        summary = "Application,Start Date,End Date\nDraft Editor,2026-08-08,2026-08-09"
        self.assertEqual(parse_activity_file("timing", summary, "UTC").records, [])

    def test_rescuetime_totals_are_not_timeline_records(self):
        for sample, timezone in [
            (RESCUE, None),
            ("Date,Time Spent (seconds),Activity\n2026-08-08,586,Example Editor", "UTC"),
        ]:
            result = parse_activity_file("rescuetime", sample, timezone)
            self.assertEqual(result.records, [])
            self.assertEqual([(row.app, row.seconds) for row in result.totals], [("Example Editor", 586)])

    def test_source_categories_read_as_drifty_categories(self):
        def rize(name):
            data = RIZE_HEADER + f"2026-08-08T10:00:00Z,2026-08-08T10:30:00Z,Doc,,test.writer,Writer,{name}\n"
            row, = parse_activity_file("rize", data, None).records
            return row.category, row.productivity

        self.assertEqual(rize("Work"), ("workspace", "focus"))
        self.assertEqual(rize("Social Media"), ("social_media", "drift"))
        self.assertEqual(rize("Messaging"), ("communication", "neutral"))
        self.assertEqual(rize("Miscellaneous"), ("", ""))

        def drifty(category, productivity):
            data = json.dumps({"app": "Drifty", "records": [{
                "app": "Editor", "started_at": "2026-08-08T10:00:00Z", "ended_at": "2026-08-08T10:02:00Z",
                "duration_seconds": 120, "category": category, "productivity": productivity,
            }]})
            row, = parse_activity_file("drifty", data, None).records
            return row.category, row.productivity

        self.assertEqual(drifty("entertainment", "drift"), ("entertainment", "drift"))
        self.assertEqual(drifty("Work", "focus"), ("", ""))
        self.assertEqual(drifty("workspace", "busy"), ("", ""))


class ActivityFileStorageTests(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.db = TrackerDatabase(Path(directory.name) / "tracker.sqlite3")
        self.addCleanup(self.db.close)
        self.query = {"contents": RIZE, "provider": "rize"}

    def import_file(self, query):
        preview = activity_import(self.db, {**query, "action": "preview"})
        self.assertGreater(preview["count"], 0)
        applied = activity_import(self.db, {**query, "action": "apply", "plan": preview["plan"]})
        self.assertEqual(applied["seconds"], preview["seconds"])
        return applied

    def capture(self, second="01:10:00"):
        self.db.insert_segment({
            "started_at": f"2026-08-08T{second}+00:00", "ended_at": "2026-08-08T01:20:00+00:00",
            "duration_seconds": 600, "app_name": "Existing editor", "source": "accessibility",
        })

    def test_import_clips_around_existing_records_and_can_undo_only_its_batch(self):
        self.capture()
        result = self.import_file(self.query)
        self.assertEqual((result["count"], result["seconds"], result["overlap"]), (2, 1200, 1))
        self.assertEqual(activity_import(self.db, {**self.query, "action": "preview"})["count"], 0)
        rows = self.db.fetch_timeline("2026-08-08")
        self.assertEqual([row["appName"] for row in rows], ["Example Writer", "Existing editor", "Example Writer"])
        self.assertIsNone(rows[0]["siteUrl"])
        self.assertEqual(rows[0]["source"], EXTERNAL_HISTORY_SOURCE)
        self.assertEqual(len(self.db.fetch_unclassified_segments()), 1)
        self.assertEqual(len(fetch_live_tail(self.db, None, None, None, None)), 1)
        outbox = self.db.get_sync_outbox(0)
        self.assertEqual(len(outbox["items"]), 1)
        legacy_candidates = self.db.connect().execute(
            "SELECT id FROM activity_segments WHERE origin_device_id IS NULL AND segment_uid IS NOT NULL",
        ).fetchall()
        self.assertEqual(len(legacy_candidates), 1)
        self.assertEqual(activity_import(self.db, {"action": "remove", "batchId": result["batchId"]})["removed"], 2)
        self.assertEqual([row["appName"] for row in self.db.fetch_timeline("2026-08-08")], ["Existing editor"])
        self.assertFalse(self.db.get_pending_sync_deletions())

    def test_rechecks_write_plan_before_apply_and_honors_exclusions(self):
        preview = activity_import(self.db, {**self.query, "action": "preview"})
        self.capture()
        with self.assertRaisesRegex(ImportErrorCode, "preview_changed"):
            activity_import(self.db, {**self.query, "action": "apply", "plan": preview["plan"]})
        self.db.save_excluded_app("site:example.invalid", "example.invalid")
        rebound = activity_import(self.db, {**self.query, "action": "preview"})
        self.assertEqual((rebound["count"], rebound["excluded"]), (0, 1))

    def test_rescuetime_is_local_and_existing_history_deletion_removes_its_totals(self):
        query = {"contents": RESCUE, "provider": "rescuetime"}
        result = self.import_file(query)
        self.assertEqual(self.db.fetch_timeline("2026-08-08"), [])
        self.assertEqual(activity_import(self.db, {**query, "action": "preview"})["count"], 0)
        batch = {"batchId": result["batchId"]}
        self.assertEqual(activity_import(self.db, {"action": "report", **batch})["apps"], [
            {"app": "Example Editor", "seconds": 586},
        ])
        self.assertEqual(activity_import(self.db, {"action": "list"})["batches"][0]["count"], 1)
        self.assertEqual(self.db.delete_history_range(scopes={"activity": True}, dry_run=True)["activitySegments"], 1)
        self.assertEqual(self.db.delete_history_range(scopes={"activity": True})["activitySegments"], 1)
        self.assertEqual(activity_import(self.db, {"action": "list"}), {"batches": []})
        self.assertFalse(self.db.get_pending_sync_deletions())

    def test_file_classification_is_kept_locally_and_undone_with_the_import(self):
        preview = activity_import(self.db, {**self.query, "action": "preview"})
        self.assertEqual(preview["classifiedSeconds"], preview["seconds"])
        result = self.import_file(self.query)
        conn = self.db.connect()
        rows = conn.execute("""
            SELECT c.category, c.productivity, c.source, c.confidence, s.sync_seq, s.segment_uid
            FROM activity_classifications AS c JOIN activity_segments AS s ON s.id = c.segment_id
        """).fetchall()
        self.assertEqual([tuple(row) for row in rows], [("workspace", "focus", "import", 0.6, 0, None)])
        self.assertEqual(self.db.get_sync_outbox(0)["items"], [])
        # Drifty does not keep the file, so refreshing or a rule never discards it.
        self.db.refresh_non_ai_classifications()
        rule = self.db.save_classification_rule(dict(
            targetKind="app", targetValue="Example Writer", category="learning", productivity="neutral",
        ))
        self.db.apply_classification_rules()
        self.db.delete_classification_rule(rule["id"])
        self.assertEqual(tuple(conn.execute("SELECT category, source FROM activity_classifications").fetchone()), ("workspace", "import"))
        activity_import(self.db, {"action": "remove", "batchId": result["batchId"]})
        self.assertEqual(conn.execute("SELECT count(*) FROM activity_classifications").fetchone()[0], 0)


if __name__ == "__main__":
    unittest.main()
