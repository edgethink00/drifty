import type { ActivitySegment } from "@drifty/domain";
import { describe, expect, it } from "vitest";

import { formatTeamWeekHours, parseTeamWeekHours, recordedTeamWeek, sameTeamWeek, teamWeekCellKey, teamWeekDays, teamWeekEntries, teamWeekOpenDays, teamWeekOverfullDay, teamWeekStart, withTeamWeekEdits } from "./teamWeekDraft";

const WEEK = "2026-01-05";

describe("the week a team receives", () => {
  it("runs Monday to Sunday, across a year's end too", () => {
    expect(["2026-01-05", "2026-01-08", "2026-01-11"].map(teamWeekStart)).toEqual([WEEK, WEEK, WEEK]);
    expect(teamWeekStart("2026-01-01")).toBe("2025-12-29");
    expect(teamWeekDays("2025-12-29")).toEqual(["2025-12-29", "2025-12-30", "2025-12-31", "2026-01-01", "2026-01-02", "2026-01-03", "2026-01-04"]);
  });

  it("opens only days since the person joined and the team began, up to today", () => {
    expect(teamWeekOpenDays(WEEK, { today: "2026-01-08", joinedDay: "2025-01-01", sharedFrom: "2026-01-07" })).toEqual(["2026-01-07", "2026-01-08"]);
    expect(teamWeekOpenDays(WEEK, { today: "2026-02-01", joinedDay: "2026-01-10", sharedFrom: "2026-01-07" })).toEqual(["2026-01-10", "2026-01-11"]);
    expect(teamWeekOpenDays(WEEK, { today: "2026-02-01", joinedDay: "2026-01-20", sharedFrom: null })).toEqual([]);
  });

  it("reads hours as people type them and refuses the rest", () => {
    expect(["1:30", "1.5", "1,5", "1h 30m", "90m", "1h", "", "24", "0:05"].map(parseTeamWeekHours)).toEqual([5400, 5400, 5400, 5400, 5400, 3600, 0, 86400, 300]);
    expect(["abc", "-1", "25", "24:01", "1:75", "1:30pm", "NaN", "1e3"].map(parseTeamWeekHours)).toEqual(Array(8).fill(null));
    for (const seconds of [60, 3600, 5400, 86400]) expect(parseTeamWeekHours(formatTeamWeekHours(seconds))).toBe(seconds);
  });

  it("drafts from this team's assignments on open days, to the minute", () => {
    const segment = (id: string, day: string, seconds: number, extra: Partial<ActivitySegment> = {}) => ({
      id, startedAt: new Date(day + "T10:00:00").toISOString(), endedAt: new Date(new Date(day + "T10:00:00").getTime() + seconds * 1000).toISOString(), durationSeconds: seconds, appName: "Editor", ...extra,
    }) as ActivitySegment;
    const assign = (segmentId: string, teamProjectId: string) => ({ segmentId, teamProjectId, source: "ai" as const });
    const cells = recordedTeamWeek({
      activity: [segment("a", "2026-01-05", 3590), segment("b", "2026-01-06", 1800), segment("c", "2026-01-05", 900), segment("d", "2026-01-05", 20)],
      assignments: [assign("a", "site"), assign("b", "site"), assign("c", "other-team"), assign("d", "tiny")],
      windowAssignments: [], startOfDayMinutes: 0, projectIds: new Set(["site", "tiny"]), openDays: ["2026-01-05"],
    });
    expect(cells).toEqual({ [teamWeekCellKey("site", "2026-01-05")]: 3600 });
  });

  it("sends exactly the shown cells on open days, with a cleared cell left out", () => {
    const key = (project: string, day: string) => teamWeekCellKey(project, day);
    const cells = withTeamWeekEdits(
      { [key("site", "2026-01-05")]: 3600, [key("site", "2026-01-06")]: 1800, [key("gone", "2026-01-05")]: 60 },
      { [key("site", "2026-01-06")]: 0, [key("app", "2026-01-05")]: 7200, [key("app", "2026-01-09")]: 60 },
    );
    const entries = teamWeekEntries(cells, ["site", "app"], ["2026-01-05", "2026-01-06"]);
    expect(entries).toEqual([
      { project_id: "site", activity_date: "2026-01-05", seconds: 3600 },
      { project_id: "app", activity_date: "2026-01-05", seconds: 7200 },
    ]);
    expect(sameTeamWeek(entries, [...entries].reverse())).toBe(true);
    expect(sameTeamWeek(entries, entries.slice(1))).toBe(false);
    expect(teamWeekOverfullDay({ [key("site", WEEK)]: 80000, [key("app", WEEK)]: 7000 }, ["site", "app"], teamWeekDays(WEEK))).toBe(WEEK);
  });
});
