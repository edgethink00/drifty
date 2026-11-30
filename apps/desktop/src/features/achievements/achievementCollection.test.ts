import { describe, expect, it } from "vitest";
import { ACHIEVEMENT_DEFINITIONS, type AchievementId } from "./achievementCatalog";
import { almostThere } from "./achievementCollection";
import type { AchievementItem } from "./useAchievements";

function item(id: AchievementId, patch: Partial<AchievementItem> = {}): AchievementItem {
  const definition = ACHIEVEMENT_DEFINITIONS.find((entry) => entry.id === id)!;
  return { definition, earned: null, progress: null, rarity: null, ...patch };
}

const earned = (count: number) => ({ firstDay: "2026-11-01", lastDay: "2026-11-20", count });

describe("almostThere", () => {
  it("puts the goals furthest along first and keeps hidden ones out", () => {
    const entries = almostThere([
      item("streak7", { earned: earned(2) }),
      item("flow180", { progress: { current: 2, target: 3, unit: "seconds" } }),
      item("streak30", { progress: { current: 27, target: 30, unit: "days" } }),
      item("flow90", { earned: earned(8) }),
      item("noDriftDay", { progress: { current: 1, target: 2, unit: "seconds" } }),
      item("focusDay8h", { progress: { current: 0, target: 8, unit: "seconds" } }),
    ]);
    expect(entries.map((entry) => entry.item.definition.id)).toEqual(["streak30", "flow180"]);
  });

  it("leads with goals today's work moves, a running total or a streak, before best-day goals further along", () => {
    const entries = almostThere([
      item("streak7", { earned: earned(2) }),
      item("focusDay8h", { progress: { current: 7, target: 8, unit: "seconds" } }),
      item("flow180", { progress: { current: 2, target: 3, unit: "seconds" } }),
      item("streak30", { progress: { current: 8, target: 30, unit: "days" } }),
      item("focus100h", { progress: { current: 40, target: 100, unit: "seconds" } }),
    ]);
    expect(entries.map((entry) => entry.item.definition.id)).toEqual(["focus100h", "streak30", "focusDay8h"]);
  });

  it("keeps a next step out until the step below it is earned, so one streak never fills two places", () => {
    const goals = (streak7Earned: boolean) => almostThere([
      item("streak7", streak7Earned ? { earned: earned(1) } : { progress: { current: 5, target: 7, unit: "days" } }),
      item("streak30", { progress: { current: 5, target: 30, unit: "days" } }),
      item("streak100", { progress: { current: 5, target: 100, unit: "days" } }),
      item("flow300", { progress: { current: 2, target: 5, unit: "seconds" } }),
    ]).map((entry) => entry.item.definition.id);
    expect(goals(false)).toEqual(["streak7"]);
    // streak100 still waits for streak30, and flow300 for flow180.
    expect(goals(true)).toEqual(["streak30"]);
  });

  it("lets nearer goals go ahead of the 1,000-hour total", () => {
    const entries = almostThere([
      item("focus100h", { earned: earned(1) }),
      item("focus1000h", { progress: { current: 300, target: 1000, unit: "seconds" } }),
      item("focusDay8h", { progress: { current: 6, target: 8, unit: "seconds" } }),
    ]);
    expect(entries.map((entry) => entry.item.definition.id)).toEqual(["focusDay8h", "focus1000h"]);
  });
});
