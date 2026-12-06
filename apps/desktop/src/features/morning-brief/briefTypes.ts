import type { ChatProvider } from "../chat/chatTypes";

/** One turn of an agent thread, as the native reader returns it: already cut short. */
export type AgentTurn = {
  readonly ts: string;
  readonly user: string;
  readonly agent: string;
};

/** A Codex or Claude Code thread the person worked in, newest turns last. */
export type AgentThread = {
  readonly app: "codex" | "claude";
  readonly id: string;
  readonly title: string;
  readonly folder: string;
  /** "local" or the SSH host it was read from. */
  readonly host: string;
  readonly turns: readonly AgentTurn[];
};

export type AgentThreadSource = {
  readonly host: string;
  readonly ok: boolean;
  readonly threads: number;
  readonly message: string | null;
};

export type AgentThreadsResult = {
  readonly threads: readonly AgentThread[];
  readonly sources: readonly AgentThreadSource[];
};

export type BriefItemThread = {
  readonly app: "codex" | "claude";
  readonly title: string;
  readonly folder: string;
  readonly host: string;
  /** The end of the thread's last answer, where agents say what is left. */
  readonly lastAgent?: string;
  /** When the thread last moved: its newest turn. */
  readonly lastAt?: string;
  /** When each turn the brief read happened, so the day's axis can pin work at its last turn that day. */
  readonly turnTimes?: readonly string[];
};

/** A frame from the person's own screen recording, near where the work stopped. Shown on this computer only. */
export type BriefScreen = {
  readonly url: string;
  readonly at: string;
  readonly window: string;
};

/** One piece of work to pick up, with what showed it was left open. */
export type BriefItem = {
  readonly title: string;
  readonly why: string;
  readonly openSignal: string;
  /** Lists made before the standup carried a prompt to paste into an agent; new ones do not. */
  readonly prompt?: string;
  /** Lists made before 2026-12-06 named what the person was asked; new ones fold it into the work and leave this out. */
  readonly waiting?: string;
  readonly threads: readonly BriefItemThread[];
  /** Titles of yesterday's activity it cites. */
  readonly activity: readonly string[];
  /** Apps of the cited activity, for their icons. */
  readonly apps?: readonly string[];
  readonly screen?: BriefScreen;
};

/** Something the records show was finished or moved forward on the source day: the standup's "yesterday". */
export type BriefDone = {
  readonly title: string;
  readonly threads: readonly BriefItemThread[];
  /** Titles of yesterday's activity it cites. */
  readonly activity: readonly string[];
  /** Apps of the cited activity, for their icons. */
  readonly apps?: readonly string[];
};

export type BriefFeedback = "useful" | "not_useful" | "done";

/** One stretch of the source day in one category, in minutes after that day's local midnight. No titles; kept on this computer. */
export type BriefDayRun = {
  readonly from: number;
  readonly to: number;
  readonly category: string;
};

/** "ready" has items or found nothing open; "no_threads" never asked a model. */
export type BriefStatus = "ready" | "no_threads";

/** The list made for one logical day, and what the person did with it. */
export type BriefDay = {
  /** The logical day the list is for (made in its morning). */
  readonly day: string;
  /** The logical day whose activity it read. */
  readonly sourceDay: string;
  readonly generatedAt: string;
  readonly provider: ChatProvider;
  readonly status: BriefStatus;
  /** What to pick up today, including what waits on the person's answer. */
  readonly items: readonly BriefItem[];
  /** What got done on the source day. Lists made before the standup have none. */
  readonly done?: readonly BriefDone[];
  readonly threadCount: number;
  readonly hasActivity: boolean;
  /** The source day as category stretches, for the strip at the top of the list. */
  readonly dayRuns?: readonly BriefDayRun[];
  /** The person's start of day when the list was made (minutes after midnight), so the day is drawn ending there. */
  readonly dayStartMinutes?: number;
  /** SSH hosts whose threads could not be read. */
  readonly failedHosts: readonly string[];
  readonly feedback: Readonly<Record<string, BriefFeedback>>;
  readonly seenAt: string | null;
};

/** "on" and "off" are the person's choice; null means they have not chosen yet. */
export type BriefConsent = "on" | "off" | null;

export type BriefState = {
  readonly consent: BriefConsent;
  /** The day the introduction opened by itself, so it does so only once. */
  readonly introShownOn: string | null;
  /** A list that is on by default has been opened once, so it stops opening by itself. */
  readonly firstOpened?: boolean;
  /** Newest first. */
  readonly days: readonly BriefDay[];
  readonly attempts: { readonly day: string; readonly count: number } | null;
};

