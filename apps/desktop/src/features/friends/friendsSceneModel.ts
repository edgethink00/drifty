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
