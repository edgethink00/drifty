import { shouldUsePreviewData } from "../../lib/api/previewData";

/**
 * Flow C's friend link. drifty.so/f/<code> offers "Open in Drifty", which
 * opens drifty://friend?code=<code>; the app then shows whose link it is and
 * waits for one press before the two become friends. The code names a link,
 * never a person, so a link that spread can be replaced.
 */
export const FRIEND_LINK_DEEP_LINK_EVENT = "drifty:friend-link";

/** Six to twelve characters from an alphabet without 0, O, 1 and I. */
const FRIEND_LINK_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{6,12}$/u;

export function normalizeFriendLinkCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase().replace(/[\s-]+/gu, "");
  return FRIEND_LINK_CODE_PATTERN.test(code) ? code : null;
}

export function parseFriendLinkDeepLink(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch (error) {
    if (error instanceof TypeError) return null;
    throw error;
  }
  if (url.protocol !== "drifty:" || url.hostname !== "friend") return null;
  return normalizeFriendLinkCode(url.searchParams.get("code"));
}

export function dispatchFriendLinkDeepLink(value: string): boolean {
  const code = parseFriendLinkDeepLink(value);
  if (!code) return false;
  window.dispatchEvent(new CustomEvent(FRIEND_LINK_DEEP_LINK_EVENT, { detail: { code } }));
  return true;
}

export function readFriendLinkCodeFromEvent(event: Event): string | null {
  if (!(event instanceof CustomEvent)) return null;
  const detail: unknown = event.detail;
  if (typeof detail !== "object" || detail === null) return null;
  return normalizeFriendLinkCode((detail as { readonly code?: unknown }).code);
}

/** Browser preview only: `&friendLink=7K2PQ9` stands in for the app being opened by that link. */
export function readPreviewFriendLink(search: string = typeof window === "undefined" ? "" : window.location.search): string | null {
  if (!shouldUsePreviewData()) return null;
  return normalizeFriendLinkCode(new URLSearchParams(search).get("friendLink"));
}
