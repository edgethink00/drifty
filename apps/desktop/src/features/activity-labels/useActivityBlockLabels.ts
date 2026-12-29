import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { retryTrackerDatabaseRead } from "../../lib/api/trackerErrors";
import { pendingMergedBlockTitleRequests, saveMergedBlockTitle, subscribeMergedBlockTitleRequests, useMergedBlockTitles } from "./mergedBlockTitleStore";
import { createMergedBlockTitleInference } from "./mergedBlockTitleInference";
import {
  ACTIVITY_TIMELINE_MIN_WINDOW_TITLE_COVERAGE,
  ACTIVITY_TIMELINE_SESSION_GAP_MS,
  activityTimelineTitleCoverage,
  activityTimelineWindowAnswered,
  activityTimelineWindowSaveInput,
  activityTimelineCardPromptInput,
  activityCardDetailIdentities,
  activityCardDetailRuns,
  activitySecondsWithinInterval,
  buildActivityTimelineCardPromptFromInput,
  buildActivityTimelineRecords,
  buildActivityTimelineWindows,
  decideActivityTimelineCards,
  listedActivityTimelineRecords,
  logicalDayIsoDateForDate,
  ownDeviceTime,
  storedActivityTimelineCards,
  shiftIsoDate,
  undescribedSegments,
  type ActivityBlockLabelLanguage,
  type ActivityBlockLabelRecord,
  type ActivityCardDetailIdentity,
  type ActivityCardDetailRun,
  type ActivityTimelineWindow,
  type ActivityTimelineWindowRecord,
  type ActivityTimelineWindowSaveInput,
  type ActivitySegment,
  type ClassificationOptions,
  type TrackerApi,
  buildMergedBlockTitlePromptFromInput,
  mergedBlockTitlePromptInput,
  parseMergedBlockTitle,
} from "@drifty/domain";
import { buildIsoDayList, getLogicalDayRange } from "../../lib/formatting";
import { buildWeekDashboardDayModel } from "../dashboard/weekDashboardModel";
import { buildWeekTimelineEvents } from "../dashboard/weekTimelineEvents";
import { computerCardWindows } from "./computerCards";
import type { WeekCalendarEvent } from "../dashboard/weekCalendar";
import type { AnalysisAiSetupState } from "../settings/analysisModelSetup";
import { AI_PRIVACY_REQUEST_SETTINGS_CHANGED_EVENT, readAiPrivacyRequestSettings } from "../settings/aiPrivacyRequestSettings";
import type { ProjectPassInferenceDeps } from "../classification/projectPassInference";
import {
  ACTIVITY_LABEL_SETTLE_MS,
  buildActivityLabelBlocks,
  buildActivityLabelIndex,
  type ActivityLabelBlock,
  type ActivityLabelIndex,
} from "./activityLabelBlocks";
import { consumeActivityLabelRequest, consumeMergedBlockTitleRequest } from "./activityLabelBudget";
import { createActivityLabelInference, type ActivityLabelInference } from "./activityLabelInference";

const CLOCK_TICK_MS = 60_000;
const FAILURE_BACKOFF_MS = 15 * 60_000;
const BUDGET_BACKOFF_MS = 30 * 60_000;
/** A failed merged block name waits longer: it is a refinement, and an edge without the request
 *  type answers every try with an error. */
const MERGED_TITLE_FAILURE_BACKOFF_MS = 3 * 60 * 60_000;
/** Background cadence for today's and yesterday's windows. */
const BACKGROUND_TICK_MS = 10 * 60_000;
const EMPTY_LABELS: readonly ActivityBlockLabelRecord[] = [];
const EMPTY_WINDOWS: readonly ActivityTimelineWindowRecord[] = [];

/** A window that has not closed yet: no later record, and its last record is recent. */
export function activityTimelineWindowOpen(window: ActivityTimelineWindow, nowMs: number): boolean {
  return !window.followed && nowMs - window.endMs < ACTIVITY_TIMELINE_SESSION_GAP_MS + ACTIVITY_LABEL_SETTLE_MS;
}

/** A stretch's time-ordered log and its recorded time. */
export type ActivityDetailLogResult = {
  readonly runs: readonly ActivityCardDetailRun[];
  readonly recordedSeconds: number;
  /** The stretch's apps and sites, most time first, from the same records as its runs. */
  readonly identities: readonly ActivityCardDetailIdentity[];
};

export type ActivityLabelsController = {
  readonly index: ActivityLabelIndex;
  /** Stored-card boundaries before B; absent on older/standalone controllers. */
  readonly weekCalendarEvents?: ReadonlyMap<string, readonly WeekCalendarEvent[]>;
  /**
   * A stretch's activities in time order (activityCardDetailRuns): the stored cards over it name
   * their records, the rest go by app. Absent on older/standalone controllers.
   */
  readonly detailLog?: (startMs: number, endMs: number, segmentIds: readonly string[], computer?: boolean) => ActivityDetailLogResult;
  /** One computer's blocks of a day and their names, for its own column in Your Day (computerCards.ts). */
  readonly forComputer?: (day: string, records: readonly ActivitySegment[]) => { readonly events: ReadonlyMap<string, readonly WeekCalendarEvent[]>; readonly index: ActivityLabelIndex };
  readonly editingEnabled: boolean;
  readonly saveUserLabel: (block: ActivityLabelBlock, title: string, description: string) => Promise<void>;
  readonly resetUserLabel: (block: ActivityLabelBlock) => Promise<void>;
  /** Windows still open (no 20-minute break and under the window limit yet): their names are on the way. */
  readonly openWindows?: readonly { readonly startMs: number; readonly endMs: number }[];
  /** Names are being made (a model is connected and titles may be read), so an open window will be named. */
  readonly namesExpected?: boolean;
  /** Names stored for merged blocks (mergedBlockTitleStore), in the language of the cards. */
  readonly mergedTitles?: { readonly language: string; readonly get: (key: string) => string | undefined };
  /** The visible range's stored names have not been read yet (a new range just opened). */
  readonly loading?: boolean;
  /** The last read range had stored names, so this range's blocks are likely to be named too. */
  readonly namesLikely?: boolean;
};

export type UseActivityBlockLabelsArgs = {
  readonly tracker: TrackerApi;
  /** Dashboard Day/Week is showing live tracker data (not a replay or preview fixture). */
  readonly active: boolean;
  /**
   * Make cards for today's and yesterday's finished windows even while Day
   * and Week are closed (live tracker only, never a replay or preview).
   */
  readonly background?: boolean;
  readonly startDay: string;
  readonly endDay: string;
  /** Week view's canonical blocks; Day view computes its own from the same segments. */
  readonly weekCalendarEvents: ReadonlyMap<string, readonly WeekCalendarEvent[]> | null;
  readonly segments: readonly ActivitySegment[];
  readonly classificationOptions: ClassificationOptions;
  readonly startOfDayMinutes: number;
  readonly language: ActivityBlockLabelLanguage;
  readonly analysisConnected: boolean;
  readonly analysisSetup: AnalysisAiSetupState;
  readonly analysisOwnerId: string | null;
  readonly analysisCloudRecovery: boolean;
  readonly requestScopeKey: string;
  readonly canFallbackToCloud?: () => boolean;
  readonly resolveOpenRouterKey: () => Promise<string | null>;
  readonly onProviderUnavailable?: ProjectPassInferenceDeps["onProviderUnavailable"];
  readonly now?: () => number;
};

function usePrivacyPolicy() {
  const [settings, setSettings] = useState(readAiPrivacyRequestSettings);
  useEffect(() => {
    const sync = () => setSettings(readAiPrivacyRequestSettings());
    window.addEventListener(AI_PRIVACY_REQUEST_SETTINGS_CHANGED_EVENT, sync);
    return () => window.removeEventListener(AI_PRIVACY_REQUEST_SETTINGS_CHANGED_EVENT, sync);
  }, []);
  return useMemo(
    () => ({ windowTitle: settings.optional.windowTitle, contentContext: settings.optional.contentContext }),
    [settings.optional.contentContext, settings.optional.windowTitle],
  );
}

function localDay(ms: number): string {
  const date = new Date(ms);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

/**
 * Loads stored timeline cards for the visible Day/Week range, asks the
 * analysis model to describe finished activity windows one at a time (the
 * range on screen, and today's and yesterday's windows in the background),
 * and exposes the user's per-block choice to hide a name. Every
 * failure is silent: the block keeps its existing app/site text.
 * Like project analysis it has no switch of its own: it asks whenever an
 * Intelligence model is connected, and the AI privacy title switches decide
 * which titles it may read (with both off, no window has a title to send).
 */
export function useActivityBlockLabels(args: UseActivityBlockLabelsArgs): ActivityLabelsController | null {
  const {
    tracker, active, startDay, endDay, weekCalendarEvents, segments, classificationOptions, startOfDayMinutes,
    language, analysisConnected, analysisSetup, requestScopeKey, resolveOpenRouterKey, analysisOwnerId,
    analysisCloudRecovery, canFallbackToCloud, onProviderUnavailable,
  } = args;
  const background = args.background ?? false;
  const policy = usePrivacyPolicy();
  const supported = Boolean(tracker.getActivityBlockLabels && tracker.getActivityTimelineCards && tracker.saveActivityTimelineWindow);
  const range = useMemo(() => getLogicalDayRange(startDay, endDay, startOfDayMinutes), [endDay, startDay, startOfDayMinutes]);
  const rangeKey = range.start + "|" + range.end;
  const [labelState, setLabelState] = useState<{
    readonly key: string;
    readonly labels: readonly ActivityBlockLabelRecord[];
    readonly windows: readonly ActivityTimelineWindowRecord[];
  }>({ key: "", labels: EMPTY_LABELS, windows: EMPTY_WINDOWS });
  const [nowMs, setNowMs] = useState(() => (args.now ?? Date.now)());
  const [revision, setRevision] = useState(0);
  const mountedRef = useRef(true);
  const scopeRef = useRef("");
  const runningRef = useRef(false);
  // Only successful saves settle a window for this session. No-model empty
  // windows are checked once again when the allowed evidence changes.
  const settledRef = useRef(new Set<string>());
  const backoffUntilRef = useRef(0);
  const pendingSaveRef = useRef<{ evidence: string; input: ActivityTimelineWindowSaveInput } | null>(null);
  const saveScopeRef = useRef(0);
  const nowRef = useRef(args.now);
  nowRef.current = args.now;
  const scope = [rangeKey, language, requestScopeKey, policy.windowTitle, policy.contentContext].join("|");
  scopeRef.current = scope;
  const backgroundScope = [language, requestScopeKey, policy.windowTitle, policy.contentContext, startOfDayMinutes].join("|");
  const backgroundScopeRef = useRef("");
  backgroundScopeRef.current = backgroundScope;
  const [backgroundTick, setBackgroundTick] = useState(0);
  const titlesEnabled = policy.windowTitle || policy.contentContext;

  useEffect(() => {
    backoffUntilRef.current = 0;
  }, [requestScopeKey]);

  useEffect(() => {
    saveScopeRef.current += 1;
    pendingSaveRef.current = null;
  }, [analysisCloudRecovery, analysisConnected, analysisOwnerId, analysisSetup.provider, scope, tracker]);

  useEffect(() => {
    settledRef.current.clear();
  }, [policy.contentContext, policy.windowTitle]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!active) return;
    const interval = window.setInterval(() => setNowMs((nowRef.current ?? Date.now)()), CLOCK_TICK_MS);
    return () => window.clearInterval(interval);
  }, [active]);

  // Record deletion removes labels in the tracker, so a changed record set reloads them.
  const segmentCount = segments.length;
  useEffect(() => {
    if (!active || !supported || !tracker.getActivityBlockLabels || !tracker.getActivityTimelineCards) return;
    let cancelled = false;
    const query = { start: range.start, end: range.end };
    void retryTrackerDatabaseRead(
      () => Promise.all([tracker.getActivityBlockLabels!(query), tracker.getActivityTimelineCards!(query)]),
      () => !cancelled,
    ).then(([labels, windows]) => {
      if (!cancelled) setLabelState({ key: rangeKey, labels, windows });
    }).catch(() => {
      if (!cancelled) setLabelState({ key: rangeKey, labels: EMPTY_LABELS, windows: EMPTY_WINDOWS });
    });
    return () => { cancelled = true; };
  }, [active, range.end, range.start, rangeKey, revision, segmentCount, supported, tracker]);

  const segmentsById = useMemo(() => new Map(segments.map((segment) => [segment.id, segment])), [segments]);
  const eventsByDay = useMemo<ReadonlyMap<string, readonly WeekCalendarEvent[]>>(() => {
    if (!active) return new Map();
    if (weekCalendarEvents && weekCalendarEvents.size > 0) return weekCalendarEvents;
    return new Map(buildIsoDayList(startDay, endDay).map((day) => [
      day,
      buildWeekDashboardDayModel({ day, segments: [...segments], classificationOptions, startOfDayMinutes }).calendarEvents,
    ]));
  }, [active, classificationOptions, endDay, segments, startDay, startOfDayMinutes, weekCalendarEvents]);

  // Opening a wider range (Day to Week) keeps the previous read's names for the
  // days it covered until the new read arrives, so those blocks are named at once.
  const [previousStart, previousEnd] = labelState.key.split("|");
  const previousReadInRange = labelState.key !== "" && labelState.key !== rangeKey
    && Date.parse(previousStart) >= Date.parse(range.start) && Date.parse(previousEnd) <= Date.parse(range.end);
  const readCoversRange = labelState.key === rangeKey || previousReadInRange;
  const labels = readCoversRange ? labelState.labels : EMPTY_LABELS;
  const storedWindows = readCoversRange ? labelState.windows : EMPTY_WINDOWS;
  const loading = labelState.key !== rangeKey;
  const namesLikely = labelState.labels.length > 0 || labelState.windows.some((window) => window.cards.length > 0);
  const storedCards = useMemo(() => storedActivityTimelineCards(storedWindows, language), [language, storedWindows]);
  const timelineEvents = useMemo(() => buildWeekTimelineEvents(eventsByDay, segments, storedCards, {
    startOfDayMinutes, classificationOptions,
  }), [classificationOptions, eventsByDay, segments, startOfDayMinutes, storedCards]);
  const detailLog = useCallback((startMs: number, endMs: number, segmentIds: readonly string[], computer = false) => {
    // One computer's card lists that computer's records only, without the time shared with others.
    const device = computer ? segmentsById.get(segmentIds[0] ?? "")?.deviceId || "" : null;
    const byId = device === null ? segmentsById : new Map(ownDeviceTime([...segmentsById.values()].filter((segment) => (segment.deviceId || "") === device)).map((segment) => [segment.id, segment]));
    const cards = storedCards
      .filter((card) => card.endMs > startMs && card.startMs < endMs)
      .map((card) => ({ title: card.record.title, segmentIds: card.record.segmentIds.filter((id) => byId.has(id)),
        details: card.details.map((detail) => ({ ...detail, segmentIds: detail.segmentIds.filter((id) => byId.has(id)) })).filter((detail) => detail.segmentIds.length > 0) }));
    const inCards = new Set(cards.flatMap((card) => card.segmentIds));
    let recordedSeconds = 0;
    for (const id of new Set(segmentIds)) {
      const segment = byId.get(id);
      if (segment) recordedSeconds += activitySecondsWithinInterval(segment, startMs, endMs);
    }
    return {
      runs: activityCardDetailRuns(cards, byId, startMs, endMs, segmentIds.filter((id) => !inCards.has(id))),
      recordedSeconds,
      identities: activityCardDetailIdentities(byId, startMs, endMs, segmentIds),
    };
  }, [segmentsById, storedCards]);
  const blocks = useMemo(
    () => buildActivityLabelBlocks(timelineEvents, { startOfDayMinutes, segmentsById, labels, windows: storedWindows, language, nowMs }),
    [timelineEvents, labels, language, nowMs, segmentsById, startOfDayMinutes, storedWindows],
  );
  const index = useMemo(() => buildActivityLabelIndex(blocks, segmentsById), [blocks, segmentsById]);

  const forComputer = useCallback((day: string, records: readonly ActivitySegment[]) => {
    const byId = new Map(records.map((record) => [record.id, record]));
    const ownWindows = computerCardWindows(storedWindows, byId, segmentsById);
    const legacy = new Map([[day, buildWeekDashboardDayModel({ day, segments: [...records], classificationOptions, startOfDayMinutes }).calendarEvents]]);
    const events = buildWeekTimelineEvents(legacy, records, storedActivityTimelineCards(ownWindows, language), { startOfDayMinutes, classificationOptions });
    return { events, index: buildActivityLabelIndex(buildActivityLabelBlocks(events, { startOfDayMinutes, segmentsById: byId, labels, windows: ownWindows, language, nowMs }), byId) };
  }, [classificationOptions, labels, language, nowMs, segmentsById, startOfDayMinutes, storedWindows]);

  // Window boundaries depend only on record times, so the Week view's compact
  // payload finds the same windows as the Day view. Records a stored window already
  // describes are left out first, so a day named under earlier limits is not asked about again.
  const windows = useMemo<ActivityTimelineWindow[]>(() => {
    if (!active) return [];
    const undescribed = undescribedSegments(segments, storedWindows, language);
    return buildIsoDayList(startDay, endDay).flatMap((day) => {
      const dayRange = getLogicalDayRange(day, day, startOfDayMinutes);
      return buildActivityTimelineWindows(day, undescribed, Date.parse(dayRange.start), Date.parse(dayRange.end));
    });
  }, [active, endDay, language, segments, startDay, startOfDayMinutes, storedWindows]);

  const buildInference = useCallback(async (isRequestCurrent: () => boolean): Promise<ActivityLabelInference> => {
    const setup = { ...analysisSetup };
    if (setup.provider === "openrouter") setup.openRouterApiKey = (await resolveOpenRouterKey()) ?? "";
    return createActivityLabelInference(setup, {
      isRequestCurrent,
      expectedCloudUserId: analysisOwnerId,
      cloudRecovery: analysisCloudRecovery,
      canFallbackToCloud,
      onProviderUnavailable,
    });
  }, [analysisCloudRecovery, analysisOwnerId, analysisSetup, canFallbackToCloud, onProviderUnavailable, resolveOpenRouterKey]);

  /**
   * Describes one finished window from full local records and stores its cards
   * with the window marker. "stop" means the budget, a failure or a scope
   * change ended this run; the caller tries again later.
   */
  const describeWindow = useCallback(async (
    window: ActivityTimelineWindow,
    recordsById: ReadonlyMap<string, ActivitySegment>,
    isCurrent: () => boolean,
  ): Promise<"saved" | "stop"> => {
    const records = buildActivityTimelineRecords(window, recordsById, policy);
    let input = activityTimelineWindowSaveInput(window, [], language, {});
    // Too few titles, or only runs too short to list: nothing to ask about,
    // so the window is stored without cards and keeps its app display.
    const listed = listedActivityTimelineRecords(records);
    const saveScope = saveScopeRef.current;
    const pending = pendingSaveRef.current;
    pendingSaveRef.current = null;
    const evidence = listed.length > 0 && activityTimelineTitleCoverage(records) >= ACTIVITY_TIMELINE_MIN_WINDOW_TITLE_COVERAGE
      ? JSON.stringify([input.windowKey, input.startedAt, input.endedAt, input.segmentIds, records])
      : null;
    if (pending && pending.evidence === evidence) {
      input = pending.input;
    } else if (evidence !== null) {
      if (!consumeActivityLabelRequest(analysisSetup.provider, localDay(Date.now()))) {
        backoffUntilRef.current = Date.now() + BUDGET_BACKOFF_MS;
        return "stop";
      }
      const inference = await buildInference(isCurrent);
      const promptInput = activityTimelineCardPromptInput(listed, records, language);
      const result = await inference(buildActivityTimelineCardPromptFromInput(promptInput), promptInput);
      if (!isCurrent()) return "stop";
      if (!result.output) {
        backoffUntilRef.current = Date.now() + FAILURE_BACKOFF_MS;
        return "stop";
      }
      const { cards } = decideActivityTimelineCards(window, records, listed, result.output, language);
      input = activityTimelineWindowSaveInput(window, cards, language, result.usage);
    }
    if (!isCurrent()) return "stop";
    const result = await tracker.saveActivityTimelineWindow!(input).catch((error: unknown) => {
      // A thrown storage error leaves the model answer available for the next
      // attempt. A declined save can mean a record was deleted while we waited.
      if (evidence !== null && isCurrent() && saveScopeRef.current === saveScope) {
        pendingSaveRef.current = { evidence, input };
      }
      throw error;
    });
    if (result.saved !== 1) {
      backoffUntilRef.current = Date.now() + FAILURE_BACKOFF_MS;
      return "stop";
    }
    if (isCurrent()) settledRef.current.add(window.key + "|" + language);
    return "saved";
  }, [analysisSetup.provider, buildInference, language, policy, tracker]);
  // The background run calls the latest describeWindow through a ref so its
  // effect re-runs only on its tick, connection and scope, not on every render.
  const describeWindowRef = useRef(describeWindow);
  describeWindowRef.current = describeWindow;

  useEffect(() => {
    if (!active || !supported || !analysisConnected || !titlesEnabled || labelState.key !== rangeKey) return;
    if (runningRef.current || Date.now() < backoffUntilRef.current) return;
    // Latest finished window first: closed by a later record or a long break.
    const window = windows
      .filter((candidate) => !settledRef.current.has(candidate.key + "|" + language)
        && !activityTimelineWindowAnswered(candidate, storedWindows, language)
        && (candidate.followed || nowMs - candidate.endMs >= ACTIVITY_TIMELINE_SESSION_GAP_MS + ACTIVITY_LABEL_SETTLE_MS))
      .sort((left, right) => right.endMs - left.endMs)[0];
    if (!window) return;
    runningRef.current = true;
    const requestScope = scope;
    const isCurrent = () => mountedRef.current && scopeRef.current === requestScope;
    void (async () => {
      let saved = false;
      try {
        // The Week view's compact payload has no window titles, so the
        // evidence always comes from the day's full local records.
        const dayRange = getLogicalDayRange(window.day, window.day, startOfDayMinutes);
        const fullSegments = await tracker.getTimeline({ start: dayRange.start, end: dayRange.end });
        if (!isCurrent()) return;
        const recordsById = new Map(segmentsById);
        for (const segment of fullSegments) recordsById.set(segment.id, segment);
        saved = (await describeWindow(window, recordsById, isCurrent)) === "saved";
      } catch {
        if (isCurrent()) backoffUntilRef.current = Date.now() + FAILURE_BACKOFF_MS;
      } finally {
        runningRef.current = false;
        if (mountedRef.current) {
          if (saved || !isCurrent()) setRevision((value) => value + 1);
          if (!isCurrent()) setBackgroundTick((value) => value + 1);
        }
      }
    })();
  }, [active, analysisConnected, describeWindow, labelState.key, language, nowMs, rangeKey, scope, segmentsById, startOfDayMinutes, storedWindows, supported, titlesEnabled, tracker, windows]);

  // Names for merged Your Day blocks (weekCardBlocks retitle): the lane notes the blocks still
  // called by one card's name, and they are named here one at a time, after cards and never
  // alongside them, from the cards' titles and minutes only.
  const [mergedTick, setMergedTick] = useState(0);
  const mergedBackoffUntilRef = useRef(0);
  useEffect(() => subscribeMergedBlockTitleRequests(() => setMergedTick((value) => value + 1)), []);
  useEffect(() => {
    mergedBackoffUntilRef.current = 0;
  }, [requestScopeKey]);
  useEffect(() => {
    if (!active || !supported || !analysisConnected || !titlesEnabled) return;
    if (runningRef.current || Date.now() < mergedBackoffUntilRef.current) return;
    const next = [...pendingMergedBlockTitleRequests()].find(([key]) => key.includes(":" + language + ":"));
    if (!next) return;
    const [key, request] = next;
    runningRef.current = true;
    const requestScope = scope;
    const isCurrent = () => mountedRef.current && scopeRef.current === requestScope;
    void (async () => {
      try {
        if (!consumeMergedBlockTitleRequest(localDay(Date.now()))) {
          mergedBackoffUntilRef.current = Date.now() + BUDGET_BACKOFF_MS;
          return;
        }
        const setup = { ...analysisSetup };
        if (setup.provider === "openrouter") setup.openRouterApiKey = (await resolveOpenRouterKey()) ?? "";
        const inference = createMergedBlockTitleInference(setup, {
          isRequestCurrent: isCurrent,
          expectedCloudUserId: analysisOwnerId,
          cloudRecovery: analysisCloudRecovery,
          canFallbackToCloud,
          onProviderUnavailable,
        });
        const input = mergedBlockTitlePromptInput(request.cards, language);
        const result = await inference(buildMergedBlockTitlePromptFromInput(input), input);
        if (!isCurrent()) return;
        if (result.output === null) {
          mergedBackoffUntilRef.current = Date.now() + MERGED_TITLE_FAILURE_BACKOFF_MS;
          return;
        }
        saveMergedBlockTitle(key, parseMergedBlockTitle(result.output, request.cards, request.apps) ?? "");
      } catch {
        if (isCurrent()) mergedBackoffUntilRef.current = Date.now() + MERGED_TITLE_FAILURE_BACKOFF_MS;
      } finally {
        runningRef.current = false;
        if (mountedRef.current) setMergedTick((value) => value + 1);
      }
    })();
  }, [active, analysisCloudRecovery, analysisConnected, analysisOwnerId, analysisSetup, canFallbackToCloud, language, mergedTick, nowMs, onProviderUnavailable, resolveOpenRouterKey, scope, supported, titlesEnabled]);

  // Background: like the hourly project pass, cards for today's and
  // yesterday's finished windows are made whether or not Day or Week is open,
  // at start and every few minutes, latest first, one request at a time.
  useEffect(() => {
    if (!background) return;
    const interval = window.setInterval(() => setBackgroundTick((value) => value + 1), BACKGROUND_TICK_MS);
    return () => window.clearInterval(interval);
  }, [background]);

  useEffect(() => {
    if (!background || !supported || !analysisConnected || !titlesEnabled || !tracker.getActivityTimelineCards) return;
    if (runningRef.current || Date.now() < backoffUntilRef.current) return;
    runningRef.current = true;
    const requestScope = backgroundScope;
    const isCurrent = () => mountedRef.current && backgroundScopeRef.current === requestScope;
    const readWindows = tracker.getActivityTimelineCards.bind(tracker);
    void (async () => {
      let saved = false;
      try {
        const now = (nowRef.current ?? Date.now)();
        const today = logicalDayIsoDateForDate(new Date(now), startOfDayMinutes);
        const days = [shiftIsoDate(today, -1), today];
        const span = getLogicalDayRange(days[0], today, startOfDayMinutes);
        const [stored, recent] = await Promise.all([
          readWindows({ start: span.start, end: span.end }),
          tracker.getTimeline({ start: span.start, end: span.end }),
        ]);
        if (!isCurrent()) return;
        const recordsById = new Map(recent.map((segment) => [segment.id, segment]));
        const undescribed = undescribedSegments(recent, stored, language);
        const pending = days
          .flatMap((day) => {
            const dayRange = getLogicalDayRange(day, day, startOfDayMinutes);
            return buildActivityTimelineWindows(day, undescribed, Date.parse(dayRange.start), Date.parse(dayRange.end));
          })
          .filter((candidate) => !settledRef.current.has(candidate.key + "|" + language)
            && !activityTimelineWindowAnswered(candidate, stored, language)
            && (candidate.followed || now - candidate.endMs >= ACTIVITY_TIMELINE_SESSION_GAP_MS + ACTIVITY_LABEL_SETTLE_MS))
          .sort((left, right) => right.endMs - left.endMs);
        for (const candidate of pending) {
          if (!isCurrent() || Date.now() < backoffUntilRef.current) break;
          if ((await describeWindowRef.current(candidate, recordsById, isCurrent)) !== "saved") break;
          saved = true;
        }
      } catch {
        if (isCurrent()) backoffUntilRef.current = Date.now() + FAILURE_BACKOFF_MS;
      } finally {
        runningRef.current = false;
        if (mountedRef.current) {
          if (saved || !isCurrent()) setRevision((value) => value + 1);
          if (!isCurrent()) setBackgroundTick((value) => value + 1);
        }
      }
    })();
  }, [analysisConnected, background, backgroundScope, backgroundTick, language, startOfDayMinutes, supported, titlesEnabled, tracker]);

  // A legacy hidden block can now be several cards. Materialize its current
  // slices before changing one, so showing that card cannot unhide its siblings.
  // Fresh rows and serialized writes also handle the hide/show loop of a B group.
  const choiceQueueRef = useRef(Promise.resolve());
  const queueChoice = useCallback((operation: () => Promise<void>) => {
    const next = choiceQueueRef.current.then(operation);
    choiceQueueRef.current = next.catch(() => undefined);
    return next;
  }, []);
  const materializeCarriedChoice = useCallback(async (block: ActivityLabelBlock) => {
    if (block.resolution.kind !== "user" || !block.resolution.carried) return;
    const originalKey = block.resolution.record.blockKey;
    const fresh = await tracker.getActivityBlockLabels!({ start: range.start, end: range.end });
    const current = buildActivityLabelBlocks(timelineEvents, {
      startOfDayMinutes, segmentsById, labels: fresh, windows: storedWindows, language, nowMs,
    });
    for (const sibling of current) {
      if (sibling.resolution.kind !== "user" || sibling.resolution.record.blockKey !== originalKey) continue;
      const record = sibling.resolution.record;
      await tracker.saveActivityBlockUserLabel!({
        blockKey: sibling.key, logicalDay: sibling.day, blockStartedAt: new Date(sibling.startMs).toISOString(),
        blockEndedAt: new Date(sibling.endMs).toISOString(), segmentIds: sibling.segmentIds,
        title: record.status === "hidden" ? "" : record.title, description: record.description,
      });
    }
    await tracker.deleteActivityBlockUserLabel!(originalKey);
  }, [language, nowMs, range.end, range.start, segmentsById, startOfDayMinutes, storedWindows, timelineEvents, tracker]);

  const saveUserLabel = useCallback((block: ActivityLabelBlock, title: string, description: string) => queueChoice(async () => {
    if (!tracker.saveActivityBlockUserLabel) throw new Error("Block labels are unavailable.");
    await materializeCarriedChoice(block);
    await tracker.saveActivityBlockUserLabel({
      blockKey: block.key,
      logicalDay: block.day,
      blockStartedAt: new Date(block.startMs).toISOString(),
      blockEndedAt: new Date(block.endMs).toISOString(),
      segmentIds: block.segmentIds,
      title: title.trim(),
      description: description.trim(),
    });
    if (mountedRef.current) setRevision((value) => value + 1);
  }), [materializeCarriedChoice, queueChoice, tracker]);

  const resetUserLabel = useCallback((block: ActivityLabelBlock) => queueChoice(async () => {
    if (block.resolution.kind !== "user" || !tracker.deleteActivityBlockUserLabel) return;
    await materializeCarriedChoice(block);
    await tracker.deleteActivityBlockUserLabel(block.key);
    if (mountedRef.current) setRevision((value) => value + 1);
  }), [materializeCarriedChoice, queueChoice, tracker]);

  const namesExpected = supported && analysisConnected && titlesEnabled;
  const storedMergedTitles = useMergedBlockTitles();
  const mergedTitles = useMemo(() => ({ language, get: (key: string) => storedMergedTitles.get(key) }), [language, storedMergedTitles]);
  const openWindows = useMemo(
    () => windows.filter((window) => activityTimelineWindowOpen(window, nowMs)).map((window) => ({ startMs: window.startMs, endMs: window.endMs })),
    [nowMs, windows],
  );

  return useMemo(() => {
    if (!active || !supported) return null;
    return {
      index,
      weekCalendarEvents: timelineEvents,
      detailLog,
      forComputer,
      editingEnabled: Boolean(tracker.saveActivityBlockUserLabel),
      saveUserLabel,
      resetUserLabel,
      openWindows,
      namesExpected,
      mergedTitles,
      loading,
      namesLikely,
    };
  }, [active, detailLog, forComputer, index, loading, mergedTitles, namesExpected, namesLikely, openWindows, resetUserLabel, saveUserLabel, supported, timelineEvents, tracker.saveActivityBlockUserLabel]);
}
