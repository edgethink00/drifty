import type { ActivitySegment, ProductivityLabel } from "@drifty/domain";
import { describe, expect, it } from "vitest";
import { buildCompanionDayHistory } from "./companionDayHistory";
import { describeCompanionDailyFocusEvent } from "./companionDailyFocusMilestones";
import type { CompanionPillMilestoneEvent } from "./CompanionPillMoment";
import { companionFocusShares } from "./companionMomentArt";
import { sessionMatches } from "./CompanionMomentArtView";

const at = (day: number, hour: number) => new Date(2026, 6, day, 0, Math.round(hour * 60)).getTime();
function segment(day: number, hour: number, minutes: number, productivity: ProductivityLabel): ActivitySegment {
  const start = at(day, hour);
  return {
    id: `${day}-${hour}-${productivity}`,
    startedAt: new Date(start).toISOString(),
    endedAt: new Date(start + minutes * 60_000).toISOString(),
    durationSeconds: minutes * 60,
    platform: "macos",
    source: "app",
    appName: productivity === "focus" ? "Visual Studio Code" : "Sample Video",
    bundleId: productivity === "focus" ? "com.microsoft.VSCode" : "app.example.video",
    windowTitle: "Sample",
    siteDomain: null,
    siteTitle: null,
    productivity,
  } as unknown as ActivitySegment;
}

const history = (segments: readonly ActivitySegment[]) =>
  buildCompanionDayHistory({ segments, day: "2026-07-20", startOfDayMinutes: 0 });
const event = (id: string, statSeconds: number): CompanionPillMilestoneEvent => ({
  kind: "milestone", id: `companion-daily-focus:2026-07-20:${id}`, milestoneKind: "total", tier: 1, title: "", subtitle: "total only",
  destination: "dashboard", frame: "card", statSeconds, generatedAt: new Date(at(20, 13)).toISOString(),
});

describe("a finished session's matches", () => {
  const ranges = [{ start: at(20, 9), end: at(20, 10) }, { start: at(20, 10), end: at(20, 11) }];

  it("measures each round's own focus, without passing a full round", () => {
    expect(companionFocusShares([segment(20, 9.5, 60, "focus")], ranges)).toEqual([.5, .5]);
    expect(companionFocusShares([segment(20, 9, 60, "focus"), segment(20, 9, 60, "focus")], ranges)).toEqual([1, 0]);
    expect(companionFocusShares([segment(20, 9, 60, "drift")], ranges)).toEqual([0, 0]);
  });

  it("burns bigger for more focus and keeps up to eight matches clear of the picture's edges", () => {
    const [low, high] = sessionMatches([.2, 1]);
    expect(high.flame).toBeGreaterThan(low.flame);
    for (let count = 1; count <= 10; count += 1) {
      const matches = sessionMatches(Array.from({ length: count }, () => 1));
      expect(matches).toHaveLength(Math.min(8, count));
      expect(matches[0].x).toBeGreaterThanOrEqual(16);
      expect(matches[matches.length - 1].x).toBeLessThanOrEqual(134);
    }
  });
});

describe("daily focus card line", () => {
  const today = segment(20, 9, 192, "focus");

  it("compares with yesterday when today is ahead, and otherwise says since when", () => {
    const ahead = history([segment(19, 9, 130, "focus"), today]);
    expect(describeCompanionDailyFocusEvent(event("day3h", 192 * 60), ahead, "en").subtitle).toBe("3h 12m · 1h 2m more than yesterday");
    const behind = history([segment(19, 9, 300, "focus"), today]);
    expect(describeCompanionDailyFocusEvent(event("day3h", 192 * 60), behind, "en").subtitle).toBe("3h 12m · since 9:00 AM");
    expect(history([today]).yesterdayFocusSeconds).toBeNull();
  });

  it("compares eight hours with the recorded days of the last seven, once there are three", () => {
    const days = [19, 18, 16].map((day) => segment(day, 9, 300, "focus"));
    const full = history([...days, segment(20, 9, 484, "focus")]);
    expect(full.averageFocusSeconds).toBe(300 * 60);
    expect(describeCompanionDailyFocusEvent(event("day8h", 484 * 60), full, "en").subtitle).toBe("8h 4m · 1.6× your 7-day average");
    expect(history([...days.slice(1), today]).averageFocusSeconds).toBeNull();
  });

  it("keeps the plain total when there is nothing to compare", () => {
    expect(describeCompanionDailyFocusEvent(event("day3h", 180 * 60), history([]), "en").subtitle).toBe("total only");
  });
});
