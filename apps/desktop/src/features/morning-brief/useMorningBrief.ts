import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { logicalDayStartMs, shiftIsoDate } from "@drifty/domain";
import { shouldUsePreviewData } from "../../lib/api/previewData";
import { trackerClient } from "../../lib/api/trackerClient";
import { capturePostHogEvent } from "../../lib/analytics/posthog";
import { MORNING_BRIEF_POSITIONS, type COUNT_BUCKETS } from "../../lib/analytics/eventTaxonomy";
import { logicalTodayIsoDate } from "../../lib/formatting";
import { createChatClient, type ChatClient } from "../chat/chatClient";
import type { ChatProvider, ChatRuntimeStatus } from "../chat/chatTypes";
import { loadSshAgentSources } from "../dev-signals/sshAgentSourcesStorage";
import { DISPLAY_LANGUAGES, type DisplayLanguage } from "../localization/languageCatalog";
import { readRecentAgentThreads } from "./agentThreadsClient";
import { previewBriefDataUrls, previewBriefDay, previewBriefMakeUrls, previewBriefToday } from "./briefFixture";
import { BriefRunError, generateMorningBrief, type BriefErrorCode } from "./briefRunner";
import {
  BRIEF_KEPT_DAYS, MAX_AUTOMATIC_ATTEMPTS, attemptsOn, briefForDay, loadBriefState, saveBriefState,
  withAttempt, withBriefDay, withFeedback, withSeen,
} from "./briefStore";
import type { BriefDay, BriefFeedback, BriefState } from "./briefTypes";

/** Chat's remembered connection (features/chat/ChatPage.tsx CHAT_CONNECTION_STORAGE_KEY). */
export const CHAT_CONNECTION_KEY = "drifty.chat.connection";
const STATUS_RECHECK_MS = 10 * 60_000;
/** How long the review's "Make it" shows the list being made. */
const PREVIEW_MAKE_MS = 2_500;
const TICK_MS = 30 * 60_000;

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
  readonly provider: ChatProvider | null;
  /** On without a choice, because the person already sends Drifty's records to this CLI. */
  readonly defaultOn: boolean;
  readonly enabled: boolean;
};

/**
 * Someone who connected Codex or Claude Code in Drifty (Chat or classification) already
 * sends their records to that CLI, so the brief is on for them until they turn it off, and
 * reads only that CLI's own threads: a Claude Code conversation never goes to Codex, or the
 * other way round, without a choice. Anyone else turns it on in the introduction.
 */
export function planMorningBrief(
  consent: BriefState["consent"],
  status: ChatRuntimeStatus | null,
  chatPreference: string | null,
  classificationProvider: string | null | undefined,
): BriefPlan {
  const connected = connectedBriefProvider(chatPreference, classificationProvider);
  if (consent === null && connected && pickBriefProvider(status, connected) === connected) {
    return { provider: connected, defaultOn: true, enabled: true };
  }
  const provider = pickBriefProvider(status, connected);
  return { provider, defaultOn: false, enabled: consent === "on" && provider !== null };
}

type PreviewMode = "intro" | "default" | "brief" | "running" | "empty" | "none" | "nocli" | "failed";

const PREVIEW_MODES: readonly PreviewMode[] = ["intro", "default", "brief", "running", "empty", "none", "nocli", "failed"];
const PREVIEW_ERRORS: readonly BriefErrorCode[] = ["not_installed", "authentication", "rate_limited", "timeout", "invalid_response", "unavailable"];

function previewMode(): PreviewMode | null {
  if (!shouldUsePreviewData()) return null;
  const value = new URLSearchParams(globalThis.location?.search ?? "").get("briefPreview");
  return (PREVIEW_MODES as readonly (string | null)[]).includes(value) ? value as PreviewMode : "brief";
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

export type MorningBriefAutoOpen = "intro" | "brief" | null;

export type MorningBriefController = {
  /** A signed-in Codex or Claude Code CLI is on this computer. */
  readonly available: boolean;
  readonly provider: ChatProvider | null;
  /** On by default (see planMorningBrief). */
  readonly defaultOn: boolean;
  /** On by default and never opened yet: the first list opens by itself once. */
  readonly firstOpenPending: boolean;
  readonly state: BriefState;
  readonly today: string;
  /** The oldest day the brief steps back to: as far as lists are kept. */
  readonly earliestDay: string;
  /** Today's list. */
  readonly brief: BriefDay | null;
  /** Today's list is being made. */
  readonly running: boolean;
  /** Today's list could not be made. */
  readonly error: BriefErrorCode | null;
  /** The day whose list is being made, today or a past day the person asked for. */
  readonly runningDay: string | null;
  readonly briefFor: (day: string) => BriefDay | null;
  readonly errorFor: (day: string) => BriefErrorCode | null;
  /** Makes the list for a day that has none, from its records as they were that morning. */
  readonly make: (day: string) => void;
  /** The person stepped back to an earlier day. */
  readonly reportPastDay: () => void;
  /** What should open by itself the next time nothing else is on screen. */
  readonly autoOpen: MorningBriefAutoOpen;
  readonly enable: () => void;
  readonly later: () => void;
  /** The Settings switch: on when chosen, or on by default and not turned off. */
  readonly switchedOn: boolean;
  /** Settings › Notifications turns the list on or off; the list itself has no switch. */
  readonly setEnabled: (on: boolean) => void;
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
  readonly client?: ChatClient;
};

export function useMorningBrief({ startOfDayMinutes, language, classificationProvider, client: injectedClient }: Options): MorningBriefController {
  const preview = useMemo(previewMode, []);
  const client = useMemo(() => injectedClient ?? createChatClient(), [injectedClient]);
  const [liveToday, setToday] = useState(() => logicalTodayIsoDate(startOfDayMinutes));
  const [previewToday, setPreviewToday] = useState<string | null>(null);
  const today = previewToday ?? liveToday;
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
  const [runningDay, setRunningDay] = useState<string | null>(() => preview === "running" ? today : null);
  const [errors, setErrors] = useState<Readonly<Record<string, BriefErrorCode>>>(() => preview === "failed" ? { [today]: previewError() } : {});
  const checkedAt = useRef(0);
  const runningRef = useRef(false);
  const previewMade = useRef<readonly BriefDay[]>([]);

  // Design review: past days' standups that "Make it" brings in (?briefMakeData=url|url).
  useEffect(() => {
    const urls = preview && preview !== "intro" ? previewBriefMakeUrls() : [];
    if (urls.length === 0) return;
    void Promise.all(urls.map((url) => fetch(url).then((response) => response.json() as Promise<BriefDay>)))
      .then((loaded) => { previewMade.current = loaded.map((entry) => ({ ...entry, feedback: {}, seenAt: null })); })
      .catch(() => undefined);
  }, [preview]);

  // Design review: real standups replace the preview list (?briefData=url|url, dev server only),
  // each on its own day; the newest is today unless ?briefToday= names another.
  useEffect(() => {
    const urls = preview && preview !== "intro" ? previewBriefDataUrls() : [];
    if (urls.length === 0) return;
    let live = true;
    void Promise.all(urls.map((url) => fetch(url).then((response) => response.json() as Promise<BriefDay>))).then((loaded) => {
      if (!live || loaded.length === 0) return;
      const days = loaded.map((entry) => ({ ...entry, feedback: {}, seenAt: null })).sort((a, b) => b.day.localeCompare(a.day));
      setPreviewToday(previewBriefToday() ?? days[0].day);
      setState((current) => ({ ...current, days }));
    }).catch(() => undefined);
    return () => { live = false; };
  }, [preview]);

  const clearError = useCallback((day: string) => {
    setErrors((current) => {
      if (!(day in current)) return current;
      const next = { ...current };
      delete next[day];
      return next;
    });
  }, []);

  const update = useCallback((change: (current: BriefState) => BriefState) => {
    setState((current) => {
      const next = change(current);
      if (!preview) saveBriefState(next);
      return next;
    });
  }, [preview]);

  const refresh = useCallback(() => {
    setToday(logicalTodayIsoDate(startOfDayMinutes));
    if (preview || client.kind === "unavailable") return;
    if (Date.now() - checkedAt.current < STATUS_RECHECK_MS) return;
    checkedAt.current = Date.now();
    void client.getStatus().then(setStatus).catch(() => setStatus(null));
  }, [client, preview, startOfDayMinutes]);

  useEffect(() => {
    refresh();
    const onFocus = () => refresh();
    window.addEventListener("focus", onFocus);
    const timer = window.setInterval(() => { checkedAt.current = 0; refresh(); }, TICK_MS);
    return () => { window.removeEventListener("focus", onFocus); window.clearInterval(timer); };
  }, [refresh]);

  const plan: BriefPlan = preview
    ? { provider: preview === "nocli" ? null : "codex", defaultOn: preview === "default", enabled: preview !== "intro" && preview !== "nocli" }
    : planMorningBrief(state.consent, status, readPreferredConnection(), classificationProvider);
  const provider = plan.provider;
  const defaultOn = plan.defaultOn;
  const brief = briefForDay(state, today);
  const error = errors[today] ?? null;

  /** Today's list by itself (automatic) or on request; a past day's only on request, read as that morning was. */
  const make = useCallback((day: string, automatic: boolean) => {
    if (preview && !automatic && !runningRef.current) {
      // Review only: show the list being made, then the standup prepared for that day, if any.
      const ready = previewMade.current.find((entry) => entry.day === day);
      runningRef.current = true;
      setRunningDay(day);
      clearError(day);
      window.setTimeout(() => {
        runningRef.current = false;
        setRunningDay(null);
        if (ready) setState((current) => withBriefDay(current, ready));
        else setErrors((current) => ({ ...current, [day]: "unavailable" }));
      }, PREVIEW_MAKE_MS);
      return;
    }
    if (preview || !provider || runningRef.current) return;
    const past = day !== today;
    if (automatic && attemptsOn(state, day) >= MAX_AUTOMATIC_ATTEMPTS) return;
    runningRef.current = true;
    setRunningDay(day);
    clearError(day);
    if (!past) update((current) => withAttempt(current, day));
    const sshHosts = loadSshAgentSources().map((source) => source.host);
    void generateMorningBrief(
      {
        today: day, startOfDayMinutes, provider, language, dayLabel: (entry) => briefDayLabel(entry, language), sshHosts,
        ...(past ? { untilMs: logicalDayStartMs(day, startOfDayMinutes) } : {}),
        ...(defaultOn ? { apps: [provider] } : {}),
      },
      { client, getTimeline: (range) => trackerClient.getTimeline(range), readThreads: readRecentAgentThreads },
    ).then((made) => {
      update((current) => withBriefDay(current, made));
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
      setErrors((current) => ({ ...current, [day]: code }));
      capturePostHogEvent("morning_brief", { action: "failed", provider, error_code: code, remote_sources: sshHosts.length > 0 });
    }).finally(() => {
      runningRef.current = false;
      setRunningDay(null);
    });
  }, [clearError, client, defaultOn, language, preview, provider, startOfDayMinutes, state, today, update]);

  useEffect(() => {
    if (plan.enabled && !brief && !error) make(today, true);
  }, [brief, error, plan.enabled, make, today]);

  const autoOpen: MorningBriefAutoOpen = !provider
    ? null
    : !defaultOn && state.consent === null && state.introShownOn === null
      ? "intro"
      : plan.enabled && brief?.status === "ready" && brief.items.length > 0 && !brief.seenAt
        ? "brief"
        : null;

  return {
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
    errorFor: (day) => errors[day] ?? null,
    make: (day) => make(day, false),
    reportPastDay: () => capturePostHogEvent("morning_brief", { action: "past_day_viewed" }),
    autoOpen,
    enable: () => {
      update((current) => ({ ...current, consent: "on", introShownOn: current.introShownOn ?? today }));
      clearError(today);
      capturePostHogEvent("morning_brief", { action: "intro_enabled", ...(provider ? { provider } : {}) });
    },
    later: () => {
      update((current) => ({ ...current, consent: current.consent === "on" ? "on" : null, introShownOn: current.introShownOn ?? today }));
      capturePostHogEvent("morning_brief", { action: "intro_later" });
    },
    switchedOn: state.consent === "on" || (state.consent === null && defaultOn),
    setEnabled: (on) => {
      update((current) => ({ ...current, consent: on ? "on" : "off", introShownOn: current.introShownOn ?? today }));
      if (on) clearError(today);
      else capturePostHogEvent("morning_brief", { action: "turned_off" });
    },
    retry: () => make(today, false),
    markOpened: (source) => {
      if (state.consent === null) update((current) => ({ ...current, introShownOn: current.introShownOn ?? today }));
      if (brief) update((current) => ({ ...withSeen(current, today, new Date().toISOString()), firstOpened: true }));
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
