import { shouldUsePreviewData } from "../../lib/api/previewData";

/**
 * Add and invite flows still under review (2026-12-11). Only the browser
 * preview switches between them (`?driftyPreview=1&friends=review&addFlow=c`);
 * the app keeps flow A. Every flow makes the ID from the sign-in email and
 * adds friends by ID or email (owner decisions 2026-12-11).
 *
 *  a  the gift link invites; requests by ID or email can be turned off
 *  b  Discord-style: three request scopes and a warning on requests from
 *     people with no mutual friends
 *  c  one friend link for new and existing users, opened in the app
 */
export const FRIENDS_ADD_FLOWS = ["a", "b", "c"] as const;
export type FriendsAddFlow = (typeof FRIENDS_ADD_FLOWS)[number];

export function readFriendsAddFlow(search: string = typeof window === "undefined" ? "" : window.location.search): FriendsAddFlow {
  if (!shouldUsePreviewData()) return "a";
  const value = new URLSearchParams(search).get("addFlow")?.trim().toLowerCase() ?? "";
  return (FRIENDS_ADD_FLOWS as readonly string[]).includes(value) ? value as FriendsAddFlow : "a";
}

/** B: who may send a request to the person. */
export type FriendRequestScope = "everyone" | "friendsOfFriends" | "nobody";
export const FRIEND_REQUEST_SCOPES: readonly FriendRequestScope[] = ["everyone", "friendsOfFriends", "nobody"];

/** C: the shareable friend link. The page picks its language from the browser. */
export const FRIEND_LINK_ORIGIN = "https://drifty.so";
export function buildFriendLinkUrl(code: string): string {
  return FRIEND_LINK_ORIGIN + "/f/" + encodeURIComponent(code);
}

/**
 * The app shows desk, the tab cut to what it needs (see FriendsLayouts). The
 * earlier page, current, stays reachable in the browser preview
 * (`&layout=current`) for the before/after review and goes once that is settled.
 * The others, from tower to moments, are the structures under review (2026-12-27, see
 * FriendsScene), preview only.
 */
export const FRIENDS_LAYOUTS = ["desk", "tower", "cattower", "city", "books", "balloon", "long", "street", "peaks", "plants", "stack", "flowers", "candles", "balloons", "panels", "orbs", "bars", "ticks", "dots", "covers", "threads", "panes", "cells", "names", "moments", "current"] as const;
export type FriendsLayout = (typeof FRIENDS_LAYOUTS)[number];

export function readFriendsLayout(search: string = typeof window === "undefined" ? "" : window.location.search): FriendsLayout {
  if (!shouldUsePreviewData()) return "desk";
  const value = new URLSearchParams(search).get("layout")?.trim().toLowerCase() ?? "";
  return (FRIENDS_LAYOUTS as readonly string[]).includes(value) ? value as FriendsLayout : "desk";
}

