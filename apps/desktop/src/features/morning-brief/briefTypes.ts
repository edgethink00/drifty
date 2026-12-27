import type { ChatProvider } from "../chat/chatTypes";

/** Who makes the briefing: the person's own Codex or Claude Code, or Drifty Cloud (records only, see briefCloudClient.ts). */
export type BriefProvider = ChatProvider | "cloud";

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

/**
 * What shows a piece of work should be carried on, each resting on a different kind of fact:
 * left, an agent thread says what is left; draft, a title Drifty recorded names it as a draft or
 * in progress; carried, Drifty recorded time on it on earlier days too; returned, the person came
 * back to it many times that day; last, it was the day's last work.
 */
export type BriefKind = "left" | "draft" | "carried" | "returned" | "last";

/** A record of yesterday's activity an entry cites, with what Drifty counted for it. */
export type BriefScreen = {
  readonly app: string;
  /** The site's domain when it was a browser page, else empty. */
  readonly site: string;
  readonly title: string;
  readonly minutes: number;
  /** When it was last on screen that day. */
  readonly lastAt?: string;
};

/** One piece of work to pick up, with what showed it was left open. */
export type BriefItem = {
  readonly title: string;
  readonly why: string;
  /** The fact behind its kind: the thread's words for left, the counted fact otherwise. */
  readonly openSignal: string;
  /** Lists made before 2026-12-07 have none and read as left. */
  readonly kind?: BriefKind;
  /** Lists made before the standup carried a prompt to paste into an agent; new ones do not. */
  readonly prompt?: string;
  /** Lists made before 2026-12-06 named what the person was asked; new ones fold it into the work and leave this out. */
  readonly waiting?: string;
  readonly threads: readonly BriefItemThread[];
  /** Titles of yesterday's activity it cites. */
  readonly activity: readonly string[];
  /** Apps of the cited activity, for their icons. */
  readonly apps?: readonly string[];
  /** The cited activity with its site and time. */
  readonly screens?: readonly BriefScreen[];
};

/** Something the records show was finished or moved forward on the source day: the standup's "yesterday". */
export type BriefDone = {
  readonly title: string;
  readonly threads: readonly BriefItemThread[];
  /** Titles of yesterday's activity it cites. */
  readonly activity: readonly string[];
  /** Apps of the cited activity, for their icons. */
  readonly apps?: readonly string[];
  /** The cited activity with its site and time. */
  readonly screens?: readonly BriefScreen[];
  /** A cited thread shows it finished (merged, shipped, sent); Drifty's records alone never do. */
  readonly finished?: boolean;
};

export type BriefFeedback = "useful" | "not_useful" | "done";

/** One stretch of the source day in one category, in minutes after that day's local midnight. No titles; kept on this computer. */
export type BriefDayRun = {
  readonly from: number;
  readonly to: number;
  readonly category: string;
};

/** An app, or a site a browser showed, and how long it was on screen on the source day. */
export type BriefUse = {
  readonly app: string;
  /** The site's domain when it was a browser page, else empty. */
  readonly site: string;
  readonly seconds: number;
};

/** A long stretch of the source day one app or site led, from when it first to when it last was on screen in it. */
export type BriefStretch = BriefUse & {
  readonly from: string;
  readonly to: string;
  /** The work it was mostly on, by its window or page title: shown on this computer only, never saved or sent. */
  readonly title?: string;
};

/**
 * What a morning's briefing reads from Drifty's own record of its source day, known before any
 * model runs: the day's ribbon, its recorded time, what took most of it and its long stretches.
 * Kept in memory only, with no title but the one naming each long stretch; read again when the briefing opens.
 */
export type BriefRecord = {
  readonly sourceDay: string;
  readonly dayStartMinutes: number;
  readonly dayRuns: readonly BriefDayRun[];
  /** Recorded time, overlapping devices counted once. */
  readonly seconds: number;
  /** What took most of the day, longest first. */
  readonly uses: readonly BriefUse[];
  /** In the order they happened. */
  readonly stretches: readonly BriefStretch[];
};

/** How far a briefing being made has got: reading the record, then the conversations, then writing. */
export type BriefProgress =
  | { readonly stage: "record" }
  | { readonly stage: "threads"; readonly record: BriefRecord }
  | { readonly stage: "writing"; readonly record: BriefRecord; readonly threads: number };

/** "ready" has items or found nothing open; "no_threads" never asked a model. */
export type BriefStatus = "ready" | "no_threads";

/** The list made for one logical day, and what the person did with it. */
export type BriefDay = {
  /** The logical day the list is for (made in its morning). */
  readonly day: string;
  /** The logical day whose activity it read. */
  readonly sourceDay: string;
  readonly generatedAt: string;
  readonly provider: BriefProvider;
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
  /**
   * Seconds recorded on the source day and the two days before it when the list was made. When
   * records behind it are deleted these fall, and the list goes with them (briefDaysMissingRecords).
   */
  readonly recordedSeconds?: readonly number[];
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

