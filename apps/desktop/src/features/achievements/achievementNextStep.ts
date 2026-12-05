import { dayMeasureKind } from "./achievementDayMeasure";
import { progressShare } from "./achievementProgress";
import type { AchievementItem } from "./useAchievements";

/**
 * The achievement one step up from one just earned, for the card to point at
 * the way a milestone card points at the next one: the step that names it as
 * the one below (`after`), measured the same way when one is, else closest to
 * done; failing that a harder goal measured the same way (a longer run, more
 * focus in a day). Only goals under way count: not hidden, with progress, and
 * with their own step below already earned. Null when none is.
 */
export function nextAchievementStep(lead: AchievementItem, items: readonly AchievementItem[]): AchievementItem | null {
  const earned = new Set(items.filter((item) => item.earned).map((item) => item.definition.id));
  earned.add(lead.definition.id);
  const open = items.filter((item) => !item.earned && !item.definition.hidden && item.progress !== null
    && (!item.definition.after || earned.has(item.definition.after)));
  const nearest = (list: readonly AchievementItem[]) => [...list].sort((left, right) => left.progress!.target - right.progress!.target)[0] ?? null;
  const kind = dayMeasureKind(lead.definition.id);
  const sameMeasure = (item: AchievementItem) => kind !== null && dayMeasureKind(item.definition.id) === kind;
  const direct = open.filter((item) => item.definition.after === lead.definition.id);
  const directSame = nearest(direct.filter(sameMeasure));
  if (directSame) return directSame;
  if (direct.length > 0) return [...direct].sort((left, right) => progressShare(right) - progressShare(left))[0]!;
  const leadTarget = lead.progress?.target;
  if (!kind || leadTarget === undefined) return null;
  return nearest(open.filter((item) => sameMeasure(item) && item.progress!.unit === lead.progress!.unit && item.progress!.target > leadTarget));
}
