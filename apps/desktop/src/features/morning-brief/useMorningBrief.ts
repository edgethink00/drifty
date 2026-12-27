import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { logicalDayStartMs, shiftIsoDate } from "@drifty/domain";
import { shouldUsePreviewData } from "../../lib/api/previewData";
import { trackerClient } from "../../lib/api/trackerClient";
import { capturePostHogEvent } from "../../lib/analytics/posthog";
import { MORNING_BRIEF_POSITIONS, type COUNT_BUCKETS } from "../../lib/analytics/eventTaxonomy";
import { logicalTodayIsoDate } from "../../lib/formatting";
import { createChatClient, type ChatClient } from "../chat/chatClient";
import { MORNING_BRIEF_CLOUD_ENABLED } from "../../appFeatureSwitches";
import { readChatCloudStatus, type ChatCloudStatus } from "../chat/chatCloudClient";
import type { ChatProvider, ChatRuntimeStatus } from "../chat/chatTypes";
import { loadSshAgentSources } from "../dev-signals/sshAgentSourcesStorage";
import { readAiPrivacyRequestSettings } from "../settings/aiPrivacyRequestSettings";
import { DISPLAY_LANGUAGES, type DisplayLanguage } from "../localization/languageCatalog";
import { readRecentAgentThreads } from "./agentThreadsClient";
import { previewBriefDay, reviewBriefRecord } from "./briefFixture";
import { useBriefReviewValue } from "./briefReview";
import { BriefRunError, briefDaysMissingRecords, generateMorningBrief, readBriefRecord, type BriefErrorCode, type BriefRunDeps } from "./briefRunner";
import {
  BRIEF_KEPT_DAYS, MAX_AUTOMATIC_ATTEMPTS, attemptsOn, briefForDay, loadBriefState, saveBriefState,
  withAttempt, withBriefDay, withFeedback, withRemade, withSeen, withoutBriefDays,
} from "./briefStore";
import type { BriefDay, BriefFeedback, BriefProgress, BriefProvider, BriefRecord, BriefState } from "./briefTypes";

/** Chat's remembered connection (features/chat/ChatPage.tsx CHAT_CONNECTION_STORAGE_KEY). */
export const CHAT_CONNECTION_KEY = "drifty.chat.connection";
const STATUS_RECHECK_MS = 10 * 60_000;
const TICK_MS = 30 * 60_000;
/** A deletion refreshes the records a moment after it: check the lists once they settle. */
const RECORDS_SETTLE_MS = 1_000;

type CountBucket = (typeof COUNT_BUCKETS)[number];

export function countBucket(count: number): CountBucket {
  if (count <= 0) return "none";
  if (count === 1) return "1";
  if (count <= 5) return "2_5";
  if (count <= 20) return "6_20";
  if (count <= 50) return "21_50";
  return "50_plus";
}

/** The CLI the brief runs on: the one Chat uses when it is ready, else Codex, else Claude Code. */
export function pickBriefProvider(status: ChatRuntimeStatus | null, preferred: string | null): ChatProvider | null {
  if (!status) return null;
  const ready = (provider: ChatProvider) => status.providers.some((entry) => entry.provider === provider && entry.installed && entry.signedIn !== false);
  if ((preferred === "codex" || preferred === "claude") && ready(preferred)) return preferred;
  if (ready("codex")) return "codex";
  if (ready("claude")) return "claude";
  return null;
}

function readPreferredConnection(): string | null {
  try { return globalThis.localStorage?.getItem(CHAT_CONNECTION_KEY) ?? null; } catch { return null; }
}

/** The CLI the person already connected in Drifty itself: Chat's, else classification's. */
export function connectedBriefProvider(chatPreference: string | null, classificationProvider: string | null | undefined): ChatProvider | null {
  if (chatPreference === "codex" || chatPreference === "claude") return chatPreference;
  if (classificationProvider === "codex_cli") return "codex";
  if (classificationProvider === "claude_cli") return "claude";
  return null;
}

export type BriefPlan = {
  readonly provider: BriefProvider | null;
  /** On without a choice, because the person already sends Drifty's records to this CLI. */
  readonly defaultOn: boolean;
  readonly enabled: boolean;
};

/**
 * Someone who connected Codex or Claude Code in Drifty (Chat or classification) already
 * sends their records to that CLI, so the brief is on for them until they turn it off, and
 * reads only that CLI's own threads: a Claude Code conversation never goes to Codex, or the
 * other way round, without a choice. Anyone else turns it on in the introduction.
 *
 * Without a signed-in CLI, an account whose plan includes Drifty Cloud (cloud) can turn it on
 * to have it made with Drifty Cloud from the records alone (owner decision 2026-12-11). That
 * route is never on by default: it spends credits and sends records through Drifty.
 */
export function planMorningBrief(
  consent: BriefState["consent"],
  status: ChatRuntimeStatus | null,
  chatPreference: string | null,
  classificationProvider: string | null | undefined,
  cloud = false,
): BriefPlan {
  const connected = connectedBriefProvider(chatPreference, classificationProvider);
  if (consent === null && connected && pickBriefProvider(status, connected) === connected) {
    return { provider: connected, defaultOn: true, enabled: true };
  }
  const provider: BriefProvider | null = pickBriefProvider(status, connected) ?? (cloud ? "cloud" : null);
  return { provider, defaultOn: false, enabled: consent === "on" && provider !== null };
}

/** The plan includes Drifty Cloud's default model, so the briefing can be made there. */
export function cloudBriefAvailable(status: ChatCloudStatus | null): boolean {
  return status?.kind === "ready" && status.available && status.models.some((model) => model.key === "sonnet" && model.allowed);
}

/** Design review: which way the briefing is made (?briefRoute=codex|claude|cloud|none). */
type ReviewRoute = BriefProvider | "none";
function previewRoute(): ReviewRoute | null {
  const value = new URLSearchParams(globalThis.location?.search ?? "").get("briefRoute");
  return value === "codex" || value === "claude" || value === "cloud" || value === "none" ? value : null;
}

type PreviewMode = "intro" | "default" | "brief" | "running" | "empty" | "none" | "nocli" | "failed";

const PREVIEW_MODES: readonly PreviewMode[] = ["intro", "default", "brief", "running", "empty", "none", "nocli", "failed"];
const PREVIEW_ERRORS: readonly BriefErrorCode[] = ["not_installed", "authentication", "rate_limited", "timeout", "invalid_response", "unavailable", "credits", "plan"];

function previewMode(): PreviewMode | null {
  if (!shouldUsePreviewData()) return null;
  const value = new URLSearchParams(globalThis.location?.search ?? "").get("briefPreview");
  return (PREVIEW_MODES as readonly (string | null)[]).includes(value) ? value as PreviewMode : "brief";
}

/** Design review: "make it again" plays for a moment, then succeeds or, with ?briefRemake=fail, fails. */
const PREVIEW_REMAKE_MS = 2_500;
function previewRemakeFails(): boolean {
  return new URLSearchParams(globalThis.location?.search ?? "").get("briefRemake") === "fail";
}

/** The error a review preview shows (?briefPreview=failed&briefError=timeout). */
function previewError(): BriefErrorCode {
  const value = new URLSearchParams(globalThis.location?.search ?? "").get("briefError");
  return (PREVIEW_ERRORS as readonly (string | null)[]).includes(value) ? value as BriefErrorCode : "timeout";
}

/** A list place analytics can carry: the prompt asks for at most six items. */
type BriefPosition = (typeof MORNING_BRIEF_POSITIONS)[number];
const isPosition = (position: number) => (MORNING_BRIEF_POSITIONS as readonly string[]).includes(String(position));

export function briefDayLabel(day: string, language: DisplayLanguage): string {
  const locale = DISPLAY_LANGUAGES.find((entry) => entry.value === language)?.locale ?? "en-US";
  const [year, month, date] = day.split("-").map(Number);
  return new Intl.DateTimeFormat(locale, { month: "long", day: "numeric", weekday: "long" }).format(new Date(year, month - 1, date));
}

/** The introduction opens by itself once, before any choice, whether or not the briefing is on by default. */
export function introductionPending(state: BriefState): boolean {
  return state.consent === null && state.introShownOn === null && state.firstOpened !== true;
}

export type MorningBriefAutoOpen = "intro" | "brief" | null;

export type MorningBriefController = {
  /** The Dev mode beta is on (or a review preview runs), so the briefing may show at all. */
  readonly allowed: boolean;
  /** A signed-in Codex or Claude Code CLI is on this computer, or the plan includes Drifty Cloud. */
  readonly available: boolean;
  readonly provider: BriefProvider | null;
  /** On by default (see planMorningBrief). */
  readonly defaultOn: boolean;
  /** On by default and never opened yet: the first list opens by itself once. */
  readonly firstOpenPending: boolean;
  readonly state: BriefState;
  readonly today: string;
  /** The oldest morning the briefing steps back to: as far as lists are kept. */
  readonly earliestDay: string;
  /** Today's list. */
  readonly brief: BriefDay | null;
  /** Today's list is being made. */
  readonly running: boolean;
  /** Today's list could not be made. */
  readonly error: BriefErrorCode | null;
  /** The morning whose list is being made: today, or an earlier one the person asked for. */
  readonly runningDay: string | null;
  readonly briefFor: (day: string) => BriefDay | null;
  /**
   * What Drifty recorded on the day a morning reads, made or not, once readRecord has read it (or a
   * run has): the ribbon, its time, what took most of it and its long stretches. No model.
   */
  readonly recordFor: (day: string) => BriefRecord | null;
  /** Reads a morning's record from this computer's own records, once per morning while the app runs. */
  readonly readRecord: (day: string) => void;
  /** How far the list being made for this morning has got. */
  readonly progressFor: (day: string) => BriefProgress | null;
  readonly errorFor: (day: string) => BriefErrorCode | null;
  /** Makes the list for an earlier morning that has none, from its records as they were that morning. */
  readonly make: (day: string) => void;
  /** The person stepped back to an earlier morning. */
  readonly reportPastDay: () => void;
  /** Design review only: the morning a review asked to show (?briefData= among ?briefDays=). */
  readonly reviewDay: string | null;
  /** What should open by itself the next time nothing else is on screen. */
  readonly autoOpen: MorningBriefAutoOpen;
  readonly enable: () => void;
  readonly later: () => void;
  /** Opened on the one-time introduction of a briefing that is already on. */
  readonly introducing: boolean;
  /** The dialog is closed, however that happened: an introduction in it has been left. */
  readonly closed: () => void;
  /** From that introduction to the briefing. */
  readonly showBrief: () => void;
  /** The Settings switch: on when chosen, or on by default and not turned off. */
  readonly switchedOn: boolean;
  /** Settings › Notifications turns the list on or off; the list itself has no switch. */
  readonly setEnabled: (on: boolean) => void;
  /** Makes today's standup again, also when one is already there: the button after a failure and "make it again". */
  readonly retry: () => void;
  readonly markOpened: (source: "automatic" | "header") => void;
  readonly setFeedback: (day: string, position: number, feedback: BriefFeedback | null) => void;
  /** The standup was copied from its header. */
  readonly reportCopy: () => void;
  readonly reportWhy: (position: number) => void;
};

type Options = {
  readonly startOfDayMinutes: number;
  readonly language: DisplayLanguage;
  /** Classification's provider setting (localAiSetup.provider), e.g. "codex_cli". */
  readonly classificationProvider?: string | null;
  /**
   * The Dev mode beta is on (Settings › Dev › Daily briefing). Off, the briefing neither checks the
   * CLI nor makes or opens anything; a dev-server review preview shows regardless.
   */
  readonly allowed?: boolean;
  /** The drifty Cloud route is open (MORNING_BRIEF_CLOUD_ENABLED); closed, the briefing needs a signed-in CLI. */
  readonly cloudRoute?: boolean;
  /** Grows whenever this computer's records may have changed, a deletion included. */
  readonly historyRevision?: number;
  readonly client?: ChatClient;
};

export function useMorningBrief({ startOfDayMinutes, language, classificationProvider, allowed: betaOn = true, cloudRoute = MORNING_BRIEF_CLOUD_ENABLED, historyRevision = 0, client: injectedClient }: Options): MorningBriefController {
  const preview = useMemo(previewMode, []);
  const allowed = betaOn || preview !== null;
  const client = useMemo(() => injectedClient ?? createChatClient(), [injectedClient]);
  const [liveToday, setToday] = useState(() => logicalTodayIsoDate(startOfDayMinutes));
  // A review of real mornings takes its newest one as today.
  const [reviewToday, setReviewToday] = useState<string | null>(null);
  const today = reviewToday ?? liveToday;
  const [state, setState] = useState<BriefState>(() => {
    if (preview === "intro") return { consent: null, introShownOn: null, days: [], attempts: null };
    if (preview) {
      const day = logicalTodayIsoDate(startOfDayMinutes);
      const sample = previewBriefDay(day, shiftIsoDate(day, -1), language);
      const days = preview === "brief" || preview === "default" ? [sample]
        : preview === "empty" ? [{ ...sample, items: [] }]
          : preview === "none" ? [{ ...sample, status: "no_threads" as const, items: [], threadCount: 0 }]
            : [];
      return { consent: preview === "default" ? null : "on", introShownOn: preview === "default" ? null : day, days, attempts: null };
    }
    return loadBriefState();
  });
  const [status, setStatus] = useState<ChatRuntimeStatus | null>(null);
  // Read only when no CLI can make the briefing: whether the plan includes Drifty Cloud.
  const [cloudStatus, setCloudStatus] = useState<ChatCloudStatus | null>(null);
  // The Drifty Cloud route makes a morning only once the briefing is open on it (or turned on there).
  const [introducing, setIntroducing] = useState(false);
  const [openedOn, setOpenedOn] = useState<string | null>(null);
  const [runningDay, setRunningDay] = useState<string | null>(() => preview === "running" ? logicalTodayIsoDate(startOfDayMinutes) : null);
  const [errors, setErrors] = useState<Readonly<Record<string, BriefErrorCode>>>(() => preview === "failed" ? { [logicalTodayIsoDate(startOfDayMinutes)]: previewError() } : {});
  const [records, setRecords] = useState<Readonly<Record<string, BriefRecord>>>({});
  const [progress, setProgress] = useState<{ readonly day: string; readonly progress: BriefProgress } | null>(null);
  const recordReads = useRef(new Set<string>());
  const checkedAt = useRef(0);
  const runningRef = useRef(false);
  // Design review: the morning an introduction leads to, held back until it is turned on.
  const [introDay, setIntroDay] = useState<BriefDay | null>(() => {
    if (preview !== "intro") return null;
    const day = logicalTodayIsoDate(startOfDayMinutes);
    return previewBriefDay(day, shiftIsoDate(day, -1), language);
  });
  const setError = useCallback((day: string, code: BriefErrorCode | null) => {
    setErrors((current) => {
      if (code) return { ...current, [day]: code };
      if (!(day in current)) return current;
      const next = { ...current };
      delete next[day];
      return next;
    });
  }, []);

  // Design review (dev server only): real standups made from the person's own records, so they
  // stay out of Git. ?briefDays= lists mornings ({ day, url, made? }), the newest taken as today;
  // one with made: false is left to "Make it", which brings it in after a moment. ?briefData= is
  // the morning to show, or alone a single standup shown as today.
  const briefDataUrl = useBriefReviewValue("briefData");
  const briefDaysUrl = useBriefReviewValue("briefDays");
  const [reviewDays, setReviewDays] = useState<readonly { readonly day: string; readonly url: string; readonly made: boolean }[]>([]);
  const [reviewRecords, setReviewRecords] = useState<Readonly<Record<string, BriefDay>>>({});
  useEffect(() => {
    if (!preview || preview === "intro" || !briefDaysUrl) return;
    let live = true;
    void fetch(briefDaysUrl).then((response) => response.json() as Promise<{ day: string; url: string; made?: boolean }[]>).then(async (listed) => {
      const entries = listed.map((entry) => ({ day: entry.day, url: new URL(entry.url, briefDaysUrl).href, made: entry.made !== false }));
      const loaded = await Promise.all(entries.filter((entry) => entry.made).map((entry) => fetch(entry.url).then((response) => response.json() as Promise<BriefDay>)));
      const unmade = await Promise.all(entries.filter((entry) => !entry.made).map((entry) => fetch(entry.url).then((response) => response.json() as Promise<BriefDay>)));
      if (!live || entries.length === 0) return;
      setReviewRecords(Object.fromEntries(unmade.map((entry) => [entry.day, { ...entry, items: [], done: [], feedback: {}, seenAt: null }])));
      setReviewDays(entries);
      setReviewToday(entries.map((entry) => entry.day).sort().pop() ?? null);
      setState((current) => ({ ...current, days: loaded.map((entry) => ({ ...entry, feedback: {}, seenAt: null })) }));
    }).catch(() => undefined);
    return () => { live = false; };
  }, [briefDaysUrl, preview]);
  useEffect(() => {
    const url = preview && !briefDaysUrl ? briefDataUrl : null;
    if (!url) return;
    let live = true;
    void fetch(url).then((response) => response.json() as Promise<BriefDay>).then((loaded) => {
      if (!live) return;
      // A real morning is introduced on its own date, so its day reads as yesterday.
      if (preview === "intro") { setReviewToday(loaded.day); setIntroDay({ ...loaded, feedback: {}, seenAt: null }); return; }
      setState((current) => ({ ...current, days: [{ ...loaded, day: logicalTodayIsoDate(startOfDayMinutes), feedback: {}, seenAt: null }] }));
    }).catch(() => undefined);
    return () => { live = false; };
  }, [briefDataUrl, briefDaysUrl, preview, startOfDayMinutes]);
  const reviewDay = reviewDays.find((entry) => entry.url === briefDataUrl)?.day ?? null;
  // A review's records come with its mornings' files, in the app's own shape.
  const reviewRecordsByDay = useMemo(() => {
    if (!preview) return {};
    const entries = [...state.days, ...(introDay && !briefForDay(state, introDay.day) ? [introDay] : []), ...Object.values(reviewRecords).filter((entry) => !briefForDay(state, entry.day))];
    return Object.fromEntries(entries.map((entry) => [entry.day, { record: reviewBriefRecord(entry), threads: entry.threadCount }]));
  }, [introDay, preview, reviewRecords, state]);

  const readRecord = useCallback((day: string) => {
    if (preview || !allowed || recordReads.current.has(day)) return;
    recordReads.current.add(day);
    void readBriefRecord(day, startOfDayMinutes, (range) => trackerClient.getTimeline(range))
      .then((record) => setRecords((current) => ({ ...current, [day]: record })))
      .catch(() => { recordReads.current.delete(day); });
  }, [allowed, preview, startOfDayMinutes]);

  const update = useCallback((change: (current: BriefState) => BriefState) => {
    setState((current) => {
      const next = change(current);
      if (!preview) saveBriefState(next);
      return next;
    });
  }, [preview]);

  // Deleting records takes the lists made from them too. A run in progress is checked once it ends.
  const keptDays = useRef(state.days);
  keptDays.current = state.days;
  useEffect(() => {
    if (preview || runningDay !== null) return;
    let live = true;
    const timer = window.setTimeout(() => {
      if (keptDays.current.length === 0) return;
      const getTimeline: BriefRunDeps["getTimeline"] = (range) => trackerClient.getTimeline(range);
      void briefDaysMissingRecords(keptDays.current, getTimeline).then((gone) => {
        if (!live || gone.length === 0) return;
        update((current) => withoutBriefDays(current, gone));
        for (const day of gone) recordReads.current.delete(day);
        setRecords((current) => Object.fromEntries(Object.entries(current).filter(([day]) => !gone.includes(day))));
      });
    }, RECORDS_SETTLE_MS);
    return () => { live = false; window.clearTimeout(timer); };
  }, [historyRevision, preview, runningDay, update]);

  const refresh = useCallback(() => {
    setToday(logicalTodayIsoDate(startOfDayMinutes));
    if (preview || !allowed || client.kind === "unavailable") return;
    if (Date.now() - checkedAt.current < STATUS_RECHECK_MS) return;
    checkedAt.current = Date.now();
    void client.getStatus().then((next) => {
      setStatus(next);
      if (!cloudRoute || pickBriefProvider(next, null)) return;
      void readChatCloudStatus().then(setCloudStatus).catch(() => setCloudStatus(null));
    }).catch(() => setStatus(null));
  }, [allowed, client, cloudRoute, preview, startOfDayMinutes]);

  useEffect(() => {
    refresh();
    const onFocus = () => refresh();
    window.addEventListener("focus", onFocus);
    const timer = window.setInterval(() => { checkedAt.current = 0; refresh(); }, TICK_MS);
    return () => { window.removeEventListener("focus", onFocus); window.clearInterval(timer); };
  }, [refresh]);

  const route = preview ? previewRoute() : null;
  const reviewProvider: BriefProvider | null = route === "none" || preview === "nocli" ? null : route ?? "codex";
  const plan: BriefPlan = !allowed
    ? { provider: null, defaultOn: false, enabled: false }
    : preview
    ? { provider: reviewProvider, defaultOn: preview === "default" && reviewProvider !== "cloud", enabled: preview !== "intro" && reviewProvider !== null }
    : planMorningBrief(state.consent, status, readPreferredConnection(), classificationProvider, cloudBriefAvailable(cloudStatus));
  const provider = plan.provider;
  const defaultOn = plan.defaultOn;
  const brief = briefForDay(state, today);
  const error = errors[today] ?? null;

  /** Today's list by itself (automatic) or on request; an earlier morning's only on request, read as that morning was. */
  const make = useCallback((day: string, automatic: boolean) => {
    if (preview) {
      // Review only: a morning left to make comes in after a moment, as if made.
      const entry = reviewDays.find((candidate) => candidate.day === day);
      if (automatic || runningRef.current || !entry || day === today) return;
      runningRef.current = true;
      setRunningDay(day);
      setError(day, null);
      window.setTimeout(() => {
        void fetch(entry.url).then((response) => response.json() as Promise<BriefDay>).then((loaded) => {
          setState((current) => withBriefDay(current, { ...loaded, feedback: {}, seenAt: null }));
        }).catch(() => setError(day, "unavailable")).finally(() => {
          runningRef.current = false;
          setRunningDay(null);
        });
      }, PREVIEW_REMAKE_MS);
      return;
    }
    if (!provider || runningRef.current) return;
    const past = day !== today;
    if (automatic && attemptsOn(state, day) >= MAX_AUTOMATIC_ATTEMPTS) return;
    runningRef.current = true;
    setRunningDay(day);
    setError(day, null);
    if (!past) update((current) => withAttempt(current, day));
    const sshHosts = loadSshAgentSources().map((source) => source.host);
    void generateMorningBrief(
      {
        today: day, startOfDayMinutes, provider, language, dayLabel: (entry) => briefDayLabel(entry, language), sshHosts,
        ...(past ? { untilMs: logicalDayStartMs(day, startOfDayMinutes) } : {}),
        ...(defaultOn && provider !== "cloud" ? { apps: [provider] } : {}),
        windowTitles: readAiPrivacyRequestSettings().optional.windowTitle,
      },
      {
        client, getTimeline: (range) => trackerClient.getTimeline(range), readThreads: readRecentAgentThreads,
        onProgress: (next) => {
          setProgress({ day, progress: next });
          if (next.stage !== "record") setRecords((current) => ({ ...current, [day]: next.record }));
        },
      },
    ).then((made) => {
      update((current) => withBriefDay(current, withRemade(briefForDay(current, day), made)));
      capturePostHogEvent("morning_brief", past
        ? { action: "past_day_made", provider, item_count_bucket: countBucket(made.items.length) }
        : made.status === "no_threads"
          ? { action: "failed", provider, error_code: "no_threads", remote_sources: sshHosts.length > 0 }
          : {
            action: "generated", provider, item_count_bucket: countBucket(made.items.length), thread_count_bucket: countBucket(made.threadCount),
            has_activity: made.hasActivity, remote_sources: sshHosts.length > 0,
          });
    }).catch((reason: unknown) => {
      const code: BriefErrorCode = reason instanceof BriefRunError ? reason.code : "unavailable";
      setError(day, code);
      capturePostHogEvent("morning_brief", { action: "failed", provider, error_code: code, remote_sources: sshHosts.length > 0 });
    }).finally(() => {
      runningRef.current = false;
      setRunningDay(null);
      setProgress((current) => (current?.day === day ? null : current));
    });
  }, [client, defaultOn, language, preview, provider, reviewDays, setError, startOfDayMinutes, state, today, update]);

  // Also once for someone it is on for by default (owner decision 2026-12-10).
  const introPending = introductionPending(state);
  // A CLI makes today's list by itself; Drifty Cloud only once the briefing is open on today.
  const waitsForOpen = provider === "cloud" && openedOn !== today;
  // On by default, nothing is read or sent until the introduction has said what goes where and been left.
  const waitsForIntroduction = defaultOn && (introPending || introducing);
  useEffect(() => {
    if (plan.enabled && !brief && !error && !waitsForOpen && !waitsForIntroduction) make(today, true);
  }, [brief, error, plan.enabled, make, today, waitsForIntroduction, waitsForOpen]);

  const autoOpen: MorningBriefAutoOpen = !provider
    ? null
    : introPending
      ? "intro"
      : plan.enabled && brief?.status === "ready" && brief.items.length > 0 && !brief.seenAt
        ? "brief"
        : null;

  return {
    allowed,
    available: provider !== null,
    provider,
    defaultOn,
    firstOpenPending: defaultOn && state.firstOpened !== true,
    state,
    today,
    earliestDay: shiftIsoDate(today, 1 - BRIEF_KEPT_DAYS),
    brief,
    running: runningDay === today,
    error,
    runningDay,
    briefFor: (day) => briefForDay(state, day),
    recordFor: (day) => (preview ? reviewRecordsByDay[day]?.record ?? null : records[day] ?? null),
    readRecord,
    progressFor: (day) => {
      if (progress?.day === day) return progress.progress;
      // A review forces the making state without a run: show it with everything read but the writing.
      const review = preview ? reviewRecordsByDay[day] : undefined;
      return review?.record ? { stage: "writing", record: review.record, threads: review.threads } : null;
    },
    errorFor: (day) => errors[day] ?? null,
    make: (day) => make(day, false),
    reportPastDay: () => capturePostHogEvent("morning_brief", { action: "past_day_viewed" }),
    reviewDay,
    autoOpen,
    enable: () => {
      update((current) => ({ ...current, consent: "on", introShownOn: current.introShownOn ?? today }));
      // Turned on inside the open briefing: Drifty Cloud makes this morning now.
      setOpenedOn(today);
      setError(today, null);
      if (introDay) {
        // Review only: the three steps play, then the morning is there.
        const record = reviewBriefRecord(introDay);
        setRunningDay(introDay.day);
        setProgress({ day: introDay.day, progress: { stage: "record" } });
        if (record) {
          window.setTimeout(() => setProgress({ day: introDay.day, progress: { stage: "threads", record } }), 900);
          window.setTimeout(() => setProgress({ day: introDay.day, progress: { stage: "writing", record, threads: introDay.threadCount } }), 2_000);
        }
        window.setTimeout(() => { setRunningDay(null); setProgress(null); update((current) => withBriefDay(current, { ...introDay, generatedAt: new Date().toISOString() })); }, 4_200);
      }
      capturePostHogEvent("morning_brief", { action: "intro_enabled", ...(provider ? { provider } : {}) });
    },
    introducing,
    closed: () => setIntroducing(false),
    showBrief: () => {
      setIntroducing(false);
      if (brief) update((current) => ({ ...withSeen(current, today, new Date().toISOString()), firstOpened: true }));
    },
    later: () => {
      setIntroducing(false);
      update((current) => ({ ...current, consent: current.consent === "on" ? "on" : null, introShownOn: current.introShownOn ?? today }));
      capturePostHogEvent("morning_brief", { action: "intro_later" });
    },
    switchedOn: state.consent === "on" || (state.consent === null && defaultOn),
    setEnabled: (on) => {
      update((current) => ({ ...current, consent: on ? "on" : "off", introShownOn: current.introShownOn ?? today }));
      if (on) setError(today, null);
      else capturePostHogEvent("morning_brief", { action: "turned_off" });
    },
    retry: () => {
      if (brief?.status === "ready") capturePostHogEvent("morning_brief", { action: "remade" });
      if (!preview) { make(today, false); return; }
      if (runningRef.current) return;
      runningRef.current = true;
      setRunningDay(today);
      setError(today, null);
      window.setTimeout(() => {
        runningRef.current = false;
        setRunningDay(null);
        if (previewRemakeFails()) setError(today, previewError());
        else update((current) => { const shown = briefForDay(current, today); return shown ? withBriefDay(current, { ...shown, generatedAt: new Date().toISOString() }) : current; });
      }, PREVIEW_REMAKE_MS);
    },
    markOpened: (source) => {
      setOpenedOn(today);
      if (state.consent === null) update((current) => ({ ...current, introShownOn: current.introShownOn ?? today }));
      const introduces = defaultOn && introPending;
      setIntroducing(introduces);
      if (brief && !introduces) update((current) => ({ ...withSeen(current, today, new Date().toISOString()), firstOpened: true }));
      capturePostHogEvent("morning_brief", { action: "opened", source, ...(brief ? { item_count_bucket: countBucket(brief.items.length) } : {}) });
    },
    setFeedback: (day, position, feedback) => {
      update((current) => withFeedback(current, day, position, feedback));
      if (feedback && isPosition(position)) {
        capturePostHogEvent("morning_brief", {
          action: feedback === "useful" ? "marked_useful" : feedback === "not_useful" ? "marked_not_useful" : "marked_done",
          position: String(position) as BriefPosition,
        });
      }
    },
    reportCopy: () => {
      capturePostHogEvent("morning_brief", { action: "standup_copied" });
    },
    reportWhy: (position) => {
      if (isPosition(position)) capturePostHogEvent("morning_brief", { action: "why_opened", position: String(position) as BriefPosition });
    },
  };
}
