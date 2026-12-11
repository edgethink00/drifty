import { shouldUsePreviewData } from "../../lib/api/previewData";

/**
 * Five ways to add and invite friends, built side by side for the owner's
 * review (2026-12-11). Only the browser preview switches between them
 * (`?driftyPreview=1&friends=review&addFlow=c`); the app keeps flow A, the
 * server contract that exists today, until one is chosen and the rest are
 * removed.
 *
 *  a  an automatic @ID from the display name; the gift link invites
 *  b  Discord-style: choose an @ID on first open, three request scopes, a
 *     warning on requests from people with no mutual friends
 *  c  one friend link for new and existing users; the @ID is optional
 *  d  name#tag: the profile name plus four digits
 *  e  email: a request to someone on Drifty, an invitation email otherwise
 */
export const FRIENDS_ADD_FLOWS = ["a", "b", "c", "d", "e"] as const;
export type FriendsAddFlow = (typeof FRIENDS_ADD_FLOWS)[number];

export function readFriendsAddFlow(search: string = typeof window === "undefined" ? "" : window.location.search): FriendsAddFlow {
  if (!shouldUsePreviewData()) return "a";
  const value = new URLSearchParams(search).get("addFlow")?.trim().toLowerCase() ?? "";
  return (FRIENDS_ADD_FLOWS as readonly string[]).includes(value) ? value as FriendsAddFlow : "a";
}

/** B: who may send a request to your ID. */
export type FriendRequestScope = "everyone" | "friendsOfFriends" | "nobody";
export const FRIEND_REQUEST_SCOPES: readonly FriendRequestScope[] = ["everyone", "friendsOfFriends", "nobody"];

/** How a request reached the person, shown on the request card. */
export type FriendRequestSource = "handle" | "tag" | "email" | "link";

/** B and C: an ID can change once in this many days. */
export const FRIEND_HANDLE_CHANGE_DAYS = 30;

const TAG_PATTERN = /^([^#\s][^#]{0,31})#(\d{4})$/u;

/** D: "민지#4821" splits into the profile name and its four digits. */
export function parseFriendTag(input: string): { readonly name: string; readonly tag: string } | null {
  const match = TAG_PATTERN.exec(input.trim().replace(/\s*#\s*/u, "#"));
  if (!match) return null;
  const name = (match[1] ?? "").trim();
  return name ? { name, tag: match[2] ?? "" } : null;
}

/** D compares names without case or surrounding space, the way people type them. */
export function sameFriendTag(a: string, b: string): boolean {
  const left = parseFriendTag(a);
  const right = parseFriendTag(b);
  return left !== null && right !== null && left.tag === right.tag && left.name.toLocaleLowerCase() === right.name.toLocaleLowerCase();
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/u;

/** E: a plausible address, lowercased; null otherwise. */
export function normalizeFriendEmail(input: string): string | null {
  const value = input.trim().toLowerCase();
  return value.length <= 254 && EMAIL_PATTERN.test(value) ? value : null;
}

/**
 * How a person's ID reads in a flow: "@ari" for A to C, "Ari#2048" for D,
 * nothing for E, whose addresses are never shown to other people.
 */
export function friendIdLabel(flow: FriendsAddFlow, handle: string | null | undefined): string | null {
  if (!handle || flow === "e") return null;
  return flow === "d" ? handle : "@" + handle;
}

/** C: the shareable friend link. The page picks its language from the browser. */
export const FRIEND_LINK_ORIGIN = "https://drifty.so";
export function buildFriendLinkUrl(code: string): string {
  return FRIEND_LINK_ORIGIN + "/f/" + encodeURIComponent(code);
}
