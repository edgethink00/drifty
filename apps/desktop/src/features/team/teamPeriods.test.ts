import { describe, expect, it } from "vitest";

import { calendarTeamAnchor, calendarTeamOffset, calendarTeamWindow, firstTeamOffset } from "./teamPeriods";

const TODAY = "2026-01-07"; // Wednesday

describe("a confirm-first team's periods", () => {
  it("are whole weeks and calendar months, across a year's end", () => {
    expect(calendarTeamWindow("daily", 1, TODAY)).toEqual({ start_date: "2026-01-06", end_date: "2026-01-06" });
    expect(calendarTeamWindow("weekly", 0, TODAY)).toEqual({ start_date: "2026-01-05", end_date: "2026-01-11" });
    expect(calendarTeamWindow("weekly", 1, TODAY)).toEqual({ start_date: "2025-12-29", end_date: "2026-01-04" });
    expect(calendarTeamWindow("monthly", 1, TODAY)).toEqual({ start_date: "2025-12-01", end_date: "2025-12-31" });
    expect(calendarTeamWindow("monthly", 11, TODAY)).toEqual({ start_date: "2025-02-01", end_date: "2025-02-28" });
  });

  it("find the window holding a day", () => {
    for (const period of ["daily", "weekly", "monthly"] as const) {
      for (const offset of [0, 1, 5]) expect(calendarTeamOffset(period, calendarTeamWindow(period, offset, TODAY).start_date, TODAY)).toBe(offset);
    }
  });

  it("change period around the finished week, not one still being written", () => {
    expect(calendarTeamAnchor("weekly", calendarTeamWindow("weekly", 0, TODAY), TODAY)).toBe("2026-01-02");
    expect(calendarTeamAnchor("weekly", calendarTeamWindow("weekly", 1, TODAY), TODAY)).toBe("2026-01-02");
    expect(calendarTeamAnchor("monthly", calendarTeamWindow("monthly", 1, TODAY), TODAY)).toBe("2025-12-31");
  });

  it("open on last week unless the team began this week", () => {
    expect([null, "2025-12-30", "2026-01-05"].map((from) => firstTeamOffset(TODAY, from))).toEqual([1, 1, 0]);
  });
});
