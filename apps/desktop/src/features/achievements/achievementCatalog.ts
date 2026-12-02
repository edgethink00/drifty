import { shiftIsoDate } from "@drifty/domain";
import type { AchievementDayFacts } from "./achievementFacts";

export type AchievementGroup = "focus" | "rhythm" | "consistency" | "unexpected";

export const ACHIEVEMENT_GROUPS: readonly AchievementGroup[] = ["focus", "rhythm", "consistency", "unexpected"];

export const ACHIEVEMENT_IDS = [
  "firstFlow",
  "flow90",
  "flow180",
  "flow300",
  "focusDay8h",
  "focusDay12h",
  "focusWeek50h",
  "earlyStart",
  "nightOwl",
  "weekendShift",
  "streak7",
  "streak30",
  "streak100",
  "eightHourWeek",
  "focus100h",
  "focus1000h",
  "driftDay",
  "noDriftDay",
  "comeback",
  "longHaul",
  "allDayer",
] as const;

export type AchievementId = typeof ACHIEVEMENT_IDS[number];

export type AchievementProgress = {
  readonly current: number;
  readonly target: number;
  readonly unit: "seconds" | "days";
};

export type AchievementEvaluation = {
  readonly id: AchievementId;
  /** Logical days on which the achievement was reached, oldest first. */
  readonly earnedDays: readonly string[];
  /** Best result so far against the goal; null where progress would only encourage the wrong thing. */
  readonly progress: AchievementProgress | null;
};

export type AchievementDefinition = {
  readonly id: AchievementId;
  readonly group: AchievementGroup;
  /** Shown as "???" with no goal until earned. */
  readonly hidden: boolean;
  /** Whether reaching it again adds to its count. One-time achievements show no count. */
  readonly repeatable: boolean;
  /** Lead order when several arrive together; higher is more notable. */
  readonly weight: number;
  /**
   * Rare, but not what the collection should lead with: a day mostly spent
   * drifting, or very long hours at the screen. Among earned medals ordered
   * rarest first these come after the rest.
   */
  readonly trailsEarned?: true;
  /**
   * The step below this one. Until it is earned this one stays out of the
   * goals under way, so the 7-, 30- and 100-day streaks, which all count the
   * same days, never fill those places together.
   */
  readonly after?: AchievementId;
};

export type AchievementEvaluationContext = {
  /** Focus from summarised days that are no longer kept one by one. */
  readonly archivedFocusSeconds?: number;
  /** The last finished day summarised; a streak still counts as going only if it reaches this day. Defaults to the last day given. */
  readonly throughDay?: string | null;
};

const MINUTE = 60;
const HOUR = 60 * MINUTE;

export const ACHIEVEMENT_THRESHOLDS = {
  firstFlowSeconds: 25 * MINUTE,
  flow90Seconds: 90 * MINUTE,
  flow180Seconds: 3 * HOUR,
  flow300Seconds: 5 * HOUR,
  focusDaySeconds: 8 * HOUR,
  focusDay12hSeconds: 12 * HOUR,
  /** Focus in one week, Monday to Sunday. */
  focusWeekSeconds: 50 * HOUR,
  /** Days in a row with focusDaySeconds or more each. */
  eightHourWeekDays: 7,
  rhythmFocusSeconds: 30 * MINUTE,
  weekendFocusSeconds: 2 * HOUR,
  /** A day counts toward a streak once it has this much recorded time. */
  streakDaySeconds: 30 * MINUTE,
  cumulativeFocusSeconds: 100 * HOUR,
  cumulativeFocus1000hSeconds: 1000 * HOUR,
  /** Days below this much recorded time are too short to call a day of drifting or of no drift. */
  wholeDaySeconds: 4 * HOUR,
  driftDayFocusShare: 0.03,
  driftDayDriftShare: 0.5,
  noDriftSeconds: MINUTE,
  /**
   * A day with no drift must also hold this much focus, so a day the
   * classifier left unsorted (no drift because nothing was judged) does not
   * count (2026-11-30: 77% of installs held it without this).
   */
  noDriftFocusSeconds: 2 * HOUR,
  comebackFocusSeconds: 4 * HOUR,
  comebackLowFocusSeconds: HOUR,
  comebackLowDays: 3,
  /** Recorded time, whatever it was spent on, on each of longHaulDays days in a row. */
  longHaulTrackedSeconds: 15 * HOUR,
  longHaulDays: 3,
  /** Recorded time in one day for the all-dayer. */
  allDayerTrackedSeconds: 20 * HOUR,
} as const;

export const ACHIEVEMENT_DEFINITIONS: readonly AchievementDefinition[] = [
  { id: "firstFlow", group: "focus", hidden: false, repeatable: false, weight: 1 },
  { id: "flow90", group: "focus", hidden: false, repeatable: true, weight: 3 },
  { id: "flow180", group: "focus", hidden: false, repeatable: true, weight: 6 },
  { id: "flow300", group: "focus", hidden: false, repeatable: true, weight: 8, after: "flow180" },
  { id: "focusDay8h", group: "focus", hidden: false, repeatable: true, weight: 5 },
  { id: "focusDay12h", group: "focus", hidden: false, repeatable: true, weight: 7, after: "focusDay8h" },
  { id: "focusWeek50h", group: "focus", hidden: false, repeatable: true, weight: 6 },
  { id: "earlyStart", group: "rhythm", hidden: false, repeatable: true, weight: 3 },
  { id: "nightOwl", group: "rhythm", hidden: false, repeatable: true, weight: 3 },
  { id: "weekendShift", group: "rhythm", hidden: false, repeatable: true, weight: 4 },
  { id: "streak7", group: "consistency", hidden: false, repeatable: true, weight: 2 },
  { id: "streak30", group: "consistency", hidden: false, repeatable: true, weight: 6, after: "streak7" },
  { id: "streak100", group: "consistency", hidden: false, repeatable: true, weight: 8, after: "streak30" },
  { id: "eightHourWeek", group: "consistency", hidden: false, repeatable: true, weight: 8, after: "focusDay8h" },
  { id: "focus100h", group: "consistency", hidden: false, repeatable: false, weight: 5 },
  { id: "focus1000h", group: "consistency", hidden: false, repeatable: false, weight: 8, after: "focus100h" },
  { id: "driftDay", group: "unexpected", hidden: false, repeatable: true, weight: 7, trailsEarned: true },
  { id: "noDriftDay", group: "unexpected", hidden: true, repeatable: true, weight: 7 },
  { id: "comeback", group: "unexpected", hidden: true, repeatable: true, weight: 7 },
  { id: "longHaul", group: "unexpected", hidden: true, repeatable: true, weight: 7, trailsEarned: true },
  { id: "allDayer", group: "unexpected", hidden: true, repeatable: true, weight: 7, trailsEarned: true },
];

export function achievementDefinition(id: AchievementId): AchievementDefinition {
  return ACHIEVEMENT_DEFINITIONS.find((definition) => definition.id === id) ?? ACHIEVEMENT_DEFINITIONS[0];
}

/** Evaluate the whole catalogue over summarised days, in any order. */
export function evaluateAchievements(
  facts: readonly AchievementDayFacts[],
  context: AchievementEvaluationContext = {},
): AchievementEvaluation[] {
  const days = [...facts].sort((left, right) => left.day.localeCompare(right.day));
  const t = ACHIEVEMENT_THRESHOLDS;
  const bestRun = maxOf(days, (day) => day.longestFocusRunSeconds);
  const result: AchievementEvaluation[] = [];
  const perDay = (id: AchievementId, reached: (day: AchievementDayFacts) => boolean, progress: AchievementProgress | null) => {
    result.push({ id, earnedDays: days.filter(reached).map((day) => day.day), progress });
  };

  perDay("firstFlow", (day) => day.longestFocusRunSeconds >= t.firstFlowSeconds, seconds(bestRun, t.firstFlowSeconds));
  perDay("flow90", (day) => day.longestFocusRunSeconds >= t.flow90Seconds, seconds(bestRun, t.flow90Seconds));
  perDay("flow180", (day) => day.longestFocusRunSeconds >= t.flow180Seconds, seconds(bestRun, t.flow180Seconds));
  perDay("flow300", (day) => day.longestFocusRunSeconds >= t.flow300Seconds, seconds(bestRun, t.flow300Seconds));
  const bestFocusDay = maxOf(days, (day) => day.focusSeconds);
  perDay("focusDay8h", (day) => day.focusSeconds >= t.focusDaySeconds, seconds(bestFocusDay, t.focusDaySeconds));
  perDay("focusDay12h", (day) => day.focusSeconds >= t.focusDay12hSeconds, seconds(bestFocusDay, t.focusDay12hSeconds));
  result.push(evaluateFocusWeek(days));
  perDay("earlyStart", (day) => day.earlyFocusSeconds >= t.rhythmFocusSeconds, seconds(maxOf(days, (day) => day.earlyFocusSeconds), t.rhythmFocusSeconds));
  perDay("nightOwl", (day) => day.lateFocusSeconds >= t.rhythmFocusSeconds, seconds(maxOf(days, (day) => day.lateFocusSeconds), t.rhythmFocusSeconds));
  result.push(evaluateWeekendShift(days));
  const recorded = (day: AchievementDayFacts) => day.trackedSeconds >= t.streakDaySeconds;
  result.push(evaluateStreak("streak7", days, 7, recorded, context.throughDay));
  result.push(evaluateStreak("streak30", days, 30, recorded, context.throughDay));
  result.push(evaluateStreak("streak100", days, 100, recorded, context.throughDay));
  result.push(evaluateStreak("eightHourWeek", days, t.eightHourWeekDays, (day) => day.focusSeconds >= t.focusDaySeconds, context.throughDay));
  result.push(evaluateCumulativeFocus("focus100h", days, context.archivedFocusSeconds ?? 0, t.cumulativeFocusSeconds));
  result.push(evaluateCumulativeFocus("focus1000h", days, context.archivedFocusSeconds ?? 0, t.cumulativeFocus1000hSeconds));
  perDay("driftDay", isDriftDay, null);
  perDay("noDriftDay", (day) => day.trackedSeconds >= t.wholeDaySeconds && day.focusSeconds >= t.noDriftFocusSeconds && day.driftSeconds < t.noDriftSeconds, null);
  result.push(evaluateComeback(days));
  // Rewards long hours in front of the screen, so these stay hidden and show no progress to chase.
  result.push({ ...evaluateStreak("longHaul", days, t.longHaulDays, (day) => day.trackedSeconds >= t.longHaulTrackedSeconds, context.throughDay), progress: null });
  perDay("allDayer", (day) => day.trackedSeconds >= t.allDayerTrackedSeconds, null);
  // Catalogue order, so every list built from this reads the same way.
  const order = new Map(ACHIEVEMENT_IDS.map((id, index) => [id, index]));
  return result.sort((left, right) => (order.get(left.id) ?? 0) - (order.get(right.id) ?? 0));
}

/** Whoop's "1% Club" for attention: a full day recorded with almost no focus and mostly drift. */
export function isDriftDay(day: AchievementDayFacts): boolean {
  const t = ACHIEVEMENT_THRESHOLDS;
  return day.trackedSeconds >= t.wholeDaySeconds
    && day.focusSeconds < day.trackedSeconds * t.driftDayFocusShare
    && day.driftSeconds >= day.trackedSeconds * t.driftDayDriftShare;
}

function evaluateWeekendShift(days: readonly AchievementDayFacts[]): AchievementEvaluation {
  const target = ACHIEVEMENT_THRESHOLDS.weekendFocusSeconds;
  const byDay = new Map(days.map((day) => [day.day, day]));
  const earnedDays: string[] = [];
  let best = 0;
  for (const sunday of days) {
    if (weekdayOf(sunday.day) !== 0) continue;
    const saturday = byDay.get(shiftIsoDate(sunday.day, -1));
    if (!saturday) continue;
    const weaker = Math.min(saturday.focusSeconds, sunday.focusSeconds);
    best = Math.max(best, weaker);
    if (weaker >= target) earnedDays.push(sunday.day);
  }
  return { id: "weekendShift", earnedDays, progress: seconds(best, target) };
}

/**
 * Fifty hours of focus in one week, Monday to Sunday, earned on the day the
 * week reaches it. Progress is the best week so far.
 */
function evaluateFocusWeek(days: readonly AchievementDayFacts[]): AchievementEvaluation {
  const target = ACHIEVEMENT_THRESHOLDS.focusWeekSeconds;
  const earnedDays: string[] = [];
  let week: string | null = null;
  let total = 0;
  let best = 0;
  for (const day of days) {
    const monday = shiftIsoDate(day.day, -((weekdayOf(day.day) + 6) % 7));
    if (monday !== week) {
      week = monday;
      total = 0;
    }
    const before = total;
    total += day.focusSeconds;
    best = Math.max(best, total);
    if (before < target && total >= target) earnedDays.push(day.day);
  }
  return { id: "focusWeek50h", earnedDays, progress: seconds(best, target) };
}

/**
 * A run of days in a row that each qualify (for a streak, enough recorded
 * time) is earned on the day it first reaches its length. Its progress is the
 * run still going: the qualifying days ending on the last finished day, or
 * nothing once a day has been missed, so what it says is left really is.
 */
function evaluateStreak(
  id: AchievementId,
  days: readonly AchievementDayFacts[],
  length: number,
  qualifies: (day: AchievementDayFacts) => boolean,
  throughDay?: string | null,
): AchievementEvaluation {
  const earnedDays: string[] = [];
  let current = 0;
  let previous: string | null = null;
  for (const day of days) {
    if (!qualifies(day)) {
      current = 0;
      previous = null;
      continue;
    }
    current = previous !== null && shiftIsoDate(previous, 1) === day.day ? current + 1 : 1;
    previous = day.day;
    // One streak counts once, on the day it first reaches the length.
    if (current === length) earnedDays.push(day.day);
  }
  const lastDay = throughDay ?? days[days.length - 1]?.day ?? null;
  const going = previous !== null && previous === lastDay ? current : 0;
  return { id, earnedDays, progress: { current: Math.min(going, length), target: length, unit: "days" } };
}

function evaluateCumulativeFocus(id: AchievementId, days: readonly AchievementDayFacts[], archivedFocusSeconds: number, target: number): AchievementEvaluation {
  let total = Math.max(0, archivedFocusSeconds);
  let reachedOn: string | null = total >= target && days[0] ? days[0].day : null;
  for (const day of days) {
    total += day.focusSeconds;
    if (reachedOn === null && total >= target) reachedOn = day.day;
  }
  return { id, earnedDays: reachedOn ? [reachedOn] : [], progress: seconds(total, target) };
}

function evaluateComeback(days: readonly AchievementDayFacts[]): AchievementEvaluation {
  const t = ACHIEVEMENT_THRESHOLDS;
  const earnedDays: string[] = [];
  let lowRun = 0;
  let previous: string | null = null;
  for (const day of days) {
    const consecutive = previous !== null && shiftIsoDate(previous, 1) === day.day;
    if (!consecutive) lowRun = 0;
    if (day.focusSeconds >= t.comebackFocusSeconds && consecutive && lowRun >= t.comebackLowDays) earnedDays.push(day.day);
    const isLowDay = day.trackedSeconds >= t.streakDaySeconds && day.focusSeconds < t.comebackLowFocusSeconds;
    lowRun = isLowDay ? lowRun + 1 : 0;
    previous = day.day;
  }
  return { id: "comeback", earnedDays, progress: null };
}

function seconds(current: number, target: number): AchievementProgress {
  return { current: Math.min(Math.max(0, Math.round(current)), target), target, unit: "seconds" };
}

function maxOf(days: readonly AchievementDayFacts[], read: (day: AchievementDayFacts) => number): number {
  return days.reduce((best, day) => Math.max(best, read(day)), 0);
}

function weekdayOf(day: string): number {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(year, month - 1, date, 12).getDay();
}

