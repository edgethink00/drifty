import { aggregateDeviceElapsedTime, logicalDayStartMs, type ActivitySegment } from "@drifty/domain";
import type { BriefDayRun, BriefStretch, BriefUse } from "./briefTypes";

/** One activity context the model may cite as cN, with the facts Drifty counted for it. */
export type BriefContext = {
  readonly app: string;
  readonly site: string;
  readonly title: string;
  readonly seconds: number;
  /** When it was last on screen that day. */
  readonly lastAt?: string;
  /** Times the person came back to it after ten minutes or more away. */
  readonly visits?: number;
  /** Minutes on the same app, site and title over the two days before. */
  readonly earlierMinutes?: number;
  /** It ran into the last hour of the day's work, with ten minutes or more on it. */
  readonly last?: boolean;
  /** A state word its title holds (초안, draft, WIP …), when it had ten minutes or more. */
  readonly state?: string | null;
  /** Fifteen minutes or more yesterday and on the two days before. */
  readonly carried?: boolean;
  /** Back to it three times or more, twenty minutes or more in all. */
  readonly returned?: boolean;
  /** An agent thread the brief read is plainly about it, or it is an agent's own window. */
  readonly covered?: boolean;
};

export type BriefActivity = {
  /** The context lines for the prompt, or an empty string when nothing qualifies. */
  readonly text: string;
  readonly contexts: Readonly<Record<string, BriefContext>>;
  readonly trackedSeconds: number;
};

export type BriefActivityOptions = {
  /** The two logical days before, newest first, for work that also took time then. */
  readonly earlier?: readonly (readonly ActivitySegment[])[];
  /** Titles of the agent threads the brief reads, so work no thread covers can be told apart. */
  readonly threadTitles?: readonly string[];
  /**
   * Window and page titles may go to the AI (Settings › Privacy › AI requests, as classification and
   * Chat follow). Off, each context is its app or site alone, with no title.
   */
  readonly withTitles?: boolean;
};

const MAX_CONTEXTS = 60;
const MIN_CONTEXT_SECONDS = 60;
const TITLE_CHARS = 100;
const VISIT_GAP_MS = 10 * 60_000;
const NOISE_APPS = new Set(["loginwindow", "Finder", "System Settings", "ScreenSaverEngine", "UserNotificationCenter", "Drifty"]);
const AGENT_APPS = new Set(["ChatGPT", "Codex", "Claude", "Terminal", "Ghostty", "iTerm2", "Warp"]);
const NOISE_TITLES = new Set(["new tab", "새 탭", "untitled"]);
const BROWSER_SUFFIX = /\s+[-—–]\s+(Google Chrome|Aside|Safari|Arc|Mozilla Firefox|Microsoft Edge|Brave)$/;
const STATE_WORDS = /(초안|작성 ?중|진행 ?중|임시 ?저장|draft|wip|in progress|to-?do)/i;

function duration(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  return minutes >= 60 ? Math.floor(minutes / 60) + "h " + String(minutes % 60).padStart(2, "0") + "m" : minutes + "m";
}

function clock(iso: string): string {
  const date = new Date(iso);
  return String(date.getHours()).padStart(2, "0") + ":" + String(date.getMinutes()).padStart(2, "0");
}

function cleanTitle(app: string, title: string | null | undefined): string {
  const trimmed = (title ?? "").replace(BROWSER_SUFFIX, "").replace(/\s+/g, " ").trim();
  if (!trimmed || trimmed.toLowerCase() === app.toLowerCase() || NOISE_TITLES.has(trimmed.toLowerCase())) return "";
  return trimmed.length > TITLE_CHARS ? trimmed.slice(0, TITLE_CHARS - 1) + "…" : trimmed;
}

/**
 * The context a segment belongs to, or null when it is not work the brief reads: titled work, or
 * with titles kept from the AI, its app or site alone.
 */
function contextKey(segment: ActivitySegment, withTitles: boolean): { key: string; app: string; site: string; title: string } | null {
  if (segment.durationSeconds <= 0 || segment.exclusionSource) return null;
  if (segment.classification?.productivity === "drift") return null;
  const app = segment.appName.trim();
  if (!app || NOISE_APPS.has(app)) return null;
  const title = withTitles ? cleanTitle(app, segment.siteTitle || segment.windowTitle) : "";
  if (!title && withTitles) return null;
  const site = segment.siteDomain ?? "";
  return { key: app + "\u0000" + site + "\u0000" + title, app, site, title };
}

const letters = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** A thread is about a context when one title starts the other, ignoring spaces and marks. */
function coveredBy(app: string, title: string, threadKeys: readonly string[]): boolean {
  if (AGENT_APPS.has(app)) return true;
  const own = letters(title);
  return own.length >= 4 && threadKeys.some((key) => own.includes(key.slice(0, 12)) || key.includes(own.slice(0, 12)));
}

/**
 * Yesterday's work as context lines: app, site and window or page title with time, and what
 * Drifty counted for each (coming back to it, time on the two days before, the day's last work,
 * a state its title names, no agent thread on it). Drift, excluded activity and untitled windows
 * are left out; URLs and contents are never read, and the days before add only minutes for the
 * same titles, so this sends no more than classification already does.
 */
export function summarizeBriefActivity(segments: readonly ActivitySegment[], options: BriefActivityOptions = {}): BriefActivity {
  type Group = { app: string; site: string; title: string; seconds: number; first: string; last: string; order: number; visits: number; lastEnd: number };
  const groups = new Map<string, Group>();
  let trackedSeconds = 0;
  let dayEnd = 0;
  const sorted = [...segments].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
  for (const segment of sorted) {
    if (segment.durationSeconds > 0 && !segment.exclusionSource) trackedSeconds += segment.durationSeconds;
    const context = contextKey(segment, options.withTitles !== false);
    if (!context) continue;
    const start = Date.parse(segment.startedAt);
    const end = Date.parse(segment.endedAt);
    dayEnd = Math.max(dayEnd, end);
    const group = groups.get(context.key);
    if (group) {
      group.seconds += segment.durationSeconds;
      if (start - group.lastEnd > VISIT_GAP_MS) group.visits += 1;
      group.lastEnd = Math.max(group.lastEnd, end);
      if (segment.endedAt > group.last) group.last = segment.endedAt;
    } else {
      groups.set(context.key, { ...context, seconds: segment.durationSeconds, first: segment.startedAt, last: segment.endedAt, order: groups.size, visits: 1, lastEnd: end });
    }
  }
  const earlier = new Map<string, { minutes: number; days: number }>();
  for (const day of options.earlier ?? []) {
    const seen = new Map<string, number>();
    for (const segment of day) {
      const context = contextKey(segment, options.withTitles !== false);
      if (context) seen.set(context.key, (seen.get(context.key) ?? 0) + segment.durationSeconds);
    }
    for (const [key, seconds] of seen) {
      const entry = earlier.get(key) ?? { minutes: 0, days: 0 };
      earlier.set(key, { minutes: entry.minutes + Math.round(seconds / 60), days: entry.days + 1 });
    }
  }
  const threadKeys = (options.threadTitles ?? []).map(letters).filter((key) => key.length >= 4);
  const withThreads = (options.threadTitles?.length ?? 0) > 0;
  const kept = [...groups.entries()]
    .filter(([, group]) => group.seconds >= MIN_CONTEXT_SECONDS)
    .sort((a, b) => b[1].seconds - a[1].seconds)
    .slice(0, MAX_CONTEXTS)
    .sort((a, b) => a[1].order - b[1].order);
  const contexts: Record<string, BriefContext> = {};
  const lines = kept.map(([key, group], index) => {
    const id = "c" + (index + 1);
    const before = earlier.get(key);
    const earlierMinutes = before?.minutes ?? 0;
    const context: BriefContext = {
      app: group.app, site: group.site, title: group.title, seconds: group.seconds, lastAt: group.last,
      visits: group.visits,
      earlierMinutes,
      last: group.lastEnd >= dayEnd - 60 * 60_000 && group.seconds >= 10 * 60,
      state: group.seconds >= 10 * 60 ? (group.title.match(STATE_WORDS) ?? [])[0] ?? null : null,
      carried: earlierMinutes >= 15 && group.seconds >= 15 * 60,
      returned: group.visits >= 3 && group.seconds >= 20 * 60,
      covered: withThreads && coveredBy(group.app, group.title, threadKeys),
    };
    contexts[id] = context;
    const counted: string[] = [];
    if (context.returned) counted.push("returned to " + group.visits + " times");
    if (context.carried) counted.push("also " + earlierMinutes + "m on " + before?.days + " earlier day" + (before?.days === 1 ? "" : "s"));
    if (context.last) counted.push("last work of the day");
    if (context.state) counted.push("title says " + context.state);
    if (withThreads && !context.covered && group.seconds >= 10 * 60) counted.push("no agent thread");
    return id + " | " + clock(group.first) + "–" + clock(group.last) + " | " + duration(group.seconds) + " | " + group.app + (group.site ? " · " + group.site : "") + " | " + group.title
      + (counted.length > 0 ? " | counted: " + counted.join("; ") : "");
  });
  return { text: lines.join("\n"), contexts, trackedSeconds };
}

const RUN_GAP_MINUTES = 3;
const MIN_RUN_MINUTES = 2;
const MAX_RUNS = 400;

/**
 * The source day as category stretches for the strip above the list: start and end in
 * minutes after that day's local midnight and the category, nothing else. Excluded
 * activity is left out, so it shows as a gap like time away.
 */
export function summarizeDayRuns(segments: readonly ActivitySegment[], sourceDay: string): BriefDayRun[] {
  const [year, month, date] = sourceDay.split("-").map(Number);
  const midnight = new Date(year, month - 1, date).getTime();
  const minute = (iso: string) => Math.round((Date.parse(iso) - midnight) / 60000);
  const runs: BriefDayRun[] = [];
  const kept = segments
    .filter((segment) => segment.durationSeconds > 0 && !segment.exclusionSource)
    .sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
  for (const segment of kept) {
    const from = minute(segment.startedAt);
    const to = Math.max(from + 1, minute(segment.endedAt));
    const category = segment.classification?.category ?? "unknown";
    const last = runs[runs.length - 1];
    if (last && last.category === category && from - last.to <= RUN_GAP_MINUTES) {
      runs[runs.length - 1] = { ...last, to: Math.max(last.to, to) };
    } else {
      runs.push({ from, to, category });
    }
  }
  return runs.filter((run) => run.to - run.from >= MIN_RUN_MINUTES).slice(0, MAX_RUNS);
}

/** The screen locked or asleep, not something the person used. */
const IDLE_APPS = new Set(["loginwindow", "ScreenSaverEngine", "UserNotificationCenter"]);
const STRETCH_BIN_MS = 30 * 60_000;
/** A half hour counts as led by an app or site that was on screen at least this long in it. */
const STRETCH_LEAD_SECONDS = 8 * 60;
const STRETCH_MIN_SECONDS = 25 * 60;
const MAX_STRETCHES = 5;
/** A day in small pieces has no long stretch; its few longest short ones still say where it went. */
const SHORT_STRETCH_MIN_SECONDS = 10 * 60;
const MAX_SHORT_STRETCHES = 3;
const MAX_USES = 3;

function usedSegments(segments: readonly ActivitySegment[]): ActivitySegment[] {
  return aggregateDeviceElapsedTime(segments.filter((segment) => segment.durationSeconds > 0 && !segment.exclusionSource && !IDLE_APPS.has(segment.appName)));
}

/** An app, or the site a browser showed (a domain: a new tab or a browser's own page names none). */
function usageOf(segment: ActivitySegment): { readonly key: string; readonly app: string; readonly site: string } {
  const site = segment.siteDomain && segment.siteDomain.includes(".") ? segment.siteDomain : "";
  return { key: site ? "site:" + site : "app:" + segment.appName, app: segment.appName, site };
}

/** The source day's recorded time, overlapping devices counted once, as the Calendar counts it. */
export function recordedDaySeconds(segments: readonly ActivitySegment[]): number {
  return Math.round(usedSegments(segments).reduce((sum, segment) => sum + segment.durationSeconds, 0));
}

/** The apps and sites that took most of the source day, longest first. */
export function summarizeDayUses(segments: readonly ActivitySegment[], limit = MAX_USES): BriefUse[] {
  const totals = new Map<string, { app: string; site: string; seconds: number }>();
  for (const segment of usedSegments(segments)) {
    const use = usageOf(segment);
    const total = totals.get(use.key) ?? { app: use.app, site: use.site, seconds: 0 };
    total.seconds += segment.durationSeconds;
    totals.set(use.key, total);
  }
  return [...totals.values()]
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, limit)
    .map((total) => ({ app: total.app, site: total.site, seconds: Math.round(total.seconds) }));
}

type Lead = { app: string; site: string; seconds: number; first: number; last: number; titles: ReadonlyMap<string, number> };

const addTitle = (titles: ReadonlyMap<string, number>, title: string, seconds: number) => new Map(titles).set(title, (titles.get(title) ?? 0) + seconds);

/**
 * The source day's long stretches, each named by the app or site that led it: the day in half
 * hours, each led by what was on screen most of it, half hours in a row with the same lead joined.
 * The five longest of 25 minutes or more, in the order they happened, from the lead's first moment
 * in them to its last; a day with none such names its three longest of ten minutes or more.
 */
export function summarizeDayStretches(segments: readonly ActivitySegment[], sourceDay: string, startOfDayMinutes: number): BriefStretch[] {
  const dayStart = logicalDayStartMs(sourceDay, startOfDayMinutes);
  const bins = new Map<number, Map<string, Lead>>();
  for (const segment of usedSegments(segments)) {
    const use = usageOf(segment);
    const title = contextKey(segment, true)?.title ?? "";
    const end = Date.parse(segment.endedAt);
    let at = Date.parse(segment.startedAt);
    if (!Number.isFinite(at) || !Number.isFinite(end)) continue;
    while (at < end) {
      const bin = Math.floor((at - dayStart) / STRETCH_BIN_MS);
      const until = Math.min(end, dayStart + (bin + 1) * STRETCH_BIN_MS);
      const leads = bins.get(bin) ?? new Map<string, Lead>();
      const lead = leads.get(use.key) ?? { app: use.app, site: use.site, seconds: 0, first: at, last: until, titles: new Map<string, number>() };
      lead.seconds += (until - at) / 1000;
      if (title) lead.titles = addTitle(lead.titles, title, (until - at) / 1000);
      lead.first = Math.min(lead.first, at);
      lead.last = Math.max(lead.last, until);
      leads.set(use.key, lead);
      bins.set(bin, leads);
      at = until;
    }
  }
  const runs: (Lead & { key: string; bin: number })[] = [];
  for (const bin of [...bins.keys()].sort((a, b) => a - b)) {
    const leads = bins.get(bin);
    const top = leads ? [...leads.entries()].sort((a, b) => b[1].seconds - a[1].seconds)[0] : undefined;
    if (!top || top[1].seconds < STRETCH_LEAD_SECONDS) continue;
    const [key, lead] = top;
    const previous = runs[runs.length - 1];
    if (previous && previous.key === key && previous.bin === bin - 1) {
      previous.seconds += lead.seconds;
      for (const [title, seconds] of lead.titles) previous.titles = addTitle(previous.titles, title, seconds);
      previous.last = lead.last;
      previous.bin = bin;
    } else {
      runs.push({ ...lead, key, bin });
    }
  }
  const long = runs.filter((run) => run.seconds >= STRETCH_MIN_SECONDS);
  const chosen = long.length > 0
    ? long.sort((a, b) => b.seconds - a.seconds).slice(0, MAX_STRETCHES)
    : runs.filter((run) => run.seconds >= SHORT_STRETCH_MIN_SECONDS).sort((a, b) => b.seconds - a.seconds).slice(0, MAX_SHORT_STRETCHES);
  return chosen
    .sort((a, b) => a.first - b.first)
    .map((run) => {
      const title = [...run.titles].sort((a, b) => b[1] - a[1])[0]?.[0];
      return { app: run.app, site: run.site, seconds: Math.round(run.seconds), from: new Date(run.first).toISOString(), to: new Date(run.last).toISOString(), ...(title ? { title } : {}) };
    });
}
