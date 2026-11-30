import { closestAchievements, leadsGoals, progressShare } from "./achievementProgress";
import type { AchievementItem } from "./useAchievements";

/** One goal close to done: a locked achievement already under way. */
export type AlmostThereEntry = {
  readonly item: AchievementItem;
  /** How far along, 0–1. */
  readonly share: number;
};

/**
 * The achievements under way. Those whose progress carries on from here (a
 * running total or a streak still going) lead, because today's work moves
 * their bars; goals measured by a best day, run or weekend follow. Each kind
 * is furthest along first; the 1,000-hour total, a year or more away, waits
 * with the best-day goals. Hidden achievements stay out until earned.
 */
export function almostThere(items: readonly AchievementItem[], { limit = 3 }: { readonly limit?: number } = {}): AlmostThereEntry[] {
  const underWay = closestAchievements(items, items.length);
  return [...underWay.filter(leadsGoals), ...underWay.filter((item) => !leadsGoals(item))]
    .map((item) => ({ item, share: progressShare(item) }))
    .slice(0, limit);
}
