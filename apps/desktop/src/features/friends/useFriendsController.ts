import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DisplayLanguage } from "../localization/languageCatalog";
import type { FriendEntry, FriendWeekDay } from "./friendsModel";
import { normalizeFriendCode } from "./friendsModel";
import type { FriendsPreviewScenario } from "./friendsPreview";
import { previewAddedFriend, previewFriendsBoard, previewSuggestionFriend } from "./friendsPreview";
import type { AddFriendResult, FriendSuggestion, FriendsClient } from "./friendsService";
import {
  acceptFriendSuggestion,
  addFriendByCode,
  dismissFriendSuggestion,
  fetchFriendSuggestions,
  fetchFriendsWeek,
  publishFriendFocusWeek,
  removeFriend,
} from "./friendsService";

export type FriendsStatus = "signed-out" | "unavailable" | "loading" | "ready" | "error";

export type FriendsController = {
  readonly status: FriendsStatus;
  readonly friends: readonly FriendEntry[];
  readonly suggestions: readonly FriendSuggestion[];
  /** In the preview, the invented week that stands in for local records. */
  readonly previewSelf: { readonly displayName: string; readonly days: readonly FriendWeekDay[] } | null;
  readonly reload: () => void;
  readonly addByCode: (input: string) => Promise<AddFriendResult | { readonly kind: "invalid" }>;
  readonly acceptSuggestion: (id: string) => Promise<AddFriendResult>;
  readonly dismissSuggestion: (id: string) => Promise<boolean>;
  readonly remove: (friendId: string) => Promise<boolean>;
};

export type FriendsControllerOptions = {
  readonly enabled: boolean;
  readonly isSignedIn: boolean;
  readonly previewScenario: FriendsPreviewScenario | null;
  readonly windowEndDay: string;
  readonly language: DisplayLanguage;
  /** The signed-in person's own week from local records; published while the page is open. */
  readonly selfDays: readonly FriendWeekDay[] | null;
  /** The name friends see, the same one the leaderboard uses. */
  readonly selfDisplayName: string | null;
  readonly client?: FriendsClient | null;
};

/** Publish at most this often while the numbers keep moving. */
const PUBLISH_INTERVAL_MS = 15 * 60 * 1000;

function localTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export function useFriendsController(options: FriendsControllerOptions): FriendsController {
  const { enabled, isSignedIn, previewScenario, windowEndDay, language, selfDays, selfDisplayName, client } = options;
  const preview = previewScenario !== null;
  const previewBoard = useMemo(
    () => (previewScenario ? previewFriendsBoard(previewScenario, windowEndDay, language) : null),
    [language, previewScenario, windowEndDay],
  );
  const [status, setStatus] = useState<FriendsStatus>(preview ? "ready" : isSignedIn ? "loading" : "signed-out");
  const [friends, setFriends] = useState<readonly FriendEntry[]>(previewBoard?.friends ?? []);
  const [suggestions, setSuggestions] = useState<readonly FriendSuggestion[]>(previewBoard?.suggestions ?? []);
  const [reloadKey, setReloadKey] = useState(0);
  const lastPublish = useRef<{ readonly signature: string; readonly at: number; readonly friendCount: number } | null>(null);

  useEffect(() => {
    if (!previewBoard) return;
    setFriends(previewBoard.friends);
    setSuggestions(previewBoard.suggestions);
    setStatus("ready");
  }, [previewBoard]);

  useEffect(() => {
    if (preview || !enabled) return;
    if (!isSignedIn) {
      setStatus("signed-out");
      setFriends([]);
      setSuggestions([]);
      return;
    }
    let cancelled = false;
    setStatus((current) => (current === "ready" ? current : "loading"));
    void Promise.all([fetchFriendsWeek(client), fetchFriendSuggestions(client)]).then(([week, pending]) => {
      if (cancelled) return;
      if (!week.ok) {
        setStatus(week.reason === "unavailable" ? "unavailable" : week.reason === "sign_in_required" ? "signed-out" : "error");
        return;
      }
      setFriends(week.data);
      setSuggestions(pending.ok ? pending.data : []);
      setStatus("ready");
    });
    return () => {
      cancelled = true;
    };
  }, [client, enabled, isSignedIn, preview, reloadKey]);

  // Friends see the week the person last published; publish while the page is
  // open, and again as soon as the friend list changes (the server keeps a
  // week only while its owner has a friend).
  const friendCount = friends.length;
  useEffect(() => {
    if (preview || !enabled || !isSignedIn || status !== "ready" || !selfDays || friendCount === 0) return;
    const signature = windowEndDay + "|" + (selfDisplayName ?? "") + "|" + selfDays.map((day) => day.day + "=" + Math.round(day.focusSeconds / 60)).join(",");
    const previous = lastPublish.current;
    const now = Date.now();
    const friendsChanged = previous !== null && previous.friendCount !== friendCount;
    if (previous && !friendsChanged && (previous.signature === signature || now - previous.at < PUBLISH_INTERVAL_MS)) return;
    lastPublish.current = { signature, at: now, friendCount };
    void publishFriendFocusWeek(selfDays, windowEndDay, localTimezone(), selfDisplayName, client);
  }, [client, enabled, friendCount, isSignedIn, preview, selfDays, selfDisplayName, status, windowEndDay]);

  const reload = useCallback(() => setReloadKey((key) => key + 1), []);

  const addByCode = useCallback(async (input: string): Promise<AddFriendResult | { readonly kind: "invalid" }> => {
    const code = normalizeFriendCode(input);
    if (!code) return { kind: "invalid" };
    if (preview) {
      if (code.includes("MISSING")) return { kind: "done", status: "not_found", friendId: null, displayName: null };
      const added = previewAddedFriend(windowEndDay, language);
      const already = friends.some((entry) => entry.id === added.id);
      if (!already) setFriends((current) => [...current, added]);
      return { kind: "done", status: already ? "already_friends" : "added", friendId: added.id, displayName: added.displayName };
    }
    const result = await addFriendByCode(code, client);
    if (result.kind === "done" && result.status === "added") reload();
    return result;
  }, [client, friends, language, preview, reload, windowEndDay]);

  const acceptSuggestion = useCallback(async (id: string): Promise<AddFriendResult> => {
    if (preview) {
      const suggestion = suggestions.find((entry) => entry.id === id);
      setSuggestions((current) => current.filter((entry) => entry.id !== id));
      if (!suggestion) return { kind: "done", status: "not_found", friendId: null, displayName: null };
      const added = previewSuggestionFriend(suggestion, windowEndDay);
      setFriends((current) => [...current, added]);
      return { kind: "done", status: "added", friendId: added.id, displayName: added.displayName };
    }
    const result = await acceptFriendSuggestion(id, client);
    if (result.kind === "done") {
      setSuggestions((current) => current.filter((entry) => entry.id !== id));
      if (result.status === "added") reload();
    }
    return result;
  }, [client, preview, reload, suggestions, windowEndDay]);

  const dismissSuggestion = useCallback(async (id: string): Promise<boolean> => {
    const ok = preview ? true : await dismissFriendSuggestion(id, client);
    if (ok) setSuggestions((current) => current.filter((entry) => entry.id !== id));
    return ok;
  }, [client, preview]);

  const remove = useCallback(async (friendId: string): Promise<boolean> => {
    const ok = preview ? true : await removeFriend(friendId, client);
    if (ok) setFriends((current) => current.filter((entry) => entry.id !== friendId));
    return ok;
  }, [client, preview]);

  return {
    status: enabled || preview ? status : "unavailable",
    friends,
    suggestions,
    previewSelf: previewBoard ? { displayName: previewBoard.selfName, days: previewBoard.selfDays } : null,
    reload,
    addByCode,
    acceptSuggestion,
    dismissSuggestion,
    remove,
  };
}

