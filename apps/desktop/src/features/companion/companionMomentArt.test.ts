import type { ActivitySegment, ProductivityLabel } from "@drifty/domain";
import { describe, expect, it } from "vitest";
import { buildCompanionDayHistory } from "./companionDayHistory";
import { describeCompanionDailyFocusEvent } from "./companionDailyFocusMilestones";
import type { CompanionPillMilestoneEvent } from "./CompanionPillMoment";
import { buildCompanionDayArt, sliceCompanionActivity, splitCompanionSession } from "./companionMomentArt";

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

const history = (segments: readonly ActivitySegment[], now = at(20, 13)) =>
  buildCompanionDayHistory({ segments, day: "2026-07-20", startOfDayMinutes: 0, now });
const event = (id: string, statSeconds: number): CompanionPillMilestoneEvent => ({
  kind: "milestone", id: `companion-daily-focus:2026-07-20:${id}`, milestoneKind: "total", tier: 1, title: "", subtitle: "total only",
  destination: "dashboard", frame: "card", statSeconds, generatedAt: new Date(at(20, 13)).toISOString(),
});

describe("companion card charts", () => {
  it("splits an activity across the columns it spans, without passing a full column", () => {
    const ranges = [{ start: at(20, 9), end: at(20, 10) }, { start: at(20, 10), end: at(20, 11) }];
    const [first, second] = sliceCompanionActivity([segment(20, 9.5, 60, "focus")], ranges);
    expect(first).toEqual({ focus: .5, drift: 0 });
    expect(second).toEqual({ focus: .5, drift: 0 });
    const [overlapping] = sliceCompanionActivity([segment(20, 9, 60, "focus"), segment(20, 9, 60, "focus")], ranges);
    expect(overlapping.focus + overlapping.drift).toBe(1);
  });

  it("opens a usual day at 8 with twelve columns, and grows for an early start and a late evening", () => {
    expect(buildCompanionDayArt([segment(20, 10, 30, "focus")], at(20, 13))).toMatchObject({ startHour: 8, slices: { length: 12 } });
    expect(buildCompanionDayArt([segment(20, 5, 30, "focus")], at(20, 20))).toMatchObject({ startHour: 5, slices: { length: 15 } });
    expect(buildCompanionDayArt([segment(20, 1, 30, "focus"), segment(20, 20, 30, "focus")], at(20, 23))).toMatchObject({ startHour: 5, slices: { length: 18 } });
  });

  it("draws nothing without a record", () => {
    expect(buildCompanionDayArt([], at(20, 13))).toBeNull();
    expect(history([]).art).toBeNull();
  });

  it("cuts a session without rounds into 3 to 12 equal parts", () => {
    expect(splitCompanionSession(0, 5 * 60_000)).toHaveLength(3);
    expect(splitCompanionSession(0, 60 * 60_000)).toHaveLength(6);
    expect(splitCompanionSession(0, 240 * 60_000)).toHaveLength(12);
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
    const full = history([...days, segment(20, 9, 484, "focus")], at(20, 18));
    expect(full.averageFocusSeconds).toBe(300 * 60);
    expect(describeCompanionDailyFocusEvent(event("day8h", 484 * 60), full, "en").subtitle).toBe("8h 4m · 1.6× your 7-day average");
    expect(history([...days.slice(1), today]).averageFocusSeconds).toBeNull();
  });

  it("keeps the plain total when there is nothing to compare", () => {
    expect(describeCompanionDailyFocusEvent(event("day3h", 180 * 60), history([]), "en").subtitle).toBe("total only");
  });
});
