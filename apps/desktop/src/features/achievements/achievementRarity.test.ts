import { describe, expect, it } from "vitest";
import { formatRarityPercent } from "./achievementRarity";
import { shownRarity } from "./achievementCopy";
import { ACHIEVEMENT_DEFINITIONS } from "./achievementCatalog";

describe("a share too small to round", () => {
  it("reads under 0.1% for an earned achievement, and 0% only for one nobody holds", () => {
    const definition = ACHIEVEMENT_DEFINITIONS.find((entry) => entry.id === "allDayer")!;
    const earned = { definition, earned: { firstDay: "2026-12-01", lastDay: "2026-12-01", count: 1 }, progress: null, rarity: { percent: 0, basisCount: 2400 } };
    expect(formatRarityPercent(shownRarity(earned)!.percent, "en")).toBe("<0.1");
    expect(formatRarityPercent(0.04, "ko")).toBe("<0.1");
    expect(formatRarityPercent(0, "en")).toBe("0");
    expect(formatRarityPercent(0.3, "en")).toBe("0.3");
  });
});
import { achievementDefinition } from "./achievementCatalog";
import { achievementTier, difficultyTier, formatRarityPercent, rarityTier } from "./achievementRarity";

describe("achievement rarity", () => {
  it("names tiers by how few people have the achievement", () => {
    expect([71, 40, 39.9, 15, 6.2, 5, 4.1, 1, 0.7].map(rarityTier)).toEqual([1, 1, 2, 2, 3, 3, 4, 4, 5]);
  });

  it("falls back to the catalogue's difficulty until a share of users exists", () => {
    expect(difficultyTier(achievementDefinition("firstFlow"))).toBe(1);
    expect(difficultyTier(achievementDefinition("flow180"))).toBe(4);
    expect(achievementTier(achievementDefinition("firstFlow"), { percent: 0.4, basisCount: 900 })).toBe(5);
  });

  it("keeps one decimal below ten percent and none above", () => {
    expect(formatRarityPercent(6.25, "en")).toBe("6.3");
    expect(formatRarityPercent(34.4, "en")).toBe("34");
  });
});

