import type { ActivityCategory, ProductivityLevel } from "@drifty/domain";
import { describe, expect, it } from "vitest";
import { NO_PROJECT_KEY, type DonutCategorySlice, type WeeklyBreakdownDay } from "./insightData";
import { buildWeeklyChartView, chooseChartStepHours, formatChartHourLabel } from "./weeklyChartView";

function makeDay(overrides: Partial<WeeklyBreakdownDay> = {}): WeeklyBreakdownDay {
  return {
    weekdayIndex: 0,
    weekday: "Mon",
    isActive: true,
    focusSeconds: 0,
    neutralSeconds: 0,
    driftSeconds: 0,
    categorySeconds: {},
    projectSeconds: {},
    ...overrides,
  };
}

function slice(category: ActivityCategory, seconds: number): DonutCategorySlice {
  return { category, seconds };
}

describe("chooseChartStepHours", () => {
  it("picks the smallest quarter-hour step that keeps the axis to four gridlines or fewer", () => {
    expect(chooseChartStepHours(0)).toBe(0.25);
    expect(chooseChartStepHours(1)).toBe(0.25);
    expect(chooseChartStepHours(1.01)).toBe(0.5);
    expect(chooseChartStepHours(2)).toBe(0.5);
    expect(chooseChartStepHours(3)).toBe(1);
    expect(chooseChartStepHours(4)).toBe(1);
    expect(chooseChartStepHours(6)).toBe(1.5);
    expect(chooseChartStepHours(8)).toBe(2);
    expect(chooseChartStepHours(12)).toBe(3);
    expect(chooseChartStepHours(16)).toBe(4);
    expect(chooseChartStepHours(20)).toBe(5);
    expect(chooseChartStepHours(24)).toBe(6);
    expect(chooseChartStepHours(32)).toBe(8);
    expect(chooseChartStepHours(40)).toBe(10);
    expect(chooseChartStepHours(48)).toBe(12);
    expect(chooseChartStepHours(64)).toBe(16);
    expect(chooseChartStepHours(80)).toBe(20);
    expect(chooseChartStepHours(96)).toBe(24);
  });

  it("keeps the four-gridline limit above four days with 1-2-2.5-5 steps", () => {
    expect(chooseChartStepHours(96.1)).toBe(25);
    expect(chooseChartStepHours(100)).toBe(25);
    expect(chooseChartStepHours(120)).toBe(50);
    expect(chooseChartStepHours(200)).toBe(50);
    expect(chooseChartStepHours(400)).toBe(100);
    expect(chooseChartStepHours(800)).toBe(200);
    expect(chooseChartStepHours(801)).toBe(250);
    expect(chooseChartStepHours(1000)).toBe(250);
    expect(chooseChartStepHours(2000)).toBe(500);
    expect(chooseChartStepHours(2001)).toBe(1000);
  });
});

describe("formatChartHourLabel", () => {
  it("formats whole hours without a decimal", () => {
    expect(formatChartHourLabel(0)).toBe("0");
    expect(formatChartHourLabel(3)).toBe("3");
    expect(formatChartHourLabel(24)).toBe("24");
  });

  it("rounds fractional hours to one decimal and drops a trailing zero", () => {
    expect(formatChartHourLabel(0.25)).toBe("0.3");
    expect(formatChartHourLabel(0.5)).toBe("0.5");
    expect(formatChartHourLabel(0.75)).toBe("0.8");
    expect(formatChartHourLabel(1.04)).toBe("1");
    expect(formatChartHourLabel(1.5)).toBe("1.5");
  });
});

describe("buildWeeklyChartView", () => {
  it("renders an empty week with no gridlines and no columns", () => {
    expect(buildWeeklyChartView([], "productivity", [])).toEqual({ gridlines: [], columns: [] });
  });

  it("marks a zero-total day off with no segments and no gridlines", () => {
    const view = buildWeeklyChartView([makeDay({ weekdayIndex: 2, weekday: "Wed" })], "productivity", []);

    expect(view.gridlines).toEqual([]);
    expect(view.columns).toEqual([{
      weekdayIndex: 2,
      weekday: "Wed",
      off: true,
      totalSeconds: 0,
      barHeightPct: 0,
      segments: [],
    }]);
  });

  it("draws no gridline when the day is shorter than the smallest step", () => {
    const view = buildWeeklyChartView([makeDay({ focusSeconds: 360 })], "productivity", []);

    expect(view.gridlines).toEqual([]);
    expect(view.columns[0]?.totalSeconds).toBe(360);
    expect(view.columns[0]?.barHeightPct).toBeCloseTo(93, 5);
  });

  it("builds gridlines from the largest lens and scales bars against the 93 percent axis", () => {
    const view = buildWeeklyChartView(
      [makeDay({ focusSeconds: 3600, categorySeconds: { workspace: 1800 } })],
      "category",
      [slice("workspace", 1800)],
    );

    expect(view.gridlines.map((gridline) => gridline.label)).toEqual(["1h", "0.8h", "0.5h", "0.3h"]);
    expect(view.gridlines[0]?.topPct).toBeCloseTo(7, 5);
    expect(view.gridlines[1]?.topPct).toBeCloseTo(30.25, 5);
    expect(view.gridlines[2]?.topPct).toBeCloseTo(53.5, 5);
    expect(view.gridlines[3]?.topPct).toBeCloseTo(76.75, 5);
    expect(view.columns[0]?.totalSeconds).toBe(1800);
    expect(view.columns[0]?.barHeightPct).toBeCloseTo(46.5, 5);
  });

  it("includes a gridline at the exact axis maximum even for very large hour totals", () => {
    const view = buildWeeklyChartView(
      [makeDay({ focusSeconds: 20_000_000 * 3600 })],
      "productivity",
      [],
    );

    expect(view.gridlines.map((gridline) => gridline.label)).toEqual([
      "20000000h",
      "15000000h",
      "10000000h",
      "5000000h",
    ]);
  });

  it("stacks focus, drift, added levels, then Neutral as the cap", () => {
    const weekly = [makeDay({
      focusSeconds: 600,
      neutralSeconds: 4200,
      driftSeconds: 1200,
      neutralCategorySeconds: { entertainment: 600 },
    })];
    const levels: ProductivityLevel[] = [
      { id: "level-rest0001", name: "Rest", color: "#5b86b5", categories: ["entertainment"] },
    ];

    const view = buildWeeklyChartView(weekly, "productivity", [], [], levels);
    const column = view.columns[0];

    expect(column?.off).toBe(false);
    expect(column?.totalSeconds).toBe(6000);
    expect(column?.barHeightPct).toBeCloseTo(93, 5);
    expect(column?.segments).toEqual([
      { key: "focus", heightPct: 10, color: "var(--flow-tone-focus)", seconds: 600 },
      { key: "drift", heightPct: 20, color: "var(--flow-tone-drift)", seconds: 1200 },
      { key: "level-rest0001", heightPct: 10, color: "#5b86b5", seconds: 600 },
      { key: "neutral", heightPct: 60, color: "var(--flow-tone-neutral)", seconds: 3600 },
    ]);
  });

  it("scales every day to the busiest one and splits levels only where a neutral breakdown exists", () => {
    const weekly = [
      makeDay({ neutralSeconds: 3600, neutralCategorySeconds: { entertainment: 600, music: 1200 } }),
      makeDay({ weekdayIndex: 1, weekday: "Tue", neutralSeconds: 1800 }),
    ];
    const levels: ProductivityLevel[] = [
      { id: "level-rest0001", name: "Rest", color: "#5b86b5", categories: ["entertainment", "music"] },
    ];

    const [monday, tuesday] = buildWeeklyChartView(weekly, "productivity", [], [], levels).columns;

    expect(monday?.barHeightPct).toBeCloseTo(93, 5);
    expect(monday?.segments.map(({ key, seconds }) => [key, seconds])).toEqual([["level-rest0001", 1800], ["neutral", 1800]]);
    expect(tuesday?.weekday).toBe("Tue");
    expect(tuesday?.barHeightPct).toBeCloseTo(46.5, 5);
    expect(tuesday?.segments.map(({ key, seconds }) => [key, seconds])).toEqual([["neutral", 1800]]);
  });

  it("omits an added level with no matching neutral category time", () => {
    const weekly = [makeDay({
      neutralSeconds: 3600,
      neutralCategorySeconds: { communication: 3600 },
    })];
    const levels: ProductivityLevel[] = [
      { id: "level-rest0001", name: "Rest", color: "#5b86b5", categories: ["entertainment"] },
    ];

    const view = buildWeeklyChartView(weekly, "productivity", [], [], levels);

    expect(view.columns[0]?.segments).toEqual([
      { key: "neutral", heightPct: 100, color: "var(--flow-tone-neutral)", seconds: 3600 },
    ]);
  });

  it("caps added levels at the day's neutral time and omits an exhausted Neutral cap", () => {
    const weekly = [makeDay({
      neutralSeconds: 1000,
      neutralCategorySeconds: { entertainment: 800, communication: 800 },
    })];
    const levels: ProductivityLevel[] = [
      { id: "level-first0001", name: "First", color: "#111111", categories: ["entertainment"] },
      { id: "level-second001", name: "Second", color: "#222222", categories: ["communication"] },
    ];

    const view = buildWeeklyChartView(weekly, "productivity", [], [], levels);

    expect(view.columns[0]?.totalSeconds).toBe(1000);
    expect(view.columns[0]?.segments).toEqual([
      { key: "level-first0001", heightPct: 80, color: "#111111", seconds: 800 },
      { key: "level-second001", heightPct: 20, color: "#222222", seconds: 200 },
    ]);
  });

  it("drops unclassified slices and orders category segments by size then series order", () => {
    const weekly = [makeDay({
      categorySeconds: {
        workspace: 1800,
        learning: 1800,
        entertainment: 3600,
        unknown: 7200,
      },
    })];

    const view = buildWeeklyChartView(weekly, "category", [
      slice("workspace", 1800),
      slice("learning", 1800),
      slice("entertainment", 3600),
      slice("utility", 0),
      slice("unknown", 7200),
    ]);

    expect(view.columns[0]?.totalSeconds).toBe(7200);
    expect(view.columns[0]?.segments).toEqual([
      { key: "entertainment", heightPct: 50, color: "var(--category-entertainment)", seconds: 3600 },
      { key: "workspace", heightPct: 25, color: "var(--category-workspace)", seconds: 1800 },
      { key: "learning", heightPct: 25, color: "var(--category-learning)", seconds: 1800 },
    ]);
  });

  it("counts a missing category key as zero when sizing the category axis", () => {
    const weekly = [makeDay({ categorySeconds: { workspace: 7200 } })];

    const view = buildWeeklyChartView(weekly, "category", [
      slice("workspace", 7200),
      slice("learning", 0),
    ]);

    expect(view.gridlines.map((gridline) => gridline.label)).toEqual(["2h", "1.5h", "1h", "0.5h"]);
    expect(view.columns[0]?.barHeightPct).toBeCloseTo(93, 5);
  });

  it("uses a user-added category's own color with an unclassified fallback", () => {
    const custom: ActivityCategory = "custom-abc123";
    const weekly = [makeDay({ categorySeconds: { [custom]: 3600 } })];

    const view = buildWeeklyChartView(weekly, "category", [slice(custom, 3600)]);

    expect(view.columns[0]?.segments).toEqual([
      {
        key: "custom-abc123",
        heightPct: 100,
        color: "var(--category-custom-abc123, var(--category-unknown))",
        seconds: 3600,
      },
    ]);
  });

  it("marks a day with only unclassified time off in category mode", () => {
    const weekly = [makeDay({ categorySeconds: { unknown: 3600 } })];

    const view = buildWeeklyChartView(weekly, "category", [slice("unknown", 3600)]);

    expect(view.gridlines).toEqual([]);
    expect(view.columns[0]).toEqual({
      weekdayIndex: 0,
      weekday: "Mon",
      off: true,
      totalSeconds: 0,
      barHeightPct: 0,
      segments: [],
    });
  });

  it("keeps project series order, puts No project last, and ignores unlisted projects", () => {
    const weekly = [makeDay({
      projectSeconds: {
        p2: 3600,
        p1: 1800,
        unlisted: 900,
        [NO_PROJECT_KEY]: 3600,
      },
    })];

    const view = buildWeeklyChartView(weekly, "project", [], [
      { key: "p2", color: "#222222" },
      { key: NO_PROJECT_KEY, color: "#9ca3af" },
      { key: "p1", color: "#111111" },
      { key: "p0", color: "#000000" },
    ]);

    expect(view.columns[0]?.totalSeconds).toBe(9000);
    expect(view.columns[0]?.segments).toEqual([
      { key: "p2", heightPct: 40, color: "#222222", seconds: 3600 },
      { key: "p1", heightPct: 20, color: "#111111", seconds: 1800 },
      { key: NO_PROJECT_KEY, heightPct: 40, color: "#9ca3af", seconds: 3600 },
    ]);
  });

  it("counts a missing project key as zero when sizing the project axis", () => {
    const weekly = [makeDay({ projectSeconds: { p1: 7200 } })];

    const view = buildWeeklyChartView(weekly, "project", [], [
      { key: "p1", color: "#111111" },
      { key: "p2", color: "#222222" },
    ]);

    expect(view.gridlines.map((gridline) => gridline.label)).toEqual(["2h", "1.5h", "1h", "0.5h"]);
    expect(view.columns[0]?.barHeightPct).toBeCloseTo(93, 5);
  });

  it("marks a project column off when no project series is supplied even if another lens has hours", () => {
    const weekly = [makeDay({
      focusSeconds: 3600,
      projectSeconds: { p1: 3600 },
    })];

    const view = buildWeeklyChartView(weekly, "project", []);

    expect(view.gridlines.map((gridline) => gridline.label)).toEqual(["1h", "0.8h", "0.5h", "0.3h"]);
    expect(view.columns[0]).toMatchObject({
      off: true,
      totalSeconds: 0,
      barHeightPct: 0,
      segments: [],
    });
  });
});
