import { useEffect, useState } from "react";
import type { FriendsClient } from "./friendsService";
import { fetchFriendRequests, fetchFriendsWeek } from "./friendsService";

/** none: nothing to open Friends for. asked: a request waits. friend: has at least one friend. */
export type FriendsInvitedState = "none" | "asked" | "friend";

export type FriendsInvitedOptions = {
  /** Signed in with a full account and the cloud reachable. */
  readonly enabled: boolean;
  readonly accountId: string | null;
  /** Friends is on screen; the answer is read again when it opens and closes. */
  readonly isFriendsOpen: boolean;
  readonly client?: FriendsClient | null;
};

const CHECK_INTERVAL_MS = 3 * 60 * 60 * 1000;
const RETRY_INTERVAL_MS = 60 * 1000;
const STORAGE_KEY = "drifty.friends.invited";

type Known = { readonly accountId: string; readonly state: FriendsInvitedState };

/** The last answer, so Friends is in the sidebar from the first frame of the next launch. */
function readKnown(accountId: string | null): Known | null {
  if (!accountId) return null;
  try {
    const [storedAccount, state] = (window.localStorage.getItem(STORAGE_KEY) ?? "").split("|");
    return storedAccount === accountId && (state === "asked" || state === "friend") ? { accountId, state } : null;
  } catch {
    return null;
  }
}

function writeKnown(known: Known): void {
  try {
    if (known.state === "none") window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, known.accountId + "|" + known.state);
  } catch {
    // Storage may be unavailable; the next launch asks the server first.
  }
}

/**
 * Opens the Friends beta for someone a friend asked, without Dev mode: their
 * request would otherwise wait on a page they cannot see. Only reads; no focus
 * total is sent for this.
 */
export function useFriendsInvited({ enabled, accountId, isFriendsOpen, client }: FriendsInvitedOptions): FriendsInvitedState {
  const [known, setKnown] = useState<Known | null>(() => readKnown(accountId));

  useEffect(() => {
    if (!enabled || !accountId) return;
    let cancelled = false;
    let timer: number | undefined;
    const check = () => {
      void Promise.all([fetchFriendsWeek(client), fetchFriendRequests(client)]).then(([friends, requests]) => {
        // A failed read keeps the last answer, so a network error never hides the page.
        if (cancelled) return;
        const isRead = friends.ok && requests.ok;
        timer = window.setTimeout(check, isRead ? CHECK_INTERVAL_MS : RETRY_INTERVAL_MS);
        if (!isRead) return;
        const state = friends.data.length > 0 ? "friend" : requests.data.some((entry) => entry.direction === "incoming") ? "asked" : "none";
        // Declining the only request must not close the page under the person.
        if (state === "none" && isFriendsOpen) return;
        const next = { accountId, state } as const;
        writeKnown(next);
        setKnown(next);
      });
    };
    check();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [accountId, client, enabled, isFriendsOpen]);

  if (!accountId) return "none";
  const current = known?.accountId === accountId ? known : readKnown(accountId);
  return current?.state ?? "none";
}
