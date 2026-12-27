import { shiftIsoDate } from "@drifty/domain";

/** One logical day of a friend's published week: a focus total and nothing else. */
export type FriendWeekDay = {
  readonly day: string;
  readonly focusSeconds: number;
};

/**
 * A person on the Friends board. Friends arrive from the server with their
 * published week; the signed-in person is built from local records so their
 * own row is never stale.
 */
export type FriendEntry = {
  /** Opaque public id for friends; "self" for the signed-in person. */
  readonly id: string;
  readonly displayName: string;
  /** The ID friends add each other by (without @); null until it is known. */
  readonly handle?: string | null;
  readonly avatarUrl: string | null;
  readonly days: readonly FriendWeekDay[];
  readonly isSelf: boolean;
  /** When the friend last published; null for the signed-in person. */
  readonly updatedAt: string | null;
  /** The signed-in person hides their own totals and news from this friend. */
  readonly hidesMyFocus?: boolean;
  /** The signed-in person does not see this friend's news. */
  readonly mutesNews?: boolean;
  /** Days in a row both reached an hour of focus, as the server last counted. */
  readonly streakDays?: number;
  /** Whether that count already includes today. */
  readonly streakToday?: boolean;
};

/** The board compares today alone or the seven days ending today. */
export type FriendsPeriod = "day" | "week";

export type FriendStanding = FriendEntry & {
  readonly rank: number;
  readonly totalSeconds: number;
  /** Friend total minus the signed-in person's total; null on the person's own row. */
  readonly diffFromSelfSeconds: number | null;
  readonly activeDays: number;
};

export const FRIEND_WEEK_DAYS = 7;
/** A published week older than this reads as last updated, not current. */
export const FRIEND_STALE_AFTER_MS = 36 * 60 * 60 * 1000;
/** A day counts toward a friend streak once both reach this much focus. */
export const FRIEND_STREAK_DAY_SECONDS = 60 * 60;

/** The seven logical days ending on windowEndDay, oldest first. */
export function friendWeekDays(windowEndDay: string): string[] {
  const days: string[] = [];
  for (let offset = FRIEND_WEEK_DAYS - 1; offset >= 0; offset -= 1) days.push(shiftIsoDate(windowEndDay, -offset));
  return days;
}

/**
 * Place a published week on the viewer's seven days. A day the friend did not
 * publish (their window ended earlier, or the day had no focus) counts as zero,
 * so every row compares the same dates.
 */
export function alignFriendWeek(days: readonly FriendWeekDay[], windowEndDay: string): FriendWeekDay[] {
  const byDay = new Map<string, number>();
  for (const entry of days) {
    if (!Number.isFinite(entry.focusSeconds) || entry.focusSeconds <= 0) continue;
    byDay.set(entry.day, (byDay.get(entry.day) ?? 0) + Math.round(entry.focusSeconds));
  }
  return friendWeekDays(windowEndDay).map((day) => ({ day, focusSeconds: byDay.get(day) ?? 0 }));
}

export function friendWeekTotal(days: readonly FriendWeekDay[]): number {
  return days.reduce((sum, entry) => sum + Math.max(0, entry.focusSeconds), 0);
}

/** Today is the last of the seven days. */
export function friendTodaySeconds(days: readonly FriendWeekDay[]): number {
  return Math.max(0, days[days.length - 1]?.focusSeconds ?? 0);
}

/**
 * Rank the signed-in person among friends by today's or this week's focus.
 * Equal totals share a rank (1, 2, 2, 4); within a tie the person comes first,
 * then names in order, so the list does not reshuffle between loads.
 */
export function rankFriends(self: FriendEntry, friends: readonly FriendEntry[], windowEndDay: string, locale?: string, period: FriendsPeriod = "week"): FriendStanding[] {
  const people = [self, ...friends.filter((friend) => !friend.isSelf)].map((entry) => {
    const days = alignFriendWeek(entry.days, windowEndDay);
    const totalSeconds = period === "day" ? friendTodaySeconds(days) : friendWeekTotal(days);
    return { ...entry, days, totalSeconds, activeDays: days.filter((day) => day.focusSeconds > 0).length };
  });
  const selfTotal = people[0]?.totalSeconds ?? 0;
  const collator = new Intl.Collator(locale);
  people.sort((a, b) => b.totalSeconds - a.totalSeconds
    || Number(b.isSelf) - Number(a.isSelf)
    || collator.compare(a.displayName, b.displayName));
  let rank = 0;
  let previousTotal: number | null = null;
  return people.map((person, index) => {
    if (previousTotal === null || person.totalSeconds !== previousTotal) rank = index + 1;
    previousTotal = person.totalSeconds;
    return { ...person, rank, diffFromSelfSeconds: person.isSelf ? null : person.totalSeconds - selfTotal };
  });
}

export function isFriendWeekStale(updatedAt: string | null, now: number = Date.now()): boolean {
  if (!updatedAt) return false;
  const time = Date.parse(updatedAt);
  return Number.isFinite(time) && now - time > FRIEND_STALE_AFTER_MS;
}

/** The five fixed reactions; a plain press sends the first. */
export const FRIEND_REACTIONS = ["clap", "fire", "muscle", "party", "heart"] as const;
export type FriendReaction = (typeof FRIEND_REACTIONS)[number];
export const FRIEND_REACTION_EMOJI: Readonly<Record<FriendReaction, string>> = {
  clap: "\u{1F44F}",
  fire: "\u{1F525}",
  muscle: "\u{1F4AA}",
  party: "\u{1F389}",
  heart: "\u{1FAF6}",
};

export function isFriendReaction(value: unknown): value is FriendReaction {
  return typeof value === "string" && (FRIEND_REACTIONS as readonly string[]).includes(value);
}

/**
 * News appears only at moments Drifty already celebrates: 3, 5 or 8 hours in
 * a day, a new longest focus run, 7 or 30 days in a row with a friend and
 * first place among friends over the week.
 */
export type FriendNewsKind = "daily_focus" | "focus_run" | "friend_streak" | "weekly_top";
export const FRIEND_NEWS_KINDS: readonly FriendNewsKind[] = ["daily_focus", "focus_run", "friend_streak", "weekly_top"];

export type FriendReactionCount = { readonly reaction: FriendReaction; readonly count: number };
export type FriendReactor = { readonly friendId: string | null; readonly name: string; readonly reaction: FriendReaction; readonly at: string | null };

export type FriendNewsItem = {
  readonly id: string;
  /** The friendship the item came through; null for the person's own news. */
  readonly friendId: string | null;
  readonly isMine: boolean;
  readonly displayName: string;
  readonly avatarUrl: string | null;
  readonly kind: FriendNewsKind;
  /** Hours for daily_focus, minutes for focus_run, days for friend_streak, people compared for weekly_top. */
  readonly value: number;
  /** For focus_run, the 7, 14 or 30 days the run beat. */
  readonly detail: number | null;
  readonly eventDate: string;
  readonly updatedAt: string;
  readonly myReaction: FriendReaction | null;
  readonly reactions: readonly FriendReactionCount[];
  /** Who reacted, on the person's own news only. */
  readonly reactors: readonly FriendReactor[] | null;
};

/**
 * Emoji on a person's focus itself (the plain list, under review): one from
 * each friend a day. The week shows what the seven days gathered.
 */
export type FriendCheer = {
  /** The person's own pick today. */
  readonly myReaction: FriendReaction | null;
  readonly day: readonly FriendReactionCount[];
  readonly week: readonly FriendReactionCount[];
};
export const NO_FRIEND_CHEER: FriendCheer = { myReaction: null, day: [], week: [] };

export function applyFriendCheer(cheer: FriendCheer, reaction: FriendReaction | null): FriendCheer {
  const change = (counts: readonly FriendReactionCount[]) => moveReaction(counts, cheer.myReaction, reaction);
  return { myReaction: reaction, day: change(cheer.day), week: change(cheer.week) };
}

/** Count a reaction change locally so the press answers at once. */
export function applyFriendReaction(item: FriendNewsItem, reaction: FriendReaction | null): FriendNewsItem {
  return { ...item, myReaction: reaction, reactions: moveReaction(item.reactions, item.myReaction, reaction) };
}

function moveReaction(before: readonly FriendReactionCount[], from: FriendReaction | null, to: FriendReaction | null): FriendReactionCount[] {
  const counts = new Map(before.map((entry) => [entry.reaction, entry.count]));
  if (from) counts.set(from, Math.max(0, (counts.get(from) ?? 0) - 1));
  if (to) counts.set(to, (counts.get(to) ?? 0) + 1);
  return FRIEND_REACTIONS
    .map((key) => ({ reaction: key, count: counts.get(key) ?? 0 }))
    .filter((entry) => entry.count > 0)
    .sort((a, b) => b.count - a.count || FRIEND_REACTIONS.indexOf(a.reaction) - FRIEND_REACTIONS.indexOf(b.reaction));
}

/**
 * Reactions to the person's own news since they last looked, bundled into one
 * line: counts by reaction and who sent them, newest first. Muted friends are
 * left out. Null when there is nothing new.
 */
export type FriendReactionDigest = {
  readonly total: number;
  readonly counts: readonly FriendReactionCount[];
  readonly names: readonly string[];
};

export function friendReactionDigest(news: readonly FriendNewsItem[], sinceMs: number | null, mutedFriendIds: ReadonlySet<string> = new Set()): FriendReactionDigest | null {
  const fresh: FriendReactor[] = [];
  for (const item of news) {
    if (!item.isMine || !item.reactors) continue;
    for (const reactor of item.reactors) {
      if (reactor.friendId && mutedFriendIds.has(reactor.friendId)) continue;
      const at = reactor.at ? Date.parse(reactor.at) : Number.NaN;
      if (sinceMs !== null && (!Number.isFinite(at) || at <= sinceMs)) continue;
      fresh.push(reactor);
    }
  }
  if (fresh.length === 0) return null;
  fresh.sort((a, b) => (Date.parse(b.at ?? "") || 0) - (Date.parse(a.at ?? "") || 0));
  const counts = new Map<FriendReaction, number>();
  const names: string[] = [];
  for (const reactor of fresh) {
    counts.set(reactor.reaction, (counts.get(reactor.reaction) ?? 0) + 1);
    if (!names.includes(reactor.name)) names.push(reactor.name);
  }
  return {
    total: fresh.length,
    counts: FRIEND_REACTIONS.filter((key) => counts.has(key)).map((key) => ({ reaction: key, count: counts.get(key) ?? 0 })),
    names,
  };
}

/**
 * A friend's ID as typed (`@Ari`, ` ari `, `＠ari`) in its stored form, or null
 * when it cannot be an ID: 3 to 20 lower-case letters, digits, periods or
 * underscores, starting and ending with a letter or digit, without "..".
 */
export function normalizeFriendHandle(input: string): string | null {
  const handle = input.trim().replace(/^[@\uFF20]+/u, "").toLowerCase();
  return /^[a-z0-9][a-z0-9._]{1,18}[a-z0-9]$/u.test(handle) && !handle.includes("..") ? handle : null;
}

const FRIEND_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;

/** An email as the server matches it: trimmed and lower case; null when it cannot be one. */
export function normalizeFriendEmail(input: string): string | null {
  const email = input.trim().replace(/\uFF20/gu, "@").toLowerCase();
  return email.length <= 320 && FRIEND_EMAIL_PATTERN.test(email) ? email : null;
}

/**
 * What Add friend was given: an ID (with or without a leading @) or an
 * email. An @ after the first character makes it an email.
 */
export type FriendTarget = { readonly kind: "handle"; readonly handle: string } | { readonly kind: "email"; readonly email: string };
export function parseFriendTarget(input: string): FriendTarget | null {
  const trimmed = input.trim().replace(/\uFF20/gu, "@");
  if (trimmed.slice(1).includes("@")) {
    const email = normalizeFriendEmail(trimmed);
    return email ? { kind: "email", email } : null;
  }
  const handle = normalizeFriendHandle(trimmed);
  return handle ? { kind: "handle", handle } : null;
}

/** How a sent request names its target: "@minji.k" or the email typed. */
export function friendTargetLabel(target: FriendTarget): string {
  return target.kind === "handle" ? "@" + target.handle : target.email;
}


/**
 * Each person's newest news in the chosen period, by friend id and "self" for
 * one's own. Leading the week is left out: the list already puts them first.
 */
export function latestNewsByPerson(news: readonly FriendNewsItem[], period: FriendsPeriod, windowEndDay: string): Map<string, FriendNewsItem> {
  const latest = new Map<string, FriendNewsItem>();
  for (const item of news) {
    if (item.kind === "weekly_top" || (period === "day" && item.eventDate !== windowEndDay)) continue;
    const key = item.isMine ? "self" : item.friendId;
    if (!key) continue;
    const current = latest.get(key);
    if (!current || Date.parse(item.updatedAt) > Date.parse(current.updatedAt)) latest.set(key, item);
  }
  return latest;
}
