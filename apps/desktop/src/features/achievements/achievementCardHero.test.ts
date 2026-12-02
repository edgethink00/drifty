import { describe, expect, it } from "vitest";
import { achievementCardHeroUrl } from "./achievementCardHero";
import { EMPTY_ACHIEVEMENT_STORE, mergeAchievementFacts } from "./achievementStore";
import { buildAchievementItems } from "./useAchievements";

const HOUR = 3600;
const items = buildAchievementItems(mergeAchievementFacts(EMPTY_ACHIEVEMENT_STORE, [
  { day: "2026-11-02", trackedSeconds: 5 * HOUR, focusSeconds: 2 * HOUR, driftSeconds: HOUR, longestFocusRunSeconds: 2 * HOUR, earlyFocusSeconds: 0, lateFocusSeconds: 0 },
  { day: "2026-11-03", trackedSeconds: 5 * HOUR, focusSeconds: 60, driftSeconds: 4 * HOUR, longestFocusRunSeconds: 60, earlyFocusSeconds: 0, lateFocusSeconds: 0 },
], { startDay: "2026-11-02", endDay: "2026-11-03" }));

describe("achievementCardHeroUrl", () => {
  it("is the large medal the card leads with", () => {
    expect(achievementCardHeroUrl(items, { ids: ["driftDay"], firstLook: false }, [])).toMatch(/driftDay-silver\.webp/);
  });

  it("is nothing for a first look that lists several as rows", () => {
    expect(achievementCardHeroUrl(items, { ids: ["driftDay", "flow90"], firstLook: true }, [])).toBeNull();
  });
});
