import { classifyActivity, isBrowserActivity, isBrowserExtensionId, shiftIsoDate, type ActivitySegment, type ClassificationOptions } from "@drifty/domain";
import { countedDayPieces } from "./achievementFacts";
import { ACHIEVEMENT_BACKFILL_DAYS, ACHIEVEMENT_REFRESH_DAYS } from "./achievementStore";

/*
 * App milestones: how long the person has focused in each app or site, in
 * steps of 100, 250, 500 and 1000 hours. Only focus counts, so the medals say
 * what was done there rather than how long an app was open. They are worked
 * out and kept on this computer only. Unlike the catalogue's achievements they are never reported
 * for shares of users and never named in analytics: an app or site name is
 * raw activity, and it stays here.
 */

/** The steps of focus with an app, in hours. */
export const APP_MILESTONE_HOURS = [100, 250, 500, 1000] as const;
export type AppMilestoneHours = (typeof APP_MILESTONE_HOURS)[number];

const HOUR = 3600;

/** Device-local: focus per app or site never leaves this computer. */
export const APP_MILESTONE_STORE_KEY = "drifty.appMilestones.v2";

/** What an app or site is shown as. A site keeps its domain for its icon. */
export type AppSourceRef = {
  readonly key: string;
  readonly label: string;
  readonly appName: string;
  readonly bundleId: string | null;
  readonly domain: string | null;
};

/**
 * Well-known sites named as people call them. A site whose name matches an
 * app joins it, so the Slack app and slack.com count as one Slack.
 */
const SITE_NAMES: Readonly<Record<string, string>> = {
  "youtube.com": "YouTube",
  "music.youtube.com": "YouTube Music",
  "netflix.com": "Netflix",
  "twitch.tv": "Twitch",
  "github.com": "GitHub",
  "x.com": "X",
  "twitter.com": "X",
  "instagram.com": "Instagram",
  "facebook.com": "Facebook",
  "tiktok.com": "TikTok",
  "reddit.com": "Reddit",
  "linkedin.com": "LinkedIn",
  "discord.com": "Discord",
  "slack.com": "Slack",
  "app.slack.com": "Slack",
  "notion.so": "Notion",
  "figma.com": "Figma",
  "linear.app": "Linear",
  "mail.google.com": "Gmail",
  "docs.google.com": "Google Docs",
  "calendar.google.com": "Google Calendar",
  "meet.google.com": "Google Meet",
  "chatgpt.com": "ChatGPT",
  "claude.ai": "Claude",
  "gemini.google.com": "Gemini",
  "perplexity.ai": "Perplexity",
  "spotify.com": "Spotify",
  "open.spotify.com": "Spotify",
  "web.whatsapp.com": "WhatsApp",
  "stackoverflow.com": "Stack Overflow",
  "wikipedia.org": "Wikipedia",
  "coupang.com": "Coupang",
  "naver.com": "NAVER",
  "chzzk.naver.com": "CHZZK",
};

/**
 * Hosts that name no place a person would count time with: this or another
 * of the person's own machines (local and private network names, any IP
 * address) and browser pages with no real host (a new tab is "newtab").
 */
function isUncountedHost(domain: string): boolean {
  if (!domain.includes(".")) return true;
  if (/^\d{1,3}(\.\d{1,3}){3}(:\d+)?$/u.test(domain) || domain.startsWith("[")) return true;
  return /\.(local|lan|home|internal|ts\.net)$/u.test(domain);
}

function normalizeDomain(domain: string): string {
  return domain.trim().toLowerCase().replace(/^(www|m|mobile)\./u, "");
}

/** The site name for a domain, including its subdomains (en.wikipedia.org is Wikipedia). */
function siteName(domain: string): string | null {
  if (SITE_NAMES[domain]) return SITE_NAMES[domain];
  const parts = domain.split(".");
  for (let index = 1; index < parts.length - 1; index += 1) {
    const parent = parts.slice(index).join(".");
    if (SITE_NAMES[parent]) return SITE_NAMES[parent];
  }
  return null;
}

/**
 * The app or site a record counts for, or null when it names none: Drifty
 * itself, a browser without a page, a local address or an extension page.
 */
export function appSourceOf(segment: Pick<ActivitySegment, "appName" | "bundleId" | "siteDomain" | "browserName">): AppSourceRef | null {
  const appName = segment.appName?.trim() ?? "";
  const bundleId = segment.bundleId ?? null;
  if (!appName || appName.toLowerCase() === "drifty" || bundleId?.startsWith("so.drifty")) return null;
  const rawDomain = segment.siteDomain?.trim();
  if (rawDomain) {
    if (isBrowserExtensionId(rawDomain)) return null;
    const domain = normalizeDomain(rawDomain);
    if (!domain || isUncountedHost(domain)) return null;
    const name = siteName(domain);
    return { key: (name ?? domain).toLowerCase(), label: name ?? domain, appName, bundleId, domain };
  }
  // A browser's time is counted by the sites in it; a window with no page counts for none.
  if (isBrowserActivity(segment)) return null;
  return { key: appName.toLowerCase(), label: appName, appName, bundleId, domain: null };
}

/** Seconds of focus per app or site on one finished logical day. */
export type AppDayTotals = { readonly day: string; readonly seconds: Readonly<Record<string, number>> };

/** Sum each finished day's focus per app or site, classified as achievements are, with what each key is shown as. */
export function buildAppDayTotals(
  segments: readonly ActivitySegment[],
  range: { readonly startDay: string; readonly endDay: string; readonly startOfDayMinutes?: number },
  classificationOptions?: ClassificationOptions,
): { readonly days: AppDayTotals[]; readonly sources: Record<string, AppSourceRef> } {
  const byDay = new Map<string, Record<string, number>>();
  const sources: Record<string, AppSourceRef> = {};
  const options: ClassificationOptions = { ...classificationOptions, fallbackCandidates: [...segments] };
  const focus = new Map<ActivitySegment, boolean>();
  for (const piece of countedDayPieces(segments, range)) {
    let isFocus = focus.get(piece.segment);
    if (isFocus === undefined) {
      isFocus = classifyActivity(piece.segment, options).productivity === "focus";
      focus.set(piece.segment, isFocus);
    }
    if (!isFocus) continue;
    const source = appSourceOf(piece.segment);
    if (!source) continue;
    // An app's own record wins over a site's for how the key is shown, so the Slack app keeps its icon.
    if (!sources[source.key] || (sources[source.key].domain && !source.domain)) sources[source.key] = source;
    const day = byDay.get(piece.day) ?? {};
    day[source.key] = (day[source.key] ?? 0) + piece.seconds;
    byDay.set(piece.day, day);
  }
  const days = [...byDay.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([day, seconds]) => ({ day, seconds: Object.fromEntries(Object.entries(seconds).map(([key, value]) => [key, Math.round(value)])) }));
  return { days, sources };
}

export type AppMilestoneStore = {
  readonly version: 1;
  /** Days still summarised again on each check (classification fixes and exclusions can change them). */
  readonly recent: Readonly<Record<string, Readonly<Record<string, number>>>>;
  /** Everything up to settledThroughDay, added up per app or site. */
  readonly settled: Readonly<Record<string, number>>;
  readonly settledThroughDay: string | null;
  /** The last day summarised at all; the next check starts after it. */
  readonly throughDay: string | null;
  /** The settled day each step was first reached, per app or site. */
  readonly reached: Readonly<Record<string, Readonly<Partial<Record<AppMilestoneHours, string>>>>>;
  readonly sources: Readonly<Record<string, AppSourceRef>>;
  /** Steps already shown in a card, as "key@hours". */
  readonly announced: readonly string[];
  /** True until the steps the first check found have been shown together. */
  readonly firstLookPending: boolean;
};

export const EMPTY_APP_MILESTONE_STORE: AppMilestoneStore = {
  version: 1,
  recent: {},
  settled: {},
  settledThroughDay: null,
  throughDay: null,
  reached: {},
  sources: {},
  announced: [],
  firstLookPending: true,
};

/** The days to summarise next, ending with yesterday: a full year the first time, then what is new plus the refresh window. */
export function nextAppMilestoneRange(store: AppMilestoneStore, yesterday: string): { startDay: string; endDay: string } | null {
  const earliest = shiftIsoDate(yesterday, -(ACHIEVEMENT_BACKFILL_DAYS - 1));
  if (store.throughDay === null) return { startDay: earliest, endDay: yesterday };
  if (store.throughDay >= yesterday) return null;
  const refreshFrom = shiftIsoDate(yesterday, -(ACHIEVEMENT_REFRESH_DAYS - 1));
  const afterLast = shiftIsoDate(store.throughDay, 1);
  const startDay = afterLast < refreshFrom ? afterLast : refreshFrom;
  const fromSettled = store.settledThroughDay ? shiftIsoDate(store.settledThroughDay, 1) : earliest;
  const from = startDay < fromSettled ? fromSettled : startDay;
  return { startDay: from < earliest ? earliest : from, endDay: yesterday };
}

function addReached(
  reached: Record<string, Partial<Record<AppMilestoneHours, string>>>,
  key: string,
  before: number,
  after: number,
  day: string,
): void {
  for (const hours of APP_MILESTONE_HOURS) {
    if (before < hours * HOUR && after >= hours * HOUR) reached[key] = { ...reached[key], [hours]: day };
  }
}

/**
 * Take in freshly summarised days. Days in the range replace what was kept for
 * them; days older than the refresh window settle into the running totals, in
 * order, so each step keeps the day it was first reached.
 */
export function mergeAppDayTotals(
  store: AppMilestoneStore,
  summary: { readonly days: readonly AppDayTotals[]; readonly sources: Readonly<Record<string, AppSourceRef>> },
  range: { readonly startDay: string; readonly endDay: string },
): AppMilestoneStore {
  const recent: Record<string, Readonly<Record<string, number>>> = {};
  for (const [day, seconds] of Object.entries(store.recent)) {
    if (day < range.startDay || day > range.endDay) recent[day] = seconds;
  }
  for (const entry of summary.days) {
    if (entry.day >= range.startDay && entry.day <= range.endDay && (!store.settledThroughDay || entry.day > store.settledThroughDay)) recent[entry.day] = entry.seconds;
  }
  const settleBefore = shiftIsoDate(range.endDay, -(ACHIEVEMENT_REFRESH_DAYS - 1));
  const settled: Record<string, number> = { ...store.settled };
  const reached: Record<string, Partial<Record<AppMilestoneHours, string>>> = { ...store.reached };
  let settledThroughDay = store.settledThroughDay;
  for (const day of Object.keys(recent).sort()) {
    if (day >= settleBefore) break;
    for (const [key, seconds] of Object.entries(recent[day])) {
      const before = settled[key] ?? 0;
      settled[key] = before + seconds;
      addReached(reached, key, before, settled[key], day);
    }
    delete recent[day];
    settledThroughDay = day;
  }
  if (!settledThroughDay || settledThroughDay < shiftIsoDate(settleBefore, -1)) {
    // Nothing older is waiting: everything before the refresh window is settled even on days with no records.
    const lastSettled = shiftIsoDate(settleBefore, -1);
    if (range.startDay <= lastSettled) settledThroughDay = lastSettled;
  }
  const next: AppMilestoneStore = {
    version: 1,
    recent,
    settled,
    settledThroughDay,
    throughDay: !store.throughDay || range.endDay > store.throughDay ? range.endDay : store.throughDay,
    reached,
    sources: { ...store.sources, ...summary.sources },
    announced: store.announced,
    firstLookPending: store.firstLookPending,
  };
  // The first check looks back over past records: what it finds is shown together once; finding nothing, later steps arrive one by one.
  if (store.throughDay === null) return { ...next, firstLookPending: store.firstLookPending && evaluateAppMilestones(next).some((item) => item.tier !== null) };
  return next;
}

/** One app's newest step not shown yet. */
export type AppStepArrival = { readonly item: AppMilestoneItem; readonly hours: AppMilestoneHours };

function stepKey(key: string, hours: AppMilestoneHours): string {
  return key + "@" + hours;
}

/** Each app's highest step not shown in a card yet, most focus first. */
export function unannouncedAppSteps(items: readonly AppMilestoneItem[], store: Pick<AppMilestoneStore, "announced">): AppStepArrival[] {
  const seen = new Set(store.announced);
  return items.flatMap((item) => {
    const fresh = item.reached.filter((step) => !seen.has(stepKey(item.source.key, step.hours)));
    const top = fresh[fresh.length - 1];
    return top ? [{ item, hours: top.hours }] : [];
  });
}

/** Record every step these apps have reached as shown, so a lower one never arrives after a higher one. */
export function markAppStepsAnnounced(store: AppMilestoneStore, items: readonly AppMilestoneItem[], keys: readonly string[]): AppMilestoneStore {
  const announced = new Set(store.announced);
  for (const item of items) {
    if (!keys.includes(item.source.key)) continue;
    for (const step of item.reached) announced.add(stepKey(item.source.key, step.hours));
  }
  return { ...store, announced: [...announced].sort(), firstLookPending: false };
}

/** Deleted history takes the totals with it; what was already shown stays shown, as for achievements. */
export function forgetAppMilestoneHistory(store: AppMilestoneStore): AppMilestoneStore {
  return { ...EMPTY_APP_MILESTONE_STORE, announced: store.announced, firstLookPending: false };
}

/** One app or site with its focus and the steps it has reached. */
export type AppMilestoneItem = {
  readonly source: AppSourceRef;
  readonly totalSeconds: number;
  /** The highest step reached, or null below the first. */
  readonly tier: AppMilestoneHours | null;
  /** Each step reached, lowest first, with the day it was reached when known. */
  readonly reached: readonly { readonly hours: AppMilestoneHours; readonly day: string | null }[];
  /** The next step, or null past the last. */
  readonly next: AppMilestoneHours | null;
  /** How far from the step reached to the next one, 0–1. */
  readonly share: number;
};

/** Every app or site with recorded time, most time first. */
export function evaluateAppMilestones(store: AppMilestoneStore): AppMilestoneItem[] {
  const totals: Record<string, number> = { ...store.settled };
  const reached: Record<string, Partial<Record<AppMilestoneHours, string>>> = { ...store.reached };
  for (const day of Object.keys(store.recent).sort()) {
    for (const [key, seconds] of Object.entries(store.recent[day])) {
      const before = totals[key] ?? 0;
      totals[key] = before + seconds;
      addReached(reached, key, before, totals[key], day);
    }
  }
  return Object.entries(totals)
    .filter(([key, seconds]) => seconds > 0 && store.sources[key])
    .map(([key, totalSeconds]) => appMilestoneItem(store.sources[key], totalSeconds, reached[key] ?? {}))
    .sort((left, right) => right.totalSeconds - left.totalSeconds || left.source.label.localeCompare(right.source.label));
}

export function appMilestoneItem(
  source: AppSourceRef,
  totalSeconds: number,
  reachedDays: Readonly<Partial<Record<AppMilestoneHours, string>>> = {},
): AppMilestoneItem {
  const reached = APP_MILESTONE_HOURS.filter((hours) => totalSeconds >= hours * HOUR).map((hours) => ({ hours, day: reachedDays[hours] ?? null }));
  const tier = reached.length > 0 ? reached[reached.length - 1].hours : null;
  const next = APP_MILESTONE_HOURS.find((hours) => totalSeconds < hours * HOUR) ?? null;
  const from = (tier ?? 0) * HOUR;
  const share = next ? Math.max(0, Math.min(1, (totalSeconds - from) / (next * HOUR - from))) : 1;
  return { source, totalSeconds, tier, reached, next, share };
}

export function readAppMilestoneStore(storage: Storage | null = safeLocalStorage()): AppMilestoneStore {
  if (!storage) return EMPTY_APP_MILESTONE_STORE;
  try {
    const raw = storage.getItem(APP_MILESTONE_STORE_KEY);
    return raw ? parseAppMilestoneStore(JSON.parse(raw)) : EMPTY_APP_MILESTONE_STORE;
  } catch {
    return EMPTY_APP_MILESTONE_STORE;
  }
}

export function writeAppMilestoneStore(store: AppMilestoneStore, storage: Storage | null = safeLocalStorage()): void {
  if (!storage) return;
  try {
    storage.setItem(APP_MILESTONE_STORE_KEY, JSON.stringify(store));
  } catch {
    // The in-memory store still serves this session.
  }
}

function isIsoDay(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(value);
}

function secondsTable(value: unknown): Record<string, number> {
  const table: Record<string, number> = {};
  if (!value || typeof value !== "object") return table;
  for (const [key, seconds] of Object.entries(value as Record<string, unknown>)) {
    if (typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0) table[key] = seconds;
  }
  return table;
}

function parseSource(key: string, value: unknown): AppSourceRef | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (typeof record.label !== "string" || typeof record.appName !== "string") return null;
  return {
    key,
    label: record.label,
    appName: record.appName,
    bundleId: typeof record.bundleId === "string" ? record.bundleId : null,
    domain: typeof record.domain === "string" ? record.domain : null,
  };
}

export function parseAppMilestoneStore(value: unknown): AppMilestoneStore {
  if (!value || typeof value !== "object") return EMPTY_APP_MILESTONE_STORE;
  const record = value as Record<string, unknown>;
  if (record.version !== 1) return EMPTY_APP_MILESTONE_STORE;
  const recent: Record<string, Record<string, number>> = {};
  if (record.recent && typeof record.recent === "object") {
    for (const [day, entry] of Object.entries(record.recent as Record<string, unknown>)) if (isIsoDay(day)) recent[day] = secondsTable(entry);
  }
  const reached: Record<string, Partial<Record<AppMilestoneHours, string>>> = {};
  if (record.reached && typeof record.reached === "object") {
    for (const [key, entry] of Object.entries(record.reached as Record<string, unknown>)) {
      if (!entry || typeof entry !== "object") continue;
      const steps: Partial<Record<AppMilestoneHours, string>> = {};
      for (const hours of APP_MILESTONE_HOURS) {
        const day = (entry as Record<string, unknown>)[hours];
        if (isIsoDay(day)) steps[hours] = day;
      }
      reached[key] = steps;
    }
  }
  const sources: Record<string, AppSourceRef> = {};
  if (record.sources && typeof record.sources === "object") {
    for (const [key, entry] of Object.entries(record.sources as Record<string, unknown>)) {
      const source = parseSource(key, entry);
      if (source) sources[key] = source;
    }
  }
  return {
    version: 1,
    recent,
    settled: secondsTable(record.settled),
    settledThroughDay: isIsoDay(record.settledThroughDay) ? record.settledThroughDay : null,
    throughDay: isIsoDay(record.throughDay) ? record.throughDay : null,
    reached,
    sources,
    announced: Array.isArray(record.announced) ? record.announced.filter((entry): entry is string => typeof entry === "string" && /@\d+$/u.test(entry)) : [],
    firstLookPending: record.firstLookPending !== false,
  };
}

function safeLocalStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}
