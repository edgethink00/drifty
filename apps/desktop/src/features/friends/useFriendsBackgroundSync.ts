import { useCallback, useEffect, useRef, useState } from "react";
import { FRIEND_STREAK_DAY_SECONDS } from "./friendsModel";
import type { FriendsClient } from "./friendsService";
import { fetchFriendCheers, fetchFriendRequests, publishFriendFocusWeek } from "./friendsService";

/**
 * Friends beta work that runs while the app is open, whether or not Friends is:
 * publish today's focus total so friends' lists and streaks stay current, and
 * raise one in-app dot a day when requests or new emoji are waiting. Nothing
 * here notifies outside the app.
 */
export type FriendsBackgroundSyncOptions = {
  /** Friends open to this person, a full account signed in and the cloud reachable. */
  readonly enabled: boolean;
  readonly day: string;
  /** Today's focus total from local records; null while it cannot be vouched for or must not be sent. */
  readonly focusSecondsToday: number | null;
  readonly displayName: string | null;
  readonly client?: FriendsClient | null;
  readonly now?: () => number;
};

export type FriendsBackgroundSync = {
  /** Requests or new emoji are waiting and the person has not looked today. */
  readonly attention: boolean;
  /** Called when Friends opens; returns when the person last looked before now. */
  readonly markSeen: () => number | null;
};

const PUBLISH_INTERVAL_MS = 15 * 60 * 1000;
const NO_FRIENDS_RETRY_MS = 60 * 60 * 1000;
const ATTENTION_INTERVAL_MS = 3 * 60 * 60 * 1000;
const SEEN_AT_KEY = "drifty.friends.seenAt";
const SEEN_DAY_KEY = "drifty.friends.seenDay";

export function friendsLocalTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage may be unavailable; the dot then returns next launch.
  }
}

export function readFriendsSeenAt(): number | null {
  const value = Number(readStorage(SEEN_AT_KEY));
  return Number.isFinite(value) && value > 0 ? value : null;
}

export function useFriendsBackgroundSync(options: FriendsBackgroundSyncOptions): FriendsBackgroundSync {
  const { enabled, day, focusSecondsToday, displayName, client } = options;
  const now = options.now ?? Date.now;
  const nowRef = useRef(now);
  nowRef.current = now;
  const published = useRef<{ day: string; seconds: number; at: number; counts: boolean } | null>(null);
  const noFriendsUntil = useRef(0);
  const inFlight = useRef(false);
  const [attention, setAttention] = useState(false);
  const [seenDay, setSeenDay] = useState<string | null>(() => readStorage(SEEN_DAY_KEY));

  useEffect(() => {
    if (!enabled || focusSecondsToday === null || inFlight.current) return;
    const current = nowRef.current();
    const seconds = Math.max(0, Math.round(focusSecondsToday));
    // Reaching the hour a shared streak needs is published at once.
    const counts = seconds >= FRIEND_STREAK_DAY_SECONDS;
    const previous = published.current;
    const stepped = !previous || previous.day !== day || (counts && !previous.counts);
    if (!stepped && current < noFriendsUntil.current) return;
    const moved = previous !== null && previous.day === day && Math.abs(seconds - previous.seconds) >= 60;
    if (!stepped && !(moved && current - previous.at >= PUBLISH_INTERVAL_MS)) return;
    inFlight.current = true;
    published.current = { day, seconds, at: current, counts };
    void publishFriendFocusWeek([{ day, focusSeconds: seconds }], day, friendsLocalTimezone(), displayName, client, true)
      .then((kept) => {
        noFriendsUntil.current = kept ? 0 : nowRef.current() + NO_FRIENDS_RETRY_MS;
      })
      .finally(() => {
        inFlight.current = false;
      });
  }, [client, day, displayName, enabled, focusSecondsToday]);

  useEffect(() => {
    if (!enabled) {
      setAttention(false);
      return;
    }
    let cancelled = false;
    const check = () => {
      void Promise.all([fetchFriendRequests(client), fetchFriendCheers(day, client)]).then(([requests, cheers]) => {
        if (cancelled) return;
        const asked = requests.ok && requests.data.some((entry) => entry.direction === "incoming");
        const cheered = cheers.ok && (cheers.data.latestOwnAt ?? 0) > (readFriendsSeenAt() ?? 0);
        setAttention(asked || cheered);
      });
    };
    check();
    const timer = window.setInterval(check, ATTENTION_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [client, day, enabled]);

  const markSeen = useCallback((): number | null => {
    const before = readFriendsSeenAt();
    writeStorage(SEEN_AT_KEY, String(nowRef.current()));
    writeStorage(SEEN_DAY_KEY, day);
    setSeenDay(day);
    setAttention(false);
    return before;
  }, [day]);

  return { attention: enabled && attention && seenDay !== day, markSeen };
}
