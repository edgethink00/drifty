import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { shiftIsoDate, type ActivitySegment, type ClassificationOptions } from "@drifty/domain";
import { getLogicalDayRange } from "../../lib/formatting";
import { buildAchievementDayFacts, type AchievementDayFacts } from "./achievementFacts";
import {
  ACHIEVEMENT_DEFINITIONS,
  type AchievementDefinition,
  type AchievementId,
  type AchievementProgress,
} from "./achievementCatalog";
import { achievementHistory, type AchievementHistory } from "./achievementHistory";
import { bestDay } from "./achievementDayMeasure";
import type { AchievementRarity } from "./achievementRarity";
import { isAchievementDesignReview, markReviewArrivalsSeen, REVIEW_RARITY, reviewArrivalsWaiting, useAchievementReviewState } from "./achievementDesignReview";
import { useAchievementRarity } from "./achievementRaritySource";
import {
  buildAppDayTotals,
  evaluateAppMilestones,
  forgetAppMilestoneHistory,
  markAppStepsAnnounced,
  unannouncedAppSteps,
  mergeAppDayTotals,
  nextAppMilestoneRange,
  readAppMilestoneStore,
  writeAppMilestoneStore,
  type AppMilestoneItem,
  type AppMilestoneStore,
  type AppStepArrival,
} from "./appMilestones";
import { REVIEW_APP_MILESTONES } from "./appMilestoneReview";
import {
  evaluateStoredAchievements,
  forgetAchievementHistory,
  markAchievementsAnnounced,
  mergeAchievementFacts,
  nextAchievementRange,
  readAchievementStore,
  storedFacts,
  unannouncedAchievements,
  writeAchievementStore,
  type AchievementStore,
  type EarnedAchievement,
} from "./achievementStore";

export type AchievementItem = {
  readonly definition: AchievementDefinition;
  readonly earned: EarnedAchievement | null;
  readonly progress: AchievementProgress | null;
  /** Share of Drifty users who have it, once a source exists; null hides every rarity figure. */
  readonly rarity: AchievementRarity | null;
  /** Every time it was earned, read-only; absent where an item is put together without its evaluation. */
  readonly history?: AchievementHistory | null;
  /** The kept daily summaries of the history days, read-only, for the figure each day reached. */
  readonly historyFacts?: Readonly<Record<string, AchievementDayFacts>>;
  /** The kept day that came closest, for achievements judged on one day's time. */
  readonly best?: { readonly day: string; readonly value: number } | null;
};

export type AchievementsStatus = "idle" | "loading" | "ready" | "error";

export type AchievementsSnapshot = {
  readonly status: AchievementsStatus;
  readonly items: readonly AchievementItem[];
  readonly unannounced: readonly AchievementId[];
  /** The first look-back found these; show them together once. */
  readonly firstLookPending: boolean;
  /**
   * False while new-achievement cards wait for shares of users to exist
   * (owner decision 2026-11-26): until then achievements are worked out,
   * reported and listed in Insights, but nothing announces them. Absent means ready.
   */
  readonly announceReady?: boolean;
  /** Focus per app or site, most first; worked out and kept on this computer only. */
  readonly apps?: readonly AppMilestoneItem[];
  /** Each app's newest step not shown in a card yet. */
  readonly appArrivals?: readonly AppStepArrival[];
  /** True until the app steps the first check found have been shown together. */
  readonly appFirstLookPending?: boolean;
};

type HistoryRange = { readonly start: string; readonly end: string };
type HistoryLoad = { readonly materialized: { readonly segments: readonly ActivitySegment[] } };

/** Load the first look-back in pieces so one request never spans the whole year. */
export const ACHIEVEMENT_LOAD_CHUNK_DAYS = 92;
/** Let the first screen finish loading before reading older history. */
export const ACHIEVEMENT_START_DELAY_MS = 4000;

export function buildAchievementItems(
  store: AchievementStore,
  rarity: Readonly<Partial<Record<AchievementId, AchievementRarity>>> = {},
): AchievementItem[] {
  const evaluations = new Map(evaluateStoredAchievements(store).map((evaluation) => [evaluation.id, evaluation]));
  const facts = storedFacts(store);
  const byDay = new Map(facts.map((entry) => [entry.day, entry]));
  return ACHIEVEMENT_DEFINITIONS.map((definition) => {
    const earned = store.earned[definition.id] ?? null;
    const evaluation = evaluations.get(definition.id);
    const history = achievementHistory(definition, earned, evaluation?.earnedDays ?? []);
    const historyFacts: Record<string, AchievementDayFacts> = {};
    for (const day of history?.days ?? []) {
      const entry = byDay.get(day);
      if (entry) historyFacts[day] = entry;
    }
    return {
      definition,
      earned,
      progress: evaluation?.progress ?? null,
      rarity: rarity[definition.id] ?? null,
      history,
      historyFacts,
      best: bestDay(definition.id, facts),
    };
  });
}

/** Split startDay..endDay into consecutive pieces of at most chunkDays, newest first. */
export function achievementLoadChunks(startDay: string, endDay: string, chunkDays = ACHIEVEMENT_LOAD_CHUNK_DAYS): { startDay: string; endDay: string }[] {
  const chunks: { startDay: string; endDay: string }[] = [];
  let chunkEnd = endDay;
  while (chunkEnd >= startDay) {
    const candidate = shiftIsoDate(chunkEnd, -(chunkDays - 1));
    const chunkStart = candidate < startDay ? startDay : candidate;
    chunks.push({ startDay: chunkStart, endDay: chunkEnd });
    chunkEnd = shiftIsoDate(chunkStart, -1);
  }
  return chunks;
}

/**
 * Summarise finished days in the background and keep achievements current.
 * Today never counts: a day is judged once it has ended, so a classification
 * fix made the same evening can still change the result.
 */
export function useAchievements({
  enabled,
  todayDay,
  startOfDayMinutes,
  classificationOptions,
  loadHistory,
  appMilestones = true,
}: {
  readonly enabled: boolean;
  /** Whether focus per app is worked out at all; off where app names are not yet checked to read well (Windows). */
  readonly appMilestones?: boolean;
  readonly todayDay: string;
  readonly startOfDayMinutes: number;
  readonly classificationOptions: ClassificationOptions;
  readonly loadHistory: (range: HistoryRange) => Promise<HistoryLoad>;
}) {
  const [store, setStore] = useState<AchievementStore>(() => readAchievementStore());
  const [appStore, setAppStore] = useState<AppMilestoneStore>(() => readAppMilestoneStore());
  const [status, setStatus] = useState<AchievementsStatus>("idle");
  const [attempt, setAttempt] = useState(0);
  const classificationOptionsRef = useRef(classificationOptions);
  classificationOptionsRef.current = classificationOptions;
  const loadHistoryRef = useRef(loadHistory);
  loadHistoryRef.current = loadHistory;

  useEffect(() => {
    if (!enabled) return undefined;
    const yesterday = shiftIsoDate(todayDay, -1);
    const range = nextAchievementRange(readAchievementStore(), yesterday);
    // App milestones keep their own range: people whose achievements are already summarised still get a year of apps.
    const appRange = appMilestones ? nextAppMilestoneRange(readAppMilestoneStore(), yesterday) : null;
    const loadRange = range && appRange
      ? { startDay: range.startDay < appRange.startDay ? range.startDay : appRange.startDay, endDay: yesterday }
      : range ?? appRange;
    if (!loadRange) {
      setStatus("ready");
      return undefined;
    }
    let cancelled = false;
    setStatus("loading");
    const timer = window.setTimeout(() => {
      void (async () => {
        const facts: AchievementDayFacts[] = [];
        const appDays: ReturnType<typeof buildAppDayTotals>["days"] = [];
        const appSources: ReturnType<typeof buildAppDayTotals>["sources"] = {};
        for (const chunk of achievementLoadChunks(loadRange.startDay, loadRange.endDay)) {
          const load = await loadHistoryRef.current(getLogicalDayRange(chunk.startDay, chunk.endDay, startOfDayMinutes));
          if (cancelled) return;
          const segments = load.materialized.segments;
          if (range) {
            facts.push(...buildAchievementDayFacts(segments, {
              ...chunk,
              startOfDayMinutes,
              classificationOptions: classificationOptionsRef.current,
            }));
          }
          if (appRange) {
            const apps = buildAppDayTotals(segments, { ...chunk, startOfDayMinutes }, classificationOptionsRef.current);
            appDays.push(...apps.days);
            Object.assign(appSources, apps.sources);
          }
        }
        if (range) {
          const next = mergeAchievementFacts(readAchievementStore(), facts, range);
          writeAchievementStore(next);
          setStore(next);
        }
        if (appRange) {
          const nextApps = mergeAppDayTotals(readAppMilestoneStore(), { days: appDays, sources: appSources }, appRange);
          writeAppMilestoneStore(nextApps);
          setAppStore(nextApps);
        }
        setStatus("ready");
      })().catch(() => {
        if (!cancelled) setStatus("error");
      });
    }, ACHIEVEMENT_START_DELAY_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [appMilestones, attempt, enabled, startOfDayMinutes, todayDay]);

  const markAnnounced = useCallback((ids: readonly AchievementId[]) => {
    if (ids.length === 0) return;
    if (markReviewArrivalsSeen(ids)) return;
    const next = markAchievementsAnnounced(readAchievementStore(), ids);
    writeAchievementStore(next);
    setStore(next);
  }, []);

  const markAppsAnnounced = useCallback((keys: readonly string[]) => {
    if (keys.length === 0 || isAchievementDesignReview()) return;
    const current = readAppMilestoneStore();
    const next = markAppStepsAnnounced(current, evaluateAppMilestones(current), keys);
    writeAppMilestoneStore(next);
    setAppStore(next);
  }, []);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  // Shares come from Drifty's server once enough installs have reported; the dev-only design review fills in example figures.
  const reviewState = useAchievementReviewState();
  const { mockRarity } = reviewState;
  const rarity = useAchievementRarity(store, enabled && status === "ready");

  const forgetHistory = useCallback(() => {
    const next = forgetAchievementHistory(readAchievementStore());
    writeAchievementStore(next);
    setStore(next);
    // Deleted history takes the focus per app with it; the next check counts what remains.
    const apps = forgetAppMilestoneHistory(readAppMilestoneStore());
    writeAppMilestoneStore(apps);
    setAppStore(apps);
    setAttempt((value) => value + 1);
  }, []);

  const snapshot = useMemo<AchievementsSnapshot>(() => {
    // A dev design review may draw some achievements as just arrived.
    const reviewWaiting = reviewArrivalsWaiting(reviewState);
    return {
      status,
      items: buildAchievementItems(store, mockRarity ? REVIEW_RARITY : rarity),
      unannounced: reviewWaiting ?? unannouncedAchievements(store),
      firstLookPending: reviewWaiting ? false : store.firstLookPending,
      announceReady: mockRarity || Object.keys(rarity).length > 0,
      ...appSnapshot(appMilestones, appStore),
    };
  }, [appMilestones, appStore, mockRarity, rarity, reviewState, status, store]);

  return { snapshot, markAnnounced, markAppsAnnounced, retry, forgetHistory };
}

/** The apps part of the snapshot: the dev design review shows example apps (with nothing waiting), people their own. */
function appSnapshot(enabled: boolean, store: AppMilestoneStore): Pick<AchievementsSnapshot, "apps" | "appArrivals" | "appFirstLookPending"> {
  if (isAchievementDesignReview()) return { apps: REVIEW_APP_MILESTONES, appArrivals: [], appFirstLookPending: false };
  if (!enabled) return { apps: [], appArrivals: [], appFirstLookPending: false };
  const apps = evaluateAppMilestones(store);
  return { apps, appArrivals: unannouncedAppSteps(apps, store), appFirstLookPending: store.firstLookPending };
}
