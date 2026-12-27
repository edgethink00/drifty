import { describe, expect, it } from "vitest";
import { translateFor } from "../localization/translate";
import type { FocusSessionSummary } from "./focusSession";
import { buildFocusStartCard, buildFocusSummaryCard, focusSummaryRanges } from "./focusSessionCards";

const t = translateFor("en");
const start = new Date(2026, 6, 20, 11, 4).getTime();
const minutes = (count: number) => count * 60_000;
const done = (over: Partial<FocusSessionSummary> = {}): FocusSessionSummary => ({
  id: "s1", mode: "pomodoro", startedAt: start, endedAt: start + minutes(115), plannedSeconds: 115 * 60, endedEarly: false,
  focusSeconds: 100 * 60, alerts: 2, closes: 0, plan: { focusMinutes: 25, breakMinutes: 5, rounds: 4 }, ...over,
} as FocusSessionSummary);

describe("focus session cards", () => {
  it("starts a pomodoro with a match per round, when it ends, and a way out", () => {
    expect(buildFocusStartCard({ focusMinutes: 25, rounds: 4, endsAt: start + minutes(100), language: "en", translate: t, now: start })).toMatchObject({
      title: "Pomodoro started",
      subtitle: "25 min × 4 rounds · until 12:44 PM",
      art: { kind: "match", rounds: 4 },
      choices: [{ id: "focusEnd", label: "End" }],
    });
  });

  it("draws one match per focus round and leaves the breaks out", () => {
    const ranges = focusSummaryRanges(done());
    expect(ranges).toHaveLength(4);
    expect(ranges[1].start - ranges[0].end).toBe(minutes(5));
    expect(ranges[3].end).toBe(done().endedAt);
  });

  it("stops the last round where an early end stopped it", () => {
    const ranges = focusSummaryRanges(done({ endedEarly: true, endedAt: start + minutes(40) }));
    expect(ranges).toEqual([
      { start, end: start + minutes(25) },
      { start: start + minutes(30), end: start + minutes(40) },
    ]);
  });

  it("draws a session without rounds as one match", () => {
    expect(focusSummaryRanges(done({ mode: "single" }))).toEqual([{ start, end: start + minutes(115) }]);
  });

  it("says the result with its matches, and without them when nothing was recorded", () => {
    const rounds = [.9, 1];
    expect(buildFocusSummaryCard(done(), "en", t, rounds)).toMatchObject({
      subtitle: "1h 40m · 4 rounds · 2 drift alerts", art: { kind: "session", rounds }, destination: "dashboard",
    });
    expect(buildFocusSummaryCard(done(), "en", t, [0]).art).toBeNull();
    expect(buildFocusSummaryCard(done(), "en", t, null).art).toBeNull();
  });
});
