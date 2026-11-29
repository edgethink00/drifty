import { describe, expect, it } from "vitest";
import { shiftIsoDate } from "@drifty/domain";
import type { AchievementDayFacts } from "./achievementFacts";
import { evaluateAchievements, type AchievementId } from "./achievementCatalog";

const HOUR = 3600;

function day(dayIso: string, values: Partial<Omit<AchievementDayFacts, "day">> = {}): AchievementDayFacts {
  return { day: dayIso, trackedSeconds: HOUR, focusSeconds: 0, driftSeconds: 0, longestFocusRunSeconds: 0, earlyFocusSeconds: 0, lateFocusSeconds: 0, ...values };
}

function days(startDay: string, count: number, values: Partial<Omit<AchievementDayFacts, "day">> = {}): AchievementDayFacts[] {
  return Array.from({ length: count }, (_, index) => day(shiftIsoDate(startDay, index), values));
}

function earned(facts: readonly AchievementDayFacts[], id: AchievementId, archivedFocusSeconds = 0) {
  return evaluateAchievements(facts, { archivedFocusSeconds }).find((evaluation) => evaluation.id === id)!;
}

describe("achievement catalogue", () => {
  it("counts a streak once, on the day it first reaches its length, and restarts after a missed day", () => {
    const facts = [...days("2026-09-01", 14), ...days("2026-09-16", 7)];
    expect(earned(facts, "streak7").earnedDays).toEqual(["2026-09-07", "2026-09-22"]);
    // Progress is the streak still going, not the longest one before the missed day.
    expect(earned(facts, "streak30").progress).toEqual({ current: 7, target: 30, unit: "days" });
  });

  it("counts no streak as going once the last finished day was missed", () => {
    const facts = days("2026-09-01", 14);
    const going = (throughDay: string) => evaluateAchievements(facts, { throughDay }).find((evaluation) => evaluation.id === "streak30")!.progress;
    expect(going("2026-09-14")).toEqual({ current: 14, target: 30, unit: "days" });
    expect(going("2026-09-15")).toEqual({ current: 0, target: 30, unit: "days" });
  });

  it("does not count a day with too little recorded time toward a streak", () => {
    const facts = days("2026-09-01", 7).map((entry, index) => index === 3 ? { ...entry, trackedSeconds: 20 * 60 } : entry);
    expect(earned(facts, "streak7").earnedDays).toEqual([]);
  });

  it("needs both days of the same weekend for the weekend shift", () => {
    // 2026-09-12 is a Saturday.
    const facts = [
      day("2026-09-12", { focusSeconds: 2.5 * HOUR }),
      day("2026-09-13", { focusSeconds: 2 * HOUR }),
      day("2026-09-19", { focusSeconds: 3 * HOUR }),
      day("2026-09-20", { focusSeconds: 1 * HOUR }),
    ];
    const result = earned(facts, "weekendShift");
    expect(result.earnedDays).toEqual(["2026-09-13"]);
  });

  it("calls a full day with almost no focus and mostly drift a day adrift, and only that", () => {
    const facts = [
      day("2026-09-01", { trackedSeconds: 5 * HOUR, focusSeconds: 5 * 60, driftSeconds: 3 * HOUR }),
      day("2026-09-02", { trackedSeconds: 5 * HOUR, focusSeconds: 5 * 60, driftSeconds: 2 * HOUR }),
      day("2026-09-03", { trackedSeconds: 3 * HOUR, focusSeconds: 0, driftSeconds: 3 * HOUR }),
      day("2026-09-04", { trackedSeconds: 6 * HOUR, focusSeconds: 0.25 * HOUR, driftSeconds: 4 * HOUR }),
    ];
    const result = earned(facts, "driftDay");
    expect(result.earnedDays).toEqual(["2026-09-01"]);
    expect(result.progress).toBeNull();
  });

  it("finds a comeback only right after three low days in a row", () => {
    const low = { trackedSeconds: 3 * HOUR, focusSeconds: 0.5 * HOUR };
    const strong = { trackedSeconds: 6 * HOUR, focusSeconds: 4.5 * HOUR };
    const facts = [
      ...days("2026-09-01", 3, low), day("2026-09-04", strong),
      ...days("2026-09-10", 2, low), day("2026-09-13", low), day("2026-09-14", strong),
    ];
    expect(earned(facts, "comeback").earnedDays).toEqual(["2026-09-04"]);
  });

  it("adds folded focus to the 100-hour total", () => {
    const result = earned([day("2026-09-01", { focusSeconds: HOUR }), day("2026-09-02", { focusSeconds: 2 * HOUR })], "focus100h", 98.5 * HOUR);
    expect(result.earnedDays).toEqual(["2026-09-02"]);
  });

  it("reports the best focus stretch as progress, capped at the goal", () => {
    const facts = [day("2026-09-01", { longestFocusRunSeconds: 2 * HOUR }), day("2026-09-02", { longestFocusRunSeconds: 50 * 60 })];
    expect(earned(facts, "flow180").progress).toEqual({ current: 2 * HOUR, target: 3 * HOUR, unit: "seconds" });
    expect(earned(facts, "flow90").earnedDays).toEqual(["2026-09-01"]);
    expect(earned(facts, "flow90").progress).toEqual({ current: 90 * 60, target: 90 * 60, unit: "seconds" });
  });
});


describe("a day with no drift", () => {
  it("needs two hours of focus, so a day nothing was sorted on does not count", () => {
    const unsorted = day("2026-09-01", { trackedSeconds: 6 * HOUR });
    const focused = day("2026-09-02", { trackedSeconds: 6 * HOUR, focusSeconds: 2 * HOUR });
    const drifted = day("2026-09-03", { trackedSeconds: 6 * HOUR, focusSeconds: 3 * HOUR, driftSeconds: 90 });
    expect(earned([unsorted, focused, drifted], "noDriftDay").earnedDays).toEqual(["2026-09-02"]);
  });
});

describe("the next steps", () => {
  it("counts a fifty-hour week Monday to Sunday, on the day it gets there", () => {
    // 2026-09-07 is a Monday; ten hours a day reaches fifty on Friday.
    const week = days("2026-09-07", 7, { focusSeconds: 10 * HOUR });
    // Saturday to Friday across two weeks holds sixty hours, but neither week reaches fifty on its own.
    const split = [...days("2026-09-19", 2, { focusSeconds: 10 * HOUR }), ...days("2026-09-21", 4, { focusSeconds: 10 * HOUR })];
    const result = earned([...week, ...split], "focusWeek50h");
    expect(result.earnedDays).toEqual(["2026-09-11"]);
    expect(result.progress).toEqual({ current: 50 * HOUR, target: 50 * HOUR, unit: "seconds" });
  });

  it("needs seven eight-hour days in a row and counts the run still going", () => {
    const facts = [...days("2026-09-01", 6, { focusSeconds: 8 * HOUR }), day("2026-09-07", { focusSeconds: 7 * HOUR }), ...days("2026-09-08", 7, { focusSeconds: 9 * HOUR })];
    const result = earned(facts, "eightHourWeek");
    expect(result.earnedDays).toEqual(["2026-09-14"]);
    expect(result.progress).toEqual({ current: 7, target: 7, unit: "days" });
    expect(earned(facts.slice(0, 7), "eightHourWeek").progress).toEqual({ current: 0, target: 7, unit: "days" });
  });

  it("reaches a hundred-day streak and the 1,000-hour total with folded focus", () => {
    expect(earned(days("2026-06-01", 100), "streak100").earnedDays).toEqual(["2026-09-08"]);
    expect(earned(days("2026-06-01", 99), "streak100").earnedDays).toEqual([]);
    const total = earned([day("2026-09-01", { focusSeconds: 2 * HOUR })], "focus1000h", 999 * HOUR);
    expect(total.earnedDays).toEqual(["2026-09-01"]);
  });

  it("finds five unbroken hours and a twelve-hour day", () => {
    const facts = [day("2026-09-01", { longestFocusRunSeconds: 4.9 * HOUR, focusSeconds: 11.9 * HOUR }), day("2026-09-02", { longestFocusRunSeconds: 5 * HOUR, focusSeconds: 12 * HOUR })];
    expect(earned(facts, "flow300").earnedDays).toEqual(["2026-09-02"]);
    expect(earned(facts, "focusDay12h").earnedDays).toEqual(["2026-09-02"]);
  });

  it("calls three fifteen-hour days in a row a long haul once per run, with nothing to chase", () => {
    const long = { trackedSeconds: 15 * HOUR };
    const facts = [...days("2026-09-01", 2, long), day("2026-09-03", { trackedSeconds: 14 * HOUR }), ...days("2026-09-04", 5, long)];
    const result = earned(facts, "longHaul");
    expect(result.earnedDays).toEqual(["2026-09-06"]);
    expect(result.progress).toBeNull();
  });

  it("calls a day of twenty recorded hours an all-dayer, whatever it was spent on", () => {
    const facts = [day("2026-09-01", { trackedSeconds: 19.9 * HOUR }), day("2026-09-02", { trackedSeconds: 20 * HOUR, driftSeconds: 12 * HOUR })];
    const result = earned(facts, "allDayer");
    expect(result.earnedDays).toEqual(["2026-09-02"]);
    expect(result.progress).toBeNull();
  });
});
