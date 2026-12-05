import { achievementDay, shownRarity } from "./achievementCopy";
import { almostThere, type AlmostThereEntry } from "./achievementCollection";
import { progressShare } from "./achievementProgress";
import { achievementTier, type AchievementTier } from "./achievementRarity";
import type { AchievementItem } from "./useAchievements";
import type { AppMilestoneHours, AppMilestoneItem } from "./appMilestones";

/** How earned rows are ordered: latest day first, fewest holders first, or most times first. */
export type EarnedRowOrder = "recent" | "rarest" | "most";

/**
 * The achievements in list order for a single-column list of rows: what is
 * almost done, then what is earned, then what is not yet, with the hidden ones
 * last. Every achievement lands in exactly one part.
 */
export type AchievementRowParts = {
  /** Locked achievements under way, furthest along first. */
  readonly almost: readonly AlmostThereEntry[];
  readonly earned: readonly AchievementItem[];
  /** Locked, not hidden, and not in `almost`: furthest along first, then catalogue order. */
  readonly notYet: readonly AchievementItem[];
  /** Hidden and not earned yet, in catalogue order. */
  readonly hidden: readonly AchievementItem[];
};

function byRecent(left: AchievementItem, right: AchievementItem): number {
  return (achievementDay(right) ?? "").localeCompare(achievementDay(left) ?? "")
    || right.definition.weight - left.definition.weight;
}

/** 1 for the achievements the collection does not lead with, 0 for the rest. */
function trailRank(item: AchievementItem): number {
  return item.definition.trailsEarned ? 1 : 0;
}

/**
 * Fewest holders first, with the ones that trail (a drifting day, very long
 * hours) after the rest; without rarity the catalogue's sense of difficulty
 * stands in.
 */
function byRarest(left: AchievementItem, right: AchievementItem): number {
  const trail = trailRank(left) - trailRank(right);
  if (trail !== 0) return trail;
  const leftRarity = shownRarity(left);
  const rightRarity = shownRarity(right);
  if (leftRarity && rightRarity && leftRarity.percent !== rightRarity.percent) return leftRarity.percent - rightRarity.percent;
  return achievementTier(right.definition, rightRarity) - achievementTier(left.definition, leftRarity) || byRecent(left, right);
}

function byMost(left: AchievementItem, right: AchievementItem): number {
  return (right.earned?.count ?? 0) - (left.earned?.count ?? 0) || byRecent(left, right);
}

const EARNED_ORDER: Readonly<Record<EarnedRowOrder, (left: AchievementItem, right: AchievementItem) => number>> = {
  recent: byRecent,
  rarest: byRarest,
  most: byMost,
};

/**
 * Split the achievements into list order. `almost` caps how many under-way
 * goals lead the list (Infinity: every one under way); the rest wait in
 * `notYet`, still furthest along first.
 */
export function achievementRowParts(
  items: readonly AchievementItem[],
  { almost = 3, earned = "recent" }: { readonly almost?: number; readonly earned?: EarnedRowOrder } = {},
): AchievementRowParts {
  const leading = almost > 0 ? almostThere(items, { limit: almost }) : [];
  const leadingIds = new Set(leading.map((entry) => entry.item.definition.id));
  const catalogue = new Map(items.map((item, index) => [item.definition.id, index]));
  return {
    almost: leading,
    earned: items.filter((item) => item.earned).sort(EARNED_ORDER[earned]),
    notYet: items
      .filter((item) => !item.earned && !item.definition.hidden && !leadingIds.has(item.definition.id))
      .sort((left, right) => progressShare(right) - progressShare(left)
        || (catalogue.get(left.definition.id) ?? 0) - (catalogue.get(right.definition.id) ?? 0)),
    hidden: items.filter((item) => !item.earned && item.definition.hidden),
  };
}

/**
 * Where an app medal stands among the achievements' tiers. No shares of users
 * exist for apps, so the step decides: 100 hours of focus with one app is at
 * least as hard as 100 hours in all.
 */
export const APP_MEDAL_TIER: Readonly<Record<AppMilestoneHours, AchievementTier>> = { 100: 3, 250: 4, 500: 4, 1000: 5 };

export type EarnedTile =
  | { readonly kind: "achievement"; readonly item: AchievementItem }
  | { readonly kind: "app"; readonly item: AppMilestoneItem; readonly hours: AppMilestoneHours };

/**
 * The earned achievements, already rarest first, with each app's highest
 * medal placed by its tier: after the achievements of the same tier and
 * before the ones that trail.
 */
export function earnedTiles(earned: readonly AchievementItem[], apps: readonly AppMilestoneItem[]): EarnedTile[] {
  const achievementTiles = earned.map((item): EarnedTile => ({ kind: "achievement", item }));
  const appTiles = apps.flatMap((item): EarnedTile[] => (item.tier === null ? [] : [{ kind: "app", item, hours: item.tier }]));
  const placement = (tile: EarnedTile) => tile.kind === "app"
    ? { trail: 0, tier: APP_MEDAL_TIER[tile.hours] }
    : { trail: trailRank(tile.item), tier: achievementTier(tile.item.definition, shownRarity(tile.item)) };
  // Array sort is stable, so the rarest-first order and the apps' own order hold within a tier.
  return [...achievementTiles, ...appTiles].sort((left, right) => {
    const leftPlace = placement(left);
    const rightPlace = placement(right);
    return leftPlace.trail - rightPlace.trail || rightPlace.tier - leftPlace.tier;
  });
}
