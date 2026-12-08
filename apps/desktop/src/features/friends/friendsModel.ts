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
  readonly avatarUrl: string | null;
  readonly days: readonly FriendWeekDay[];
  readonly isSelf: boolean;
  /** When the friend last published; null for the signed-in person. */
  readonly updatedAt: string | null;
};

export type FriendStanding = FriendEntry & {
  readonly rank: number;
  readonly totalSeconds: number;
  /** Friend total minus the signed-in person's total; null on the person's own row. */
  readonly diffFromSelfSeconds: number | null;
  readonly activeDays: number;
};

export type FriendGap =
  | { readonly kind: "friendAhead"; readonly seconds: number }
  | { readonly kind: "selfAhead"; readonly seconds: number }
  | { readonly kind: "tied" };

export const FRIEND_WEEK_DAYS = 7;
/** A published week older than this reads as last updated, not current. */
export const FRIEND_STALE_AFTER_MS = 36 * 60 * 60 * 1000;
/** Totals within a minute of each other read as even. */
const TIE_SECONDS = 60;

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

/**
 * Rank the signed-in person among friends by this week's focus. Equal totals
 * share a rank (1, 2, 2, 4); within a tie the person comes first, then names
 * in order, so the list does not reshuffle between loads.
 */
export function rankFriends(self: FriendEntry, friends: readonly FriendEntry[], windowEndDay: string, locale?: string): FriendStanding[] {
  const people = [self, ...friends.filter((friend) => !friend.isSelf)].map((entry) => {
    const days = alignFriendWeek(entry.days, windowEndDay);
    return { ...entry, days, totalSeconds: friendWeekTotal(days), activeDays: days.filter((day) => day.focusSeconds > 0).length };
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

/**
 * The friend worth comparing with first: the one just above the person, the
 * one to catch. A person in first place compares with the one just behind.
 */
export function defaultComparisonFriendId(standings: readonly FriendStanding[]): string | null {
  const selfIndex = standings.findIndex((entry) => entry.isSelf);
  if (selfIndex < 0) return standings[0]?.id ?? null;
  const above = standings[selfIndex - 1];
  if (above) return above.id;
  return standings[selfIndex + 1]?.id ?? null;
}

export function describeFriendGap(selfSeconds: number, friendSeconds: number): FriendGap {
  const difference = friendSeconds - selfSeconds;
  if (Math.abs(difference) < TIE_SECONDS) return { kind: "tied" };
  return difference > 0 ? { kind: "friendAhead", seconds: difference } : { kind: "selfAhead", seconds: -difference };
}

/**
 * A usual week from the last four weeks of local focus, for the "your usual
 * week" line. Needs at least 14 tracked days and one in the oldest of those
 * weeks, so someone new does not compare against a week they never had.
 */
export function usualWeekSeconds(series: readonly { readonly day: string; readonly focus: number }[] | null, windowEndDay: string): number | null {
  if (!series) return null;
  const start = shiftIsoDate(windowEndDay, -27);
  const oldestWeekEnd = shiftIsoDate(windowEndDay, -21);
  const window = series.filter((point) => point.day >= start && point.day <= windowEndDay);
  const tracked = window.filter((point) => trackedSeconds(point) > 0);
  if (tracked.length < 14 || !tracked.some((point) => point.day <= oldestWeekEnd)) return null;
  const total = window.reduce((sum, point) => sum + Math.max(0, point.focus), 0);
  return Math.round(total / 4);
}

function trackedSeconds(point: { readonly focus: number; readonly drift?: number; readonly neutral?: number }): number {
  return Math.max(0, point.focus) + Math.max(0, point.drift ?? 0) + Math.max(0, point.neutral ?? 0);
}

export function isFriendWeekStale(updatedAt: string | null, now: number = Date.now()): boolean {
  if (!updatedAt) return false;
  const time = Date.parse(updatedAt);
  return Number.isFinite(time) && now - time > FRIEND_STALE_AFTER_MS;
}

/**
 * Accept a pasted invite link (drifty.so/gift/#pass=CODE) or a bare code and
 * return the code in its canonical form, or null when nothing code-like is there.
 */
export function normalizeFriendCode(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const fromLink = /[#?&]pass=([^&#\s]+)/u.exec(trimmed)?.[1];
  let candidate = trimmed;
  if (fromLink) {
    try {
      candidate = decodeURIComponent(fromLink);
    } catch {
      candidate = fromLink;
    }
  }
  const code = candidate.replace(/\s+/gu, "").toUpperCase();
  return /^[A-Z0-9][A-Z0-9-]{3,63}$/u.test(code) ? code : null;
}

