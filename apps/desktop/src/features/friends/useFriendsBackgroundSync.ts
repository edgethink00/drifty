import { useCallback, useEffect, useRef, useState } from "react";
import { friendReactionDigest, FRIEND_STREAK_DAY_SECONDS } from "./friendsModel";
import type { FriendsClient } from "./friendsService";
import { fetchFriendNews, fetchFriendRequests, fetchFriendsWeek, postFriendFocusRun, publishFriendFocusWeek } from "./friendsService";

/**
 * Friends beta work that runs while the app is open, whether or not Friends is:
 * publish today's focus total so friends' boards, streaks and news stay
 * current, post a new longest focus run when Drifty celebrates one, and raise
 * one in-app dot a day when requests or reactions are waiting. Nothing here
 * notifies outside the app.
 */
export type FriendsFocusRecordRun = { readonly day: string; readonly runSeconds: number; readonly recordDays: 7 | 14 | 30 };

export type FriendsBackgroundSyncOptions = {
  /** Dev-mode Friends beta on, a full account signed in and the cloud reachable. */
  readonly enabled: boolean;
  readonly day: string;
  /** Today's focus total from local records; null while it cannot be vouched for. */
  readonly focusSecondsToday: number | null;
  readonly displayName: string | null;
  readonly client?: FriendsClient | null;
  readonly now?: () => number;
};

export type FriendsBackgroundSync = {
  /** Requests or reactions are waiting and the person has not looked today. */
  readonly attention: boolean;
  /** Called when Friends opens; returns when the person last looked before now. */
  readonly markSeen: () => number | null;
  /** Called with the run in progress while it holds a 7, 14 or 30 day record. */
  readonly reportRecordRun: (run: FriendsFocusRecordRun) => void;
};

const PUBLISH_INTERVAL_MS = 15 * 60 * 1000;
const NO_FRIENDS_RETRY_MS = 60 * 60 * 1000;
const ATTENTION_INTERVAL_MS = 3 * 60 * 60 * 1000;
const RUN_REPOST_SECONDS = 10 * 60;
/** Crossing one of these publishes at once: the streak hour and the news hours. */
const PUBLISH_STEPS_SECONDS = [FRIEND_STREAK_DAY_SECONDS, 3 * 3600, 5 * 3600, 8 * 3600];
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

function stepOf(seconds: number): number {
  return PUBLISH_STEPS_SECONDS.filter((step) => seconds >= step).length;
}

export function useFriendsBackgroundSync(options: FriendsBackgroundSyncOptions): FriendsBackgroundSync {
  const { enabled, day, focusSecondsToday, displayName, client } = options;
  const now = options.now ?? Date.now;
  const nowRef = useRef(now);
  nowRef.current = now;
  const runTarget = useRef({ enabled, day, client });
  runTarget.current = { enabled, day, client };
  const published = useRef<{ day: string; seconds: number; at: number; step: number } | null>(null);
  const noFriendsUntil = useRef(0);
  const inFlight = useRef(false);
  const postedRun = useRef<{ day: string; seconds: number } | null>(null);
  const [attention, setAttention] = useState(false);
  const [seenDay, setSeenDay] = useState<string | null>(() => readStorage(SEEN_DAY_KEY));

  useEffect(() => {
    if (!enabled || focusSecondsToday === null || inFlight.current) return;
    const current = nowRef.current();
    const seconds = Math.max(0, Math.round(focusSecondsToday));
    const step = stepOf(seconds);
    const previous = published.current;
    const stepped = !previous || previous.day !== day || step > previous.step;
    if (!stepped && current < noFriendsUntil.current) return;
    const moved = previous !== null && previous.day === day && Math.abs(seconds - previous.seconds) >= 60;
    if (!stepped && !(moved && current - previous.at >= PUBLISH_INTERVAL_MS)) return;
    inFlight.current = true;
    published.current = { day, seconds, at: current, step };
    void publishFriendFocusWeek([{ day, focusSeconds: seconds }], day, friendsLocalTimezone(), displayName, client, true)
      .then((kept) => {
        noFriendsUntil.current = kept ? 0 : nowRef.current() + NO_FRIENDS_RETRY_MS;
      })
      .finally(() => {
        inFlight.current = false;
      });
  }, [client, day, displayName, enabled, focusSecondsToday]);

  // A record run keeps growing after it is celebrated; post it again every
  // ten more minutes so friends see the length it reached. No React state, so
  // the run's per-second ticks do not re-render the app.
  const reportRecordRun = useCallback((run: FriendsFocusRecordRun) => {
    const target = runTarget.current;
    if (!target.enabled || run.day !== target.day) return;
    const previous = postedRun.current;
    if (previous && previous.day === run.day && run.runSeconds < previous.seconds + RUN_REPOST_SECONDS) return;
    postedRun.current = { day: run.day, seconds: run.runSeconds };
    void postFriendFocusRun(run.day, Math.floor(run.runSeconds / 60), run.recordDays, target.client);
  }, []);

  useEffect(() => {
    if (!enabled) {
      setAttention(false);
      return;
    }
    let cancelled = false;
    const check = () => {
      void Promise.all([fetchFriendRequests(client), fetchFriendNews(client), fetchFriendsWeek(client)]).then(([requests, news, week]) => {
        if (cancelled) return;
        const incoming = requests.ok ? requests.data.filter((entry) => entry.direction === "incoming").length : 0;
        const muted = new Set(week.ok ? week.data.filter((entry) => entry.mutesNews).map((entry) => entry.id) : []);
        const digest = news.ok ? friendReactionDigest(news.data, readFriendsSeenAt(), muted) : null;
        setAttention(incoming > 0 || digest !== null);
      });
    };
    check();
    const timer = window.setInterval(check, ATTENTION_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [client, enabled]);

  const markSeen = useCallback((): number | null => {
    const before = readFriendsSeenAt();
    writeStorage(SEEN_AT_KEY, String(nowRef.current()));
    writeStorage(SEEN_DAY_KEY, day);
    setSeenDay(day);
    setAttention(false);
    return before;
  }, [day]);

  return { attention: enabled && attention && seenDay !== day, markSeen, reportRecordRun };
}
