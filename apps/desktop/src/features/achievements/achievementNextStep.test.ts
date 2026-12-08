import { describe, expect, it } from "vitest";
import { EMPTY_ACHIEVEMENT_STORE, mergeAchievementFacts } from "./achievementStore";
import { nextAchievementStep } from "./achievementNextStep";
import { buildAchievementItems } from "./useAchievements";

const HOUR = 3600;

function items(longestRunHours: number, focusHours: number) {
  const store = mergeAchievementFacts(EMPTY_ACHIEVEMENT_STORE, [
    { day: "2026-11-02", trackedSeconds: 10 * HOUR, focusSeconds: focusHours * HOUR, driftSeconds: 0, longestFocusRunSeconds: longestRunHours * HOUR, earlyFocusSeconds: 0, lateFocusSeconds: 0 },
  ], { startDay: "2026-11-02", endDay: "2026-11-02" });
  return buildAchievementItems(store);
}

function lead(list: ReturnType<typeof items>, id: string) {
  return list.find((item) => item.definition.id === id)!;
}

describe("nextAchievementStep", () => {
  it("points a run past 90 minutes at the three-hour flow, not further", () => {
    const list = items(1.7, 3);
    expect(nextAchievementStep(lead(list, "flow90"), list)?.definition.id).toBe("flow180");
  });

  it("follows the step that names the earned one as the one below", () => {
    const list = items(1, 8.5);
    expect(nextAchievementStep(lead(list, "focusDay8h"), list)?.definition.id).toBe("focusDay12h");
  });

  it("is nothing for an achievement with no step above", () => {
    const list = items(1, 3);
    expect(nextAchievementStep(lead(list, "noDriftDay"), list)).toBeNull();
  });
});
