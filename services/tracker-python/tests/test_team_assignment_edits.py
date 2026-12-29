import tempfile
import unittest
from pathlib import Path

from app.storage.db import TrackerDatabase


class TeamAssignmentEditTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.db = TrackerDatabase(Path(self.directory.name) / "tracker.sqlite3")
        self.addCleanup(lambda: self.db.close())
        for app in ["Code", "Chrome"]:
            self.db.insert_segment({"started_at": "2026-04-06T09:00:00Z", "ended_at": "2026-04-06T09:03:00Z",
                                    "duration_seconds": 180, "app_name": app})
        self.ids = [row["id"] for row in self.db.fetch_timeline("2026-04-06")]
        self.db.upsert_team_projects("org", [{"id": "site", "name": "Site", "description": ""}, {"id": "app", "name": "App", "description": ""}])

    def projects(self):
        return {row["segmentId"]: (row["teamProjectId"], row["source"]) for row in self.db.get_team_project_assignments()}

    def apply(self, project, ids=None):
        return self.db.edit_team_project_assignments({"action": "apply", "segmentIds": ids or self.ids, "teamProjectId": project})

    def test_undo_restores_the_ai_result_and_the_missing_one(self):
        self.db.save_team_project_assignments([{"segmentId": self.ids[0], "teamProjectId": "app", "source": "ai", "confidence": 0.7}])
        before = self.db.get_team_project_assignments()
        result = self.apply("site")
        self.assertEqual(result["saved"], 2)
        self.assertEqual(set(self.projects().values()), {("site", "manual")})
        self.db.edit_team_project_assignments({"action": "undo", "undo": result["undo"]})
        self.assertEqual(self.db.get_team_project_assignments(), before)

    def test_personal_projects_are_untouched_and_ai_does_not_take_it_back(self):
        own = self.db.save_project({"name": "Mine", "description": ""})["id"]
        self.db.save_project_assignments([{"segmentId": self.ids[0], "projectId": own, "source": "ai"}])
        self.apply("site")
        self.db.save_team_project_assignments([{"segmentId": self.ids[0], "teamProjectId": "app", "source": "ai"}])
        self.assertEqual(self.projects()[self.ids[0]], ("site", "manual"))
        self.assertEqual(self.db.get_project_assignments()[0]["projectId"], own)

    def test_a_bad_record_or_project_changes_nothing(self):
        for project, ids in (("site", [self.ids[0], "999999"]), ("gone", self.ids), ("site", ["1 OR 1"])):
            with self.assertRaises(ValueError):
                self.apply(project, ids)
        self.assertEqual(self.projects(), {})

    def test_an_older_undo_does_not_overwrite_a_later_choice(self):
        first = self.apply("site")
        self.apply("app", [self.ids[1]])
        with self.assertRaises(ValueError):
            self.db.edit_team_project_assignments({"action": "undo", "undo": first["undo"]})
        self.assertEqual(self.projects()[self.ids[0]][0], "site")
        self.assertEqual(self.projects()[self.ids[1]][0], "app")
