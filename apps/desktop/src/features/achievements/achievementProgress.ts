import { formatLocalizedCompactDurationFromSeconds } from "../../lib/formatting";
import type { DisplayLanguage } from "../localization/languagePreference";
import type { Translate } from "../localization/translate";
import type { AchievementId } from "./achievementCatalog";
import { daysLabel } from "./achievementCopy";
import type { AchievementItem } from "./useAchievements";

export function progressShare(item: AchievementItem): number {
  const progress = item.progress;
  if (!progress || progress.target <= 0) return 0;
  return Math.max(0, Math.min(1, progress.current / progress.target));
}

export function progressText(item: AchievementItem, t: Translate, language: DisplayLanguage): string | null {
  const progress = item.progress;
  if (!progress || progress.current <= 0) return null;
  if (progress.unit === "days") return t("achievements.daysProgress", { current: progress.current, target: progress.target });
  return formatLocalizedCompactDurationFromSeconds(progress.current, language) + " / " + formatLocalizedCompactDurationFromSeconds(progress.target, language);
}

export function remainingText(item: AchievementItem, t: Translate, language: DisplayLanguage): string | null {
  const progress = item.progress;
  if (!progress) return null;
  const left = Math.max(0, progress.target - progress.current);
  return t("achievements.left", {
    amount: progress.unit === "days" ? daysLabel(left, t) : formatLocalizedCompactDurationFromSeconds(left, language),
  });
}

/**
 * Achievements whose progress carries on from here, a running total or a
 * streak still going, so what is left really is left. Every other bar
 * measures the best so far (the best day, run or weekend), which today's work
 * does not add to.
 */
const CARRIES_ON: ReadonlySet<AchievementId> = new Set<AchievementId>(["focus100h", "focus1000h", "streak7", "streak30", "streak100", "eightHourWeek"]);

export function carriesOn(item: AchievementItem): boolean {
  return CARRIES_ON.has(item.definition.id);
}

/**
 * Goals that carry on but take a year or more for most people. They still
 * say what is left, but do not lead the goals under way ahead of nearer ones.
 */
const FAR_OFF: ReadonlySet<AchievementId> = new Set<AchievementId>(["focus1000h"]);

/** Whether a goal under way leads the others: it carries on and is not far off. */
export function leadsGoals(item: AchievementItem): boolean {
  return carriesOn(item) && !FAR_OFF.has(item.definition.id);
}

/** The word beside a bar: "38h to go" or "16 days to go" where progress carries on, "Best so far 6h 26m" for the rest. */
export function progressNote(item: AchievementItem, t: Translate, language: DisplayLanguage): string | null {
  const progress = item.progress;
  if (!progress) return null;
  if (carriesOn(item)) return remainingText(item, t, language);
  const amount = progress.unit === "days" ? daysLabel(progress.current, t) : formatLocalizedCompactDurationFromSeconds(progress.current, language);
  return t("achievements.bestSoFar", { amount });
}

/**
 * Locked achievements already under way, closest to done first. Hidden ones
 * stay out until earned, and a next step stays out until the step below it is earned.
 */
export function closestAchievements(items: readonly AchievementItem[], limit = 2): AchievementItem[] {
  const earned = new Set(items.filter((item) => item.earned).map((item) => item.definition.id));
  return items
    .filter((item) => !item.earned && !item.definition.hidden && item.progress !== null
      && (!item.definition.after || earned.has(item.definition.after))
      && item.progress.current > 0 && item.progress.current < item.progress.target)
    .sort((left, right) => progressShare(right) - progressShare(left))
    .slice(0, limit);
}

