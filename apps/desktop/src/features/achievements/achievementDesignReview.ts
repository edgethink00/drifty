import { useSyncExternalStore } from "react";
import { shiftIsoDate } from "@drifty/domain";
import type { AchievementDefinition, AchievementId, AchievementProgress } from "./achievementCatalog";
import type { AchievementDayFacts } from "./achievementFacts";
import type { AchievementHistory } from "./achievementHistory";
import type { AchievementRarity } from "./achievementRarity";
import type { EarnedAchievement } from "./achievementStore";

// v21: only example holdings and rarity are reviewed now; older saved picks are dropped.
const REVIEW_STORAGE_KEY = "drifty.achievements.designReview.v21";

/**
 * How much of the set the dev review draws as earned, in picker order: the
 * example record as it is, nothing yet, a first one, a first few, or all.
 */
export const ACHIEVEMENT_REVIEW_HOLDINGS = ["record", "none", "one", "three", "all"] as const;

/** A named holding, or exactly this many earned in the order a newcomer tends to earn them ("count0" to "count21"). */
export type AchievementReviewHolding = (typeof ACHIEVEMENT_REVIEW_HOLDINGS)[number] | `count${number}`;

export const ACHIEVEMENT_REVIEW_HOLDING_LABELS: Readonly<Record<(typeof ACHIEVEMENT_REVIEW_HOLDINGS)[number], string>> = {
  record: "예시 기록 그대로",
  none: "하나도 못 얻음",
  one: "1개 얻음",
  three: "3개 얻음",
  all: "전부 얻음",
};

export function isAchievementReviewHolding(value: unknown): value is AchievementReviewHolding {
  return typeof value === "string" && ((ACHIEVEMENT_REVIEW_HOLDINGS as readonly string[]).includes(value) || reviewHoldingCount(value as AchievementReviewHolding) !== null);
}

/**
 * Design review only: achievements that just arrived, chosen by
 * ?achievementArrival=<id>, so the review can show which of them open the
 * new-achievement card. ?achievementRule=before replays the earlier rule, where
 * every new achievement opened it.
 */
export const ACHIEVEMENT_REVIEW_ARRIVALS = {
  common: { label: "흔한 업적만 새로 얻음", holding: "three", ids: ["firstFlow", "streak7", "flow90"] },
  mixed: { label: "흔한 업적과 드문 업적을 같이 얻음", holding: "all", ids: ["flow90", "noDriftDay"] },
  next: { label: "새로 추가된 배지를 얻음", holding: "count13", ids: ["focusDay12h", "longHaul"] },
} as const satisfies Record<string, { readonly label: string; readonly holding: AchievementReviewHolding; readonly ids: readonly AchievementId[] }>;

export type AchievementReviewArrivalId = keyof typeof ACHIEVEMENT_REVIEW_ARRIVALS;
export type AchievementReviewRule = "before" | "after";

function isArrivalId(value: unknown): value is AchievementReviewArrivalId {
  return value === "common" || value === "mixed" || value === "next";
}

/** What a newcomer tends to earn, easiest first, with how many times by now; the hidden ones come last. */
const FIRST_EARNED: readonly (readonly [AchievementId, number])[] = [
  ["firstFlow", 1], ["streak7", 1], ["flow90", 3], ["weekendShift", 2], ["focusDay8h", 2], ["earlyStart", 4], ["flow180", 2],
  ["nightOwl", 3], ["driftDay", 1], ["focus100h", 1], ["streak30", 1], ["comeback", 1], ["noDriftDay", 1],
  ["focusWeek50h", 2], ["focusDay12h", 1], ["longHaul", 1], ["eightHourWeek", 1], ["allDayer", 1], ["streak100", 1], ["flow300", 1], ["focus1000h", 1],
];

/** Design review only: the earned record and history of one of the first few, ending a few days before today's example. */
export function reviewFirstEarned(index: number): { readonly id: AchievementId; readonly earned: EarnedAchievement; readonly history: AchievementHistory } | null {
  const entry = FIRST_EARNED[index];
  if (!entry) return null;
  const [id, count] = entry;
  const lastDay = shiftIsoDate(REVIEW_LAST_DAY, -index * 2);
  const days = Array.from({ length: count }, (_, step) => shiftIsoDate(lastDay, -step * 4));
  return { id, earned: { firstDay: days[days.length - 1]!, lastDay, count }, history: { days, earlier: 0 } };
}

/** How many of the first few each holding keeps. */
export const REVIEW_HOLDING_COUNT: Readonly<Partial<Record<AchievementReviewHolding, number>>> = { none: 0, one: 1, three: 3 };

/** How many achievements a holding keeps earned, from the newcomer's order; null for the record and "all". */
export function reviewHoldingCount(holding: AchievementReviewHolding): number | null {
  const named = REVIEW_HOLDING_COUNT[holding];
  if (named !== undefined) return named;
  const match = /^count(\d{1,2})$/.exec(holding);
  const count = match ? Number(match[1]) : Number.NaN;
  return Number.isInteger(count) && count <= FIRST_EARNED.length ? count : null;
}

/**
 * Dev-server design review only: ?achievementReview=1 turns on example rarity
 * figures, example holdings (none to all earned) and card previews, driven from the
 * review page around the app (AchievementReviewBridge). import.meta.env.DEV is
 * false in production builds, so the review never reaches people.
 */
export function isAchievementDesignReview(): boolean {
  return import.meta.env.DEV
    && typeof window !== "undefined"
    && new URLSearchParams(window.location.search).get("achievementReview") === "1";
}

type ReviewState = {
  readonly mockRarity: boolean;
  /** How much of the set is drawn as earned. */
  readonly holding: AchievementReviewHolding;
  /** Achievements drawn as just arrived, or null for the stored record. */
  readonly arrival: AchievementReviewArrivalId | null;
  readonly rule: AchievementReviewRule;
  /** Arrivals already shown in this review, by the card or the tab. */
  readonly seen: readonly AchievementId[];
};

function initialState(): ReviewState {
  if (!isAchievementDesignReview()) return { mockRarity: false, holding: "record", arrival: null, rule: "after", seen: [] };
  let saved: Partial<ReviewState> = {};
  try {
    saved = JSON.parse(window.localStorage.getItem(REVIEW_STORAGE_KEY) ?? "{}") as Partial<ReviewState>;
  } catch {
    saved = {};
  }
  const search = new URLSearchParams(window.location.search);
  const arrival = search.get("achievementArrival");
  if (isArrivalId(arrival)) {
    // An arrival scenario sets its own holding and the example shares the card is judged by.
    return {
      mockRarity: true,
      holding: ACHIEVEMENT_REVIEW_ARRIVALS[arrival].holding,
      arrival,
      rule: search.get("achievementRule") === "before" ? "before" : "after",
      seen: [],
    };
  }
  return {
    mockRarity: typeof saved.mockRarity === "boolean" ? saved.mockRarity : true,
    // ?achievementHolding=<id> wins over the saved choice.
    holding: [search.get("achievementHolding"), saved.holding].find(isAchievementReviewHolding) ?? "record",
    arrival: null,
    rule: "after",
    seen: [],
  };
}

let state: ReviewState | null = null;
const listeners = new Set<() => void>();

function current(): ReviewState {
  if (!state) state = initialState();
  return state;
}

export function setAchievementReviewState(patch: Partial<ReviewState>): void {
  state = { ...current(), ...patch };
  // An arrival scenario lives in its link alone and leaves the saved choices as they were.
  if (state.arrival) {
    for (const listener of listeners) listener();
    return;
  }
  try {
    window.localStorage.setItem(REVIEW_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Review choice is kept for this session only.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useAchievementReviewState(): ReviewState {
  return useSyncExternalStore(subscribe, current, current);
}

/** The review's arrivals not yet shown, or null outside an arrival scenario. */
export function reviewArrivalsWaiting(state: ReviewState): AchievementId[] | null {
  if (!state.arrival) return null;
  return ACHIEVEMENT_REVIEW_ARRIVALS[state.arrival].ids.filter((id) => !state.seen.includes(id));
}

/** In an arrival scenario, records arrivals as shown instead of touching the stored record; false otherwise. */
export function markReviewArrivalsSeen(ids: readonly AchievementId[]): boolean {
  const state = current();
  if (!state.arrival) return false;
  setAchievementReviewState({ seen: [...new Set([...state.seen, ...ids])] });
  return true;
}

/**
 * Example records for the everything-earned view: a spread of medal metals and
 * one long history whose oldest times are folded away. `kept` days, `every`
 * days apart, end on the last day; the rest of `count` came earlier.
 */
const REVIEW_EARNED: Readonly<Partial<Record<AchievementId, { readonly count: number; readonly kept: number; readonly every: number }>>> = {
  focusDay8h: { count: 12, kept: 12, every: 9 },
  earlyStart: { count: 57, kept: 45, every: 4 },
  nightOwl: { count: 3, kept: 3, every: 17 },
  streak30: { count: 2, kept: 2, every: 61 },
  driftDay: { count: 6, kept: 6, every: 11 },
};

const REVIEW_LAST_DAY = "2026-11-20";
/** The review reads as the morning after the example record's last day, when its newest achievements arrive. */
export const REVIEW_TODAY = shiftIsoDate(REVIEW_LAST_DAY, 1);
/** How far before the oldest kept example day the folded-away times began. */
const REVIEW_FOLDED_SPAN_DAYS = 400;

const HOUR = 3600;
/** Example figures the last day reached, per achievement judged on one day, so the card and popup show "what the day reached". */
const REVIEW_DAY_FIGURES: Readonly<Partial<Record<AchievementId, Partial<Omit<AchievementDayFacts, "day">>>>> = {
  firstFlow: { longestFocusRunSeconds: 0.55 * HOUR },
  flow90: { longestFocusRunSeconds: 1.7 * HOUR },
  flow180: { longestFocusRunSeconds: 3.2 * HOUR },
  flow300: { longestFocusRunSeconds: 5.15 * HOUR },
  focusDay8h: { focusSeconds: 8.4 * HOUR },
  focusDay12h: { focusSeconds: 12.25 * HOUR },
  weekendShift: { focusSeconds: 2.5 * HOUR },
  earlyStart: { earlyFocusSeconds: 0.7 * HOUR },
  nightOwl: { lateFocusSeconds: 0.65 * HOUR },
  noDriftDay: { trackedSeconds: 6.2 * HOUR, focusSeconds: 4.1 * HOUR },
  driftDay: { trackedSeconds: 5 * HOUR, driftSeconds: 2.9 * HOUR },
  allDayer: { trackedSeconds: 20.6 * HOUR },
};

function reviewDayFacts(id: AchievementId, day: string): Record<string, AchievementDayFacts> {
  const figures = REVIEW_DAY_FIGURES[id];
  if (!figures) return {};
  return { [day]: { day, trackedSeconds: 0, focusSeconds: 0, driftSeconds: 0, longestFocusRunSeconds: 0, earlyFocusSeconds: 0, lateFocusSeconds: 0, ...figures } };
}

/** Example progress for goals not reached yet, where the browser preview has no records of its own. */
const REVIEW_PROGRESS: Readonly<Partial<Record<AchievementId, AchievementProgress>>> = {
  flow90: { current: 1.2 * HOUR, target: 1.5 * HOUR, unit: "seconds" },
  flow180: { current: 1.7 * HOUR, target: 3 * HOUR, unit: "seconds" },
  flow300: { current: 3.4 * HOUR, target: 5 * HOUR, unit: "seconds" },
  focusDay8h: { current: 6.4 * HOUR, target: 8 * HOUR, unit: "seconds" },
  focusDay12h: { current: 9.1 * HOUR, target: 12 * HOUR, unit: "seconds" },
  streak30: { current: 12, target: 30, unit: "days" },
  streak100: { current: 41, target: 100, unit: "days" },
  focus100h: { current: 62 * HOUR, target: 100 * HOUR, unit: "seconds" },
  focus1000h: { current: 318 * HOUR, target: 1000 * HOUR, unit: "seconds" },
};

/** Design review only: a goal not reached yet with example progress when it has none of its own. */
export function withReviewProgress<T extends { readonly definition: AchievementDefinition; readonly earned: unknown; readonly progress: AchievementProgress | null }>(item: T): T {
  if (item.earned || (item.progress && item.progress.current > 0)) return item;
  const progress = REVIEW_PROGRESS[item.definition.id];
  return progress ? { ...item, progress } : item;
}

/** Design review only: an earned record and history for an achievement drawn as earned. */
export function reviewEarnedExample(definition: AchievementDefinition): { readonly earned: EarnedAchievement; readonly history: AchievementHistory; readonly historyFacts: Readonly<Record<string, AchievementDayFacts>> } {
  const example = definition.repeatable ? REVIEW_EARNED[definition.id] : undefined;
  const historyFacts = reviewDayFacts(definition.id, REVIEW_LAST_DAY);
  if (!example) return { earned: { firstDay: REVIEW_LAST_DAY, lastDay: REVIEW_LAST_DAY, count: 1 }, history: { days: [REVIEW_LAST_DAY], earlier: 0 }, historyFacts };
  const days = Array.from({ length: example.kept }, (_, index) => shiftIsoDate(REVIEW_LAST_DAY, -index * example.every));
  const earlier = example.count - example.kept;
  const firstDay = earlier > 0 ? shiftIsoDate(days[days.length - 1], -REVIEW_FOLDED_SPAN_DAYS) : days[days.length - 1];
  return { earned: { firstDay, lastDay: REVIEW_LAST_DAY, count: example.count }, history: { days, earlier }, historyFacts };
}

/** Example figures for reviewing how rarity reads; not measured from anyone. */
export const REVIEW_RARITY: Readonly<Record<AchievementId, AchievementRarity>> = {
  firstFlow: { percent: 71, basisCount: 1240 },
  flow90: { percent: 34, basisCount: 1240 },
  flow180: { percent: 6.2, basisCount: 1240 },
  flow300: { percent: 0.4, basisCount: 1240 },
  focusDay8h: { percent: 9, basisCount: 1240 },
  focusDay12h: { percent: 1.8, basisCount: 1240 },
  focusWeek50h: { percent: 3.1, basisCount: 1240 },
  earlyStart: { percent: 12, basisCount: 1240 },
  nightOwl: { percent: 8, basisCount: 1240 },
  weekendShift: { percent: 15, basisCount: 1240 },
  streak7: { percent: 41, basisCount: 1240 },
  streak30: { percent: 4.1, basisCount: 1240 },
  streak100: { percent: 0.6, basisCount: 1240 },
  eightHourWeek: { percent: 0.9, basisCount: 1240 },
  focus100h: { percent: 18, basisCount: 1240 },
  focus1000h: { percent: 0.8, basisCount: 1240 },
  driftDay: { percent: 2.3, basisCount: 1240 },
  noDriftDay: { percent: 0.7, basisCount: 1240 },
  comeback: { percent: 3.4, basisCount: 1240 },
  longHaul: { percent: 1.1, basisCount: 1240 },
  allDayer: { percent: 0.3, basisCount: 1240 },
};
