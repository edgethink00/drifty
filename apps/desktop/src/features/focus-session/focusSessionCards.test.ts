import { describe, expect, it } from "vitest";
import { translateFor } from "../localization/translate";
import type { FocusSessionSummary } from "./focusSession";
import { buildFocusStartCard, buildFocusSummaryCard } from "./focusSessionCards";

const t = translateFor("en");
const start = new Date(2026, 6, 20, 11, 4).getTime();
const minutes = (count: number) => count * 60_000;
const done = (over: Partial<FocusSessionSummary> = {}): FocusSessionSummary => ({
  id: "s1", mode: "pomodoro", startedAt: start, endedAt: start + minutes(115), plannedSeconds: 115 * 60, endedEarly: false,
  focusSeconds: 100 * 60, alerts: 2, closes: 0, plan: { focusMinutes: 25, breakMinutes: 5, rounds: 4 }, ...over,
} as FocusSessionSummary);

describe("focus session cards", () => {
  it("starts a pomodoro with its rounds, when it ends, and a way out", () => {
    expect(buildFocusStartCard({ focusMinutes: 25, rounds: 4, endsAt: start + minutes(100), language: "en", translate: t, now: start })).toMatchObject({
      title: "Pomodoro started",
      subtitle: "25 min × 4 rounds · until 12:44 PM",
      choices: [{ id: "focusEnd", label: "End" }],
    });
  });

  it("says a finished session in one line, with a way to today", () => {
    expect(buildFocusSummaryCard(done(), "en", t)).toMatchObject({
      subtitle: "1h 40m · 4 rounds · 2 drift alerts", destination: "dashboard", frame: "card", icon: "done",
    });
  });

  it("drops the plan's length before a finished session's line runs out of room", () => {
    expect(buildFocusSummaryCard(done({ closes: 1 }), "en", t).subtitle).toBe("1h 40m · 2 drift alerts · 1 closed by the cat");
  });
});
