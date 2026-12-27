import type { ActivitySegment } from "@drifty/domain";
import { logicalDayEndExclusiveMs, logicalDayStartMs, shiftIsoDate } from "@drifty/domain";
import { getLogicalDayRange } from "../../lib/formatting";
import { isCliNotInstalledMessage } from "../../lib/cliFailure";
import type { ChatClient } from "../chat/chatClient";
import { CHAT_CLI_DEFAULTS, CODEX_AUTOMATIC_MODEL } from "../chat/chatCliModels";
import { EMPTY_CHAT_STREAM, chatStreamAnswer, reduceChatStreamLine } from "../chat/chatStream";
import type { DisplayLanguage } from "../localization/languageCatalog";
import { recordedDaySeconds, summarizeBriefActivity, summarizeDayRuns, summarizeDayStretches, summarizeDayUses } from "./briefActivity";
import { BRIEF_INSTRUCTIONS, buildBriefPrompt, buildThreadBlock, parseBriefAnswer } from "./briefPrompt";
import { BriefCloudError, makeBriefWithCloud, type BriefCloudAnswer, type BriefCloudRequest } from "./briefCloudClient";
import type { AgentThreadsResult, BriefDay, BriefProgress, BriefProvider, BriefRecord } from "./briefTypes";

/** Threads from the three logical days ending with the day read, and the brief's own day so far. */
export const BRIEF_LOOKBACK_DAYS = 3;
/** A day with less recorded than this counts as a day off: the brief reads the last day before it with more. */
export const BRIEF_SOURCE_MINUTES = 60;
/** How far back the brief looks for that day. */
export const BRIEF_SOURCE_DAYS_BACK = 7;
const RUN_TIMEOUT_MS = 5 * 60_000;

/** credits and plan come from the Drifty Cloud route only: no credits left, or no trial or Pro (or not signed in). */
export type BriefErrorCode = "not_installed" | "authentication" | "rate_limited" | "timeout" | "invalid_response" | "unavailable" | "credits" | "plan";

export class BriefRunError extends Error {
  constructor(readonly code: BriefErrorCode) {
    super(code);
    this.name = "BriefRunError";
  }
}

export type BriefRunDeps = {
  readonly client: ChatClient;
  readonly getTimeline: (range: { start: string; end: string }) => Promise<readonly ActivitySegment[]>;
  readonly readThreads: (sinceMs: number, sshHosts: readonly string[], untilMs?: number) => Promise<AgentThreadsResult>;
  readonly now?: () => Date;
  readonly requestId?: () => string;
  /** Each step as it starts, so the briefing can mark what it has read while it is made. */
  readonly onProgress?: (progress: BriefProgress) => void;
  /** The Drifty Cloud route's call (briefCloudClient.ts); tests pass their own. */
  readonly makeWithCloud?: (request: BriefCloudRequest) => Promise<BriefCloudAnswer>;
};

export type BriefRunInput = {
  /** The logical day the brief is for: today, or a past morning the person opened. */
  readonly today: string;
  readonly startOfDayMinutes: number;
  readonly provider: BriefProvider;
  readonly language: DisplayLanguage;
  /** A logical day's name for the prompt, such as "Monday, December 1". */
  readonly dayLabel: (day: string) => string;
  /** A past morning's brief reads the threads only up to this time, the start of that day. */
  readonly untilMs?: number;
  readonly sshHosts: readonly string[];
  /** Only threads from these apps; absent reads both Codex and Claude Code. */
  readonly apps?: readonly ("codex" | "claude")[];
  /** Window and page titles may go to the CLI (Settings › Privacy › AI requests); absent, they may. */
  readonly windowTitles?: boolean;
};

function failureCode(text: string): BriefErrorCode {
  if (isCliNotInstalledMessage(text)) return "not_installed";
  if (/not logged|not signed|log.?in|sign.?in|authenticat|oauth|invalid.*token|expired.*token/i.test(text)) return "authentication";
  if (/rate.?limit|usage.?limit|quota|too many|limit.*reached|out of.*credits/i.test(text)) return "rate_limited";
  return "unavailable";
}

function randomId(): string {
  return "brief-" + (typeof crypto.randomUUID === "function" ? crypto.randomUUID() : String(Date.now()));
}

/** A Drifty Cloud run's id: the server charges a run once however often it is sent. */
function cloudRunId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const hex = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
  return hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-4" + hex.slice(13, 16) + "-8" + hex.slice(17, 20) + "-" + hex.slice(20, 32);
}

function recordedMinutes(segments: readonly ActivitySegment[]): number {
  return segments.reduce((sum, segment) => sum + Math.max(0, segment.durationSeconds), 0) / 60;
}

/**
 * The day a brief reads: the day before it when that day has enough recorded, otherwise the latest
 * day before that which does, within a week (a weekend or a day away). With none, the day before.
 */
export async function pickSourceDay(
  day: string,
  startOfDayMinutes: number,
  getTimeline: BriefRunDeps["getTimeline"],
): Promise<{ readonly sourceDay: string; readonly segments: readonly ActivitySegment[] }> {
  let dayBefore: { sourceDay: string; segments: readonly ActivitySegment[] } | null = null;
  for (let back = 1; back <= BRIEF_SOURCE_DAYS_BACK; back += 1) {
    const candidate = shiftIsoDate(day, -back);
    const segments = await getTimeline(getLogicalDayRange(candidate, candidate, startOfDayMinutes)).catch(() => [] as readonly ActivitySegment[]);
    dayBefore ??= { sourceDay: candidate, segments };
    if (recordedMinutes(segments) >= BRIEF_SOURCE_MINUTES) return { sourceDay: candidate, segments };
  }
  return dayBefore ?? { sourceDay: shiftIsoDate(day, -1), segments: [] };
}

const recordedSeconds = (segments: readonly ActivitySegment[]): number => Math.round(recordedMinutes(segments) * 60);

/** Records shift by a few seconds as they settle; less than this gone is not a deletion. */
const SETTLING_SECONDS = 30;

/**
 * The mornings whose list still describes records that are no longer there: deleted in Settings,
 * History, the Calendar or the menu bar, or from another synced computer. A day that cannot be
 * read says nothing, so its lists stay until it can.
 */
export async function briefDaysMissingRecords(days: readonly BriefDay[], getTimeline: BriefRunDeps["getTimeline"]): Promise<readonly string[]> {
  const reads = new Map<string, Promise<number | null>>();
  const secondsOn = (day: string, startOfDayMinutes: number) => {
    const key = day + "|" + startOfDayMinutes;
    const read = reads.get(key) ?? getTimeline(getLogicalDayRange(day, day, startOfDayMinutes)).then(recordedSeconds).catch(() => null);
    reads.set(key, read);
    return read;
  };
  const checked = await Promise.all(days.map(async (brief) => {
    const before = brief.recordedSeconds ?? [];
    const now = await Promise.all(before.map((_, back) => secondsOn(shiftIsoDate(brief.sourceDay, -back), brief.dayStartMinutes ?? 0)));
    return now.some((seconds, back) => seconds !== null && seconds < (before[back] ?? 0) - SETTLING_SECONDS) ? brief.day : null;
  }));
  return checked.filter((day): day is string => day !== null);
}

/** What Drifty recorded on the day a morning reads, before any model runs. */
export function briefRecordFrom(sourceDay: string, segments: readonly ActivitySegment[], startOfDayMinutes: number): BriefRecord {
  return {
    sourceDay,
    dayStartMinutes: startOfDayMinutes,
    dayRuns: summarizeDayRuns(segments, sourceDay),
    seconds: recordedDaySeconds(segments),
    uses: summarizeDayUses(segments),
    stretches: summarizeDayStretches(segments, sourceDay, startOfDayMinutes),
  };
}

/**
 * A morning's record as soon as the briefing opens, made or not: the same day the briefing reads
 * (pickSourceDay), from this computer's own records only, with no thread or model.
 */
export async function readBriefRecord(day: string, startOfDayMinutes: number, getTimeline: BriefRunDeps["getTimeline"]): Promise<BriefRecord> {
  const { sourceDay, segments } = await pickSourceDay(day, startOfDayMinutes, getTimeline);
  return briefRecordFrom(sourceDay, segments, startOfDayMinutes);
}

/**
 * Makes a morning's list: reads the last worked day's activity (with the two days before it, for
 * work that went on across days) and the threads around it, and asks the person's CLI once.
 * Activity alone is enough: work done without an agent rests on what Drifty recorded.
 */
export async function generateMorningBrief(input: BriefRunInput, deps: BriefRunDeps): Promise<BriefDay> {
  const now = deps.now ?? (() => new Date());
  deps.onProgress?.({ stage: "record" });
  const { sourceDay, segments } = await pickSourceDay(input.today, input.startOfDayMinutes, deps.getTimeline);
  const record = briefRecordFrom(sourceDay, segments, input.startOfDayMinutes);
  // Drifty Cloud reads the records only: no conversation is read, so none can be sent.
  const cloud = input.provider === "cloud";
  if (!cloud) deps.onProgress?.({ stage: "threads", record });
  const sinceMs = logicalDayStartMs(shiftIsoDate(sourceDay, 1 - BRIEF_LOOKBACK_DAYS), input.startOfDayMinutes);
  const timeline = (day: string) => deps.getTimeline(getLogicalDayRange(day, day, input.startOfDayMinutes)).catch(() => [] as readonly ActivitySegment[]);
  const noThreads: AgentThreadsResult = { threads: [], sources: [] };
  const [allThreads, dayBefore, twoDaysBefore] = await Promise.all([
    cloud ? Promise.resolve(noThreads) : input.untilMs === undefined ? deps.readThreads(sinceMs, input.sshHosts) : deps.readThreads(sinceMs, input.sshHosts, input.untilMs),
    timeline(shiftIsoDate(sourceDay, -1)),
    timeline(shiftIsoDate(sourceDay, -2)),
  ]);
  const threadResult = input.apps
    ? { ...allThreads, threads: allThreads.threads.filter((thread) => input.apps?.includes(thread.app)) }
    : allThreads;
  deps.onProgress?.({ stage: "writing", record, threads: threadResult.threads.length });
  const failedHosts = threadResult.sources.filter((source) => !source.ok).map((source) => source.host);
  const sourceDayRange = { start: logicalDayStartMs(sourceDay, input.startOfDayMinutes), end: logicalDayEndExclusiveMs(sourceDay, input.startOfDayMinutes) };
  const block = buildThreadBlock(threadResult.threads, sourceDayRange);
  const activity = summarizeBriefActivity(segments, { earlier: [dayBefore, twoDaysBefore], threadTitles: Object.values(block.index).map((thread) => thread.title), withTitles: input.windowTitles !== false });
  const base = {
    day: input.today,
    sourceDay,
    provider: input.provider,
    threadCount: threadResult.threads.length,
    hasActivity: activity.text.length > 0,
    dayRuns: record.dayRuns,
    dayStartMinutes: input.startOfDayMinutes,
    recordedSeconds: [segments, dayBefore, twoDaysBefore].map(recordedSeconds),
    failedHosts,
    feedback: {},
    seenAt: null,
  } as const;
  if (threadResult.threads.length === 0 && !base.hasActivity) {
    return { ...base, generatedAt: now().toISOString(), status: "no_threads", items: [] };
  }
  const prompt = buildBriefPrompt({
    language: input.language,
    sourceDayLabel: input.dayLabel(sourceDay),
    lastWorkedDay: sourceDay !== shiftIsoDate(input.today, -1),
    sourceDayRange,
    activityText: activity.text,
    threadText: block.text,
  });
  if (input.provider === "cloud") {
    const make = deps.makeWithCloud ?? makeBriefWithCloud;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new BriefRunError("timeout")), RUN_TIMEOUT_MS); });
    try {
      const answer = await Promise.race([
        make({ briefId: cloudRunId(), instructions: BRIEF_INSTRUCTIONS, prompt }).catch((error: unknown) => {
          throw new BriefRunError(error instanceof BriefCloudError ? error.code : "unavailable");
        }),
        timeout,
      ]);
      const standup = parseBriefAnswer(answer.text, activity.contexts, block.index, sourceDayRange);
      if (!standup) throw new BriefRunError("invalid_response");
      return { ...base, generatedAt: now().toISOString(), status: "ready", items: standup.items, done: standup.done };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  const provider = input.provider;
  const defaults = CHAT_CLI_DEFAULTS[provider];
  const requestId = (deps.requestId ?? randomId)();
  let stream = EMPTY_CHAT_STREAM;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      void deps.client.cancel(requestId).catch(() => undefined);
      reject(new BriefRunError("timeout"));
    }, RUN_TIMEOUT_MS);
  });
  try {
    const exit = await Promise.race([
      deps.client.send({
        requestId,
        provider,
        detail: "safe",
        withoutTools: true,
        effort: "medium",
        ...(defaults.model !== CODEX_AUTOMATIC_MODEL ? { model: defaults.model } : {}),
        instructions: BRIEF_INSTRUCTIONS,
        prompt,
      }, (line) => { stream = reduceChatStreamLine(stream, provider, line); }).catch((error: unknown) => {
        throw new BriefRunError(failureCode(error instanceof Error ? error.message : String(error ?? "")));
      }),
      timeout,
    ]);
    if (exit.cancelled || exit.code !== 0 || stream.terminalError) {
      throw new BriefRunError(failureCode((stream.error ?? "") + " " + exit.stderrTail));
    }
    const standup = parseBriefAnswer(chatStreamAnswer(stream).answer, activity.contexts, block.index, sourceDayRange);
    if (!standup) throw new BriefRunError("invalid_response");
    return { ...base, generatedAt: now().toISOString(), status: "ready", items: standup.items, done: standup.done };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

