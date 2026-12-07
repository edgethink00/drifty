import type { ActivitySegment } from "@drifty/domain";
import { logicalDayEndExclusiveMs, logicalDayStartMs, shiftIsoDate } from "@drifty/domain";
import { getLogicalDayRange } from "../../lib/formatting";
import { isCliNotInstalledMessage } from "../../lib/cliFailure";
import type { ChatClient } from "../chat/chatClient";
import { CHAT_CLI_DEFAULTS, CODEX_AUTOMATIC_MODEL } from "../chat/chatCliModels";
import { EMPTY_CHAT_STREAM, chatStreamAnswer, reduceChatStreamLine } from "../chat/chatStream";
import type { ChatProvider } from "../chat/chatTypes";
import type { DisplayLanguage } from "../localization/languageCatalog";
import { summarizeBriefActivity, summarizeDayRuns } from "./briefActivity";
import { BRIEF_INSTRUCTIONS, buildBriefPrompt, buildThreadBlock, parseBriefAnswer } from "./briefPrompt";
import type { AgentThreadsResult, BriefDay } from "./briefTypes";

/** Threads from the three logical days ending yesterday, and today so far. */
export const BRIEF_LOOKBACK_DAYS = 3;
const RUN_TIMEOUT_MS = 5 * 60_000;

export type BriefErrorCode = "not_installed" | "authentication" | "rate_limited" | "timeout" | "invalid_response" | "unavailable";

export class BriefRunError extends Error {
  constructor(readonly code: BriefErrorCode) {
    super(code);
    this.name = "BriefRunError";
  }
}

export type BriefRunDeps = {
  readonly client: ChatClient;
  readonly getTimeline: (range: { start: string; end: string }) => Promise<readonly ActivitySegment[]>;
  readonly readThreads: (sinceMs: number, sshHosts: readonly string[]) => Promise<AgentThreadsResult>;
  readonly now?: () => Date;
  readonly requestId?: () => string;
};

export type BriefRunInput = {
  readonly today: string;
  readonly startOfDayMinutes: number;
  readonly provider: ChatProvider;
  readonly language: DisplayLanguage;
  readonly sourceDayLabel: string;
  readonly sshHosts: readonly string[];
  /** Only threads from these apps; absent reads both Codex and Claude Code. */
  readonly apps?: readonly ("codex" | "claude")[];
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

/**
 * Makes today's list: reads yesterday's activity (with the two days before, for work that went on
 * across days) and the recent threads, and asks the person's CLI once. Activity alone is enough:
 * work done without an agent rests on what Drifty recorded.
 */
export async function generateMorningBrief(input: BriefRunInput, deps: BriefRunDeps): Promise<BriefDay> {
  const now = deps.now ?? (() => new Date());
  const sourceDay = shiftIsoDate(input.today, -1);
  const sinceMs = logicalDayStartMs(shiftIsoDate(input.today, -BRIEF_LOOKBACK_DAYS), input.startOfDayMinutes);
  const timeline = (day: string) => deps.getTimeline(getLogicalDayRange(day, day, input.startOfDayMinutes)).catch(() => [] as readonly ActivitySegment[]);
  const [segments, allThreads, dayBefore, twoDaysBefore] = await Promise.all([
    timeline(sourceDay),
    deps.readThreads(sinceMs, input.sshHosts),
    timeline(shiftIsoDate(sourceDay, -1)),
    timeline(shiftIsoDate(sourceDay, -2)),
  ]);
  const threadResult = input.apps
    ? { ...allThreads, threads: allThreads.threads.filter((thread) => input.apps?.includes(thread.app)) }
    : allThreads;
  const failedHosts = threadResult.sources.filter((source) => !source.ok).map((source) => source.host);
  const sourceDayRange = { start: logicalDayStartMs(sourceDay, input.startOfDayMinutes), end: logicalDayEndExclusiveMs(sourceDay, input.startOfDayMinutes) };
  const block = buildThreadBlock(threadResult.threads, sourceDayRange);
  const activity = summarizeBriefActivity(segments, { earlier: [dayBefore, twoDaysBefore], threadTitles: Object.values(block.index).map((thread) => thread.title) });
  const base = {
    day: input.today,
    sourceDay,
    provider: input.provider,
    threadCount: threadResult.threads.length,
    hasActivity: activity.text.length > 0,
    dayRuns: summarizeDayRuns(segments, sourceDay),
    dayStartMinutes: input.startOfDayMinutes,
    failedHosts,
    feedback: {},
    seenAt: null,
  } as const;
  if (threadResult.threads.length === 0 && !base.hasActivity) {
    return { ...base, generatedAt: now().toISOString(), status: "no_threads", items: [] };
  }
  const prompt = buildBriefPrompt({ language: input.language, sourceDayLabel: input.sourceDayLabel, sourceDayRange, activityText: activity.text, threadText: block.text });
  const defaults = CHAT_CLI_DEFAULTS[input.provider];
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
        provider: input.provider,
        detail: "safe",
        withoutTools: true,
        effort: "medium",
        ...(defaults.model !== CODEX_AUTOMATIC_MODEL ? { model: defaults.model } : {}),
        instructions: BRIEF_INSTRUCTIONS,
        prompt,
      }, (line) => { stream = reduceChatStreamLine(stream, input.provider, line); }).catch((error: unknown) => {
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

