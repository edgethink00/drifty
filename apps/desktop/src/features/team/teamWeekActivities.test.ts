import type { ActivitySegment, TeamProjectAssignmentRecord } from "@drifty/domain";
import { describe, expect, it } from "vitest";

import { groupTeamWeekActivities, recordedCells, suggestTeamProject, teamWeekActivities, unassignedByDay, withActivityProject } from "./teamWeekActivities";
import type { TeamProject } from "./teamTypes";
import { teamWeekCellKey } from "./teamWeekDraft";

const segment = (id: string, day: string, seconds: number, extra: Partial<ActivitySegment> = {}) => ({
  id, startedAt: new Date(day + "T10:00:00").toISOString(), endedAt: new Date(new Date(day + "T10:00:00").getTime() + seconds * 1000).toISOString(), durationSeconds: seconds, appName: "Editor", ...extra,
}) as ActivitySegment;
const assign = (segmentId: string, teamProjectId: string | null) => ({ segmentId, teamProjectId, source: "ai" }) as TeamProjectAssignmentRecord;
const read = (activity: ActivitySegment[], assignments: TeamProjectAssignmentRecord[], openDays = ["2026-01-05"]) => teamWeekActivities({ activity, assignments, windowAssignments: [], startOfDayMinutes: 0, projectIds: new Set(["site", "tiny"]), openDays });
const project = (id: string, anchors: TeamProject["anchors"] = []): TeamProject => ({ id, organization_id: "t", name: id, description: "", color: "#777777", status: "active", anchors, can_manage: true, created_at: "", updated_at: "" });

describe("what a week's hours are made of", () => {
  it("drafts from this team's assignments on open days, to the minute, leaving another team's time out", () => {
    const items = read(
      [segment("1", "2026-01-05", 3590), segment("2", "2026-01-06", 1800), segment("3", "2026-01-05", 900), segment("4", "2026-01-05", 20), segment("5", "2026-01-05", 600)],
      [assign("1", "site"), assign("2", "site"), assign("3", "other-team"), assign("4", "tiny")],
    );
    expect(recordedCells(items)).toEqual({ [teamWeekCellKey("site", "2026-01-05")]: 3600 });
    expect(unassignedByDay(items)).toEqual({ "2026-01-05": 600 });
    expect(items.map((item) => item.segmentId)).toEqual(["1", "4", "5"]);
  });

  it("moves a record's time from one cell to another without losing any", () => {
    const items = read([segment("1", "2026-01-05", 3600), segment("2", "2026-01-05", 1800)], [assign("1", "site")]);
    const moved = withActivityProject(items, new Set(["2"]), "site");
    expect(recordedCells(moved)).toEqual({ [teamWeekCellKey("site", "2026-01-05")]: 5400 });
    expect(unassignedByDay(moved)).toEqual({});
  });

  it("folds short activities of one app into a row that keeps their total", () => {
    const names = ["Alpha notes", "Beta notes", "Gamma notes"];
    const items = read([segment("1", "2026-01-05", 1200, { windowTitle: "Long draft" }), ...names.map((windowTitle, index) => segment(String(index + 2), "2026-01-05", 120, { windowTitle }))], []);
    const groups = groupTeamWeekActivities(items);
    expect(groups.map((group) => [group.folded, group.seconds])).toEqual([[0, 1200], [3, 360]]);
    expect(groups.reduce((sum, group) => sum + group.items.length, 0)).toBe(items.length);
  });

  it("suggests by the team's own rule, else where the same name already is, and never between two", () => {
    const items = read([segment("1", "2026-01-05", 1200, { windowTitle: "Harbor site draft" }), segment("2", "2026-01-05", 900, { windowTitle: "Harbor site draft" }), segment("3", "2026-01-05", 900, { windowTitle: "Other" })], [assign("1", "tiny")]);
    const loose = groupTeamWeekActivities(items.filter((item) => item.projectId === null));
    const harbor = loose.find((group) => group.title?.includes("Harbor"))!;
    const other = loose.find((group) => !group.title?.includes("Harbor"))!;
    const rule = [{ kind: "keyword", value: "harbor" }] as unknown as TeamProject["anchors"];
    expect(suggestTeamProject(harbor, [project("site", rule), project("tiny")], items)?.id).toBe("site");
    expect(suggestTeamProject(harbor, [project("site"), project("tiny")], items)?.id).toBe("tiny");
    expect(suggestTeamProject(harbor, [project("site", rule), project("tiny", rule)], items)).toBeNull();
    expect(suggestTeamProject(other, [project("site"), project("tiny")], items)).toBeNull();
  });
});
