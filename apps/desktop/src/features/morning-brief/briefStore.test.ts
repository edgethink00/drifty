import { describe, expect, it } from "vitest";
import {
  EMPTY_BRIEF_STATE, MORNING_BRIEF_STORAGE_KEY, attemptsOn, briefForDay, loadBriefState, saveBriefState,
  withAttempt, withBriefDay, withFeedback, withRemade, withSeen,
} from "./briefStore";
import type { BriefDay, BriefState } from "./briefTypes";

const day = (value: string): BriefDay => ({
  day: value, sourceDay: value, generatedAt: value + "T07:00:00.000Z", provider: "codex", status: "ready",
  items: [], threadCount: 3, hasActivity: true, failedHosts: [], feedback: {}, seenAt: null,
});

function memoryStorage() {
  const values = new Map<string, string>();
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); }, values };
}

describe("morning brief store", () => {
  it("round-trips the choice and lists, newest first, keeping two weeks", () => {
    const storage = memoryStorage();
    let state: BriefState = { ...EMPTY_BRIEF_STATE, consent: "on" };
    for (let index = 1; index <= 16; index += 1) state = withBriefDay(state, day("2026-11-" + String(index).padStart(2, "0")));
    saveBriefState(state, storage);
    const loaded = loadBriefState(storage);
    expect(loaded.consent).toBe("on");
    expect(loaded.days).toHaveLength(14);
    expect(loaded.days[0].day).toBe("2026-11-16");
  });

  it("reads a damaged entry as nothing chosen yet", () => {
    const storage = memoryStorage();
    storage.setItem(MORNING_BRIEF_STORAGE_KEY, "{not json");
    expect(loadBriefState(storage)).toEqual(EMPTY_BRIEF_STATE);
  });

  it("counts attempts per day and records feedback and when the list was seen", () => {
    let state = withAttempt(withAttempt(EMPTY_BRIEF_STATE, "2026-12-02"), "2026-12-02");
    expect(attemptsOn(state, "2026-12-02")).toBe(2);
    expect(attemptsOn(withAttempt(state, "2026-12-03"), "2026-12-03")).toBe(1);
    state = withBriefDay(state, day("2026-12-02"));
    state = withFeedback(state, "2026-12-02", 2, "useful");
    expect(briefForDay(state, "2026-12-02")?.feedback).toEqual({ "2": "useful" });
    state = withFeedback(state, "2026-12-02", 2, null);
    expect(briefForDay(state, "2026-12-02")?.feedback).toEqual({});
    state = withSeen(state, "2026-12-02", "2026-12-02T08:00:00.000Z");
    state = withSeen(state, "2026-12-02", "2026-12-02T09:00:00.000Z");
    expect(briefForDay(state, "2026-12-02")?.seenAt).toBe("2026-12-02T08:00:00.000Z");
  });

  it("keeps the marks on work that comes back when today's standup is made again", () => {
    const item = (title: string) => ({ title, why: "", openSignal: "", threads: [], activity: [] });
    const before: BriefDay = { ...day("2026-12-02"), seenAt: "2026-12-02T08:00:00.000Z", items: [item("Ship 1.26"), item("Reply to Kim"), item("Fix sync")], feedback: { "1": "done", "3": "not_useful" } };
    const made: BriefDay = { ...day("2026-12-02"), items: [item("Fix sync"), item("Write notes"), item("Ship 1.26")] };
    expect(withRemade(before, made)).toMatchObject({ seenAt: "2026-12-02T08:00:00.000Z", feedback: { "1": "not_useful", "3": "done" } });
    // A different day's list is not this one made again.
    expect(withRemade({ ...before, day: "2026-12-01" }, made)).toBe(made);
    expect(withRemade(null, made)).toBe(made);
  });
});
