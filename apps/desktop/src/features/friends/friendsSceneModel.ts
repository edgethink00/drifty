import type { PetModeCoat, PetModePresetCoat } from "../pet-mode/petModeCoats";
import type { FriendNewsItem, FriendsPeriod } from "./friendsModel";

/** Coats that read on both themes and stay apart from one another. */
export const FRIEND_COATS: readonly PetModePresetCoat[] = ["honey", "mist", "plum", "ginger", "eucalyptus", "lavender", "grey", "cocoa", "denim", "clay", "matcha", "taupe"];

/**
 * A coat for each friend. It follows the friendship, not the order of the
 * list, so nobody changes colour when the totals move; no two friends share
 * one until every coat is taken.
 */
export function assignFriendCoats(ids: readonly string[], selfCoat: PetModeCoat): Map<string, PetModeCoat> {
  const pool = FRIEND_COATS.filter((coat) => coat !== selfCoat);
  const used = new Set<PetModeCoat>();
  const coats = new Map<string, PetModeCoat>();
  for (const id of [...ids].sort()) {
    if (used.size === pool.length) used.clear();
    let index = [...id].reduce((hash, char) => (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0, 7) % pool.length;
    while (used.has(pool[index]!)) index = (index + 1) % pool.length;
    used.add(pool[index]!);
    coats.set(id, pool[index]!);
  }
  return coats;
}

/**
 * The newest news about each person inside the chosen period, keyed by friend
 * id and "self". First place is left out: the tallest post already says it.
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

/** A post's share of the tallest one, from 0 to 1. Any focus at all lifts the cat a little. */
export function towerHeight(seconds: number, topSeconds: number): number {
  if (seconds < 60 || topSeconds <= 0) return 0;
  return Math.max(0.05, Math.min(1, seconds / topSeconds));
}

const UNIT_SECONDS = [300, 600, 900, 1800, 3600, 7200, 18000, 36000, 72000] as const;

/**
 * Countable pieces, a book or a lit window, for one total. Everyone on the
 * page shares one unit, the smallest that keeps the tallest within `most`.
 */
export function sceneUnits(seconds: number, topSeconds: number, most: number): { readonly count: number; readonly topCount: number; readonly unit: number } {
  const unit = UNIT_SECONDS.find((value) => topSeconds / value <= most) ?? Math.ceil(topSeconds / most);
  const pieces = (value: number) => (value < 60 ? 0 : Math.max(1, Math.round(value / unit)));
  return { count: pieces(seconds), topCount: pieces(topSeconds), unit };
}

/** Where the sitting cat's back is cut to make it longer. */
const LONG_CUT_X = 66;

/** The sitting cat with everything ahead of its back moved forward, so only the back grows. */
export function stretchSitPath(path: string, by: number): string {
  return path.replace(/([MC])([^MCZ]+)/gu, (_whole, command: string, body: string) => {
    const numbers = (body.match(/-?\d+(?:\.\d+)?/gu) ?? []).map(Number);
    return command + numbers.map((value, index) => (index % 2 === 0 && value > LONG_CUT_X ? Number((value + by).toFixed(2)) : value)).join(" ");
  });
}

/** Colours a thing scene has for friends, and the five shapes they come in. */
const THING_KINDS = 10;
const THING_SHAPES = 5;
/** The viewer's own shape, so no friend's house looks like it until shapes run out. */
export const SELF_THING_KIND = 1;

/**
 * A colour and shape for each friend, by the friendship rather than the list
 * order. Shapes repeat only once all are used, colours only past ten friends.
 */
export function assignThingKinds(ids: readonly string[]): ReadonlyMap<string, number> {
  const kinds = new Map<string, number>();
  const shapes = new Set([SELF_THING_KIND]);
  const taken = new Set<number>();
  for (const id of [...ids].sort()) {
    if (shapes.size === THING_SHAPES) shapes.clear();
    if (taken.size === THING_KINDS) taken.clear();
    let start = 0;
    for (const letter of id) start = (start * 31 + (letter.codePointAt(0) ?? 0)) % 9973;
    const order = Array.from({ length: THING_KINDS }, (_, step) => (start + step) % THING_KINDS);
    const kind = order.find((slot) => !taken.has(slot) && !shapes.has(slot % THING_SHAPES)) ?? order.find((slot) => !taken.has(slot)) ?? order[0];
    kinds.set(id, kind);
    taken.add(kind);
    shapes.add(kind % THING_SHAPES);
  }
  return kinds;
}
