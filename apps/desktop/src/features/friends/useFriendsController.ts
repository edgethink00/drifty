import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DisplayLanguage } from "../localization/languageCatalog";
import type { FriendEntry, FriendNewsItem, FriendReaction, FriendWeekDay } from "./friendsModel";
import { applyFriendReaction, normalizeFriendHandle } from "./friendsModel";
import type { FriendsPreviewScenario } from "./friendsPreview";
import { PREVIEW_TAKEN_HANDLES, previewFriendsBoard, previewNewFriend, previewSentRequest } from "./friendsPreview";
import type {
  AddFriendResult,
  FriendHandle,
  FriendPreferences,
  FriendRequest,
  FriendSuggestion,
  FriendsClient,
  RespondFriendResult,
  SetFriendHandleResult,
} from "./friendsService";
import {
  acceptFriendSuggestion,
  addFriendByHandle,
  dismissFriendSuggestion,
  ensureFriendHandle,
  fetchFriendNews,
  fetchFriendRequests,
  fetchFriendSuggestions,
  fetchFriendsWeek,
  publishFriendFocusWeek,
  reactToFriendNews,
  removeFriend,
  respondFriendRequest,
  setFriendHandle,
  setFriendPreferences,
  setFriendRequestsAllowed,
} from "./friendsService";
import { friendsLocalTimezone } from "./useFriendsBackgroundSync";

export type FriendsStatus = "signed-out" | "unavailable" | "loading" | "ready" | "error";

export type FriendsController = {
  readonly status: FriendsStatus;
  readonly friends: readonly FriendEntry[];
  readonly suggestions: readonly FriendSuggestion[];
  readonly requests: readonly FriendRequest[];
  readonly news: readonly FriendNewsItem[];
  /** The person's own ID; null until it loads or when it could not be made. */
  readonly me: FriendHandle | null;
  /** In the preview, the invented week that stands in for local records. */
  readonly previewSelf: { readonly displayName: string; readonly days: readonly FriendWeekDay[] } | null;
  readonly reload: () => void;
  readonly addByHandle: (input: string) => Promise<AddFriendResult | { readonly kind: "invalid" }>;
  readonly changeHandle: (input: string) => Promise<SetFriendHandleResult>;
  readonly setAcceptsRequests: (allowed: boolean) => Promise<boolean>;
  readonly acceptSuggestion: (id: string) => Promise<AddFriendResult>;
  readonly dismissSuggestion: (id: string) => Promise<boolean>;
  readonly respondRequest: (id: string, accept: boolean) => Promise<RespondFriendResult>;
  readonly cancelRequest: (id: string) => Promise<boolean>;
  readonly remove: (friendId: string) => Promise<boolean>;
  readonly setPreferences: (friendId: string, preferences: FriendPreferences) => Promise<boolean>;
  readonly react: (newsId: string, reaction: FriendReaction | null) => Promise<boolean>;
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
  const [requests, setRequests] = useState<readonly FriendRequest[]>(previewBoard?.requests ?? []);
  const [news, setNews] = useState<readonly FriendNewsItem[]>(previewBoard?.news ?? []);
  const [me, setMe] = useState<FriendHandle | null>(previewBoard?.me ?? null);
  const [reloadKey, setReloadKey] = useState(0);
  const lastPublish = useRef<{ readonly signature: string; readonly at: number; readonly friendCount: number } | null>(null);

  useEffect(() => {
    if (!previewBoard) return;
    setFriends(previewBoard.friends);
    setSuggestions(previewBoard.suggestions);
    setRequests(previewBoard.requests);
    setNews(previewBoard.news);
    setMe(previewBoard.me);
    setStatus("ready");
  }, [previewBoard]);

  useEffect(() => {
    if (preview || !enabled) return;
    if (!isSignedIn) {
      setStatus("signed-out");
      setFriends([]);
      setSuggestions([]);
      setRequests([]);
      setNews([]);
      setMe(null);
      return;
    }
    let cancelled = false;
    setStatus((current) => (current === "ready" ? current : "loading"));
    void Promise.all([
      fetchFriendsWeek(client),
      fetchFriendSuggestions(client),
      fetchFriendRequests(client),
      fetchFriendNews(client),
      ensureFriendHandle(client),
    ]).then(([week, pending, asked, latest, handle]) => {
      if (cancelled) return;
      if (!week.ok) {
        setStatus(week.reason === "unavailable" ? "unavailable" : week.reason === "sign_in_required" ? "signed-out" : "error");
        return;
      }
      setFriends(week.data);
      setSuggestions(pending.ok ? pending.data : []);
      setRequests(asked.ok ? asked.data : []);
      setNews(latest.ok ? latest.data : []);
      setMe(handle.ok ? handle.data : null);
      setStatus("ready");
    });
    return () => {
      cancelled = true;
    };
  }, [client, enabled, isSignedIn, preview, reloadKey]);

  // Friends see the totals the person last published; publish the week while
  // the page is open, and again as soon as the friend list changes (the server
  // keeps totals only while their owner has a friend). Between visits the
  // background sync publishes today alone.
  const friendCount = friends.length;
  useEffect(() => {
    if (preview || !enabled || !isSignedIn || status !== "ready" || !selfDays || friendCount === 0) return;
    const signature = windowEndDay + "|" + (selfDisplayName ?? "") + "|" + selfDays.map((day) => day.day + "=" + Math.round(day.focusSeconds / 60)).join(",");
    const previous = lastPublish.current;
    const now = Date.now();
    const friendsChanged = previous !== null && previous.friendCount !== friendCount;
    if (previous && !friendsChanged && (previous.signature === signature || now - previous.at < PUBLISH_INTERVAL_MS)) return;
    lastPublish.current = { signature, at: now, friendCount };
    void publishFriendFocusWeek(selfDays, windowEndDay, friendsLocalTimezone(), selfDisplayName, client);
  }, [client, enabled, friendCount, isSignedIn, preview, selfDays, selfDisplayName, status, windowEndDay]);

  const reload = useCallback(() => setReloadKey((key) => key + 1), []);

  const addByHandle = useCallback(async (input: string): Promise<AddFriendResult | { readonly kind: "invalid" }> => {
    const handle = normalizeFriendHandle(input);
    if (!handle) return { kind: "invalid" };
    if (preview) {
      if (handle === me?.handle) return { kind: "done", status: "own_handle", friendId: null, displayName: null };
      if (handle.startsWith("nobody")) return { kind: "done", status: "not_found", friendId: null, displayName: null };
      const sent = previewSentRequest(handle, language);
      const friend = friends.find((entry) => entry.handle === handle);
      if (friend) return { kind: "done", status: "already_friends", friendId: friend.id, displayName: friend.displayName };
      const incoming = requests.find((entry) => entry.handle === handle && entry.direction === "incoming");
      if (incoming) {
        setRequests((current) => current.filter((entry) => entry.id !== incoming.id));
        const added = previewNewFriend(incoming.id, incoming.displayName, incoming.handle, windowEndDay);
        setFriends((current) => [...current, added]);
        return { kind: "done", status: "added", friendId: added.id, displayName: added.displayName };
      }
      const already = requests.some((entry) => entry.id === sent.id);
      if (!already) setRequests((current) => [sent, ...current]);
      return { kind: "done", status: already ? "already_requested" : "requested", friendId: sent.id, displayName: sent.displayName };
    }
    const result = await addFriendByHandle(handle, client);
    if (result.kind === "done" && (result.status === "requested" || result.status === "added")) reload();
    return result;
  }, [client, friends, language, me, preview, reload, requests, windowEndDay]);

  const changeHandle = useCallback(async (input: string): Promise<SetFriendHandleResult> => {
    const handle = normalizeFriendHandle(input);
    if (!handle) return { kind: "done", status: "invalid", handle: null };
    let result: SetFriendHandleResult;
    if (preview) {
      result = handle.startsWith("drifty") || handle === "admin"
        ? { kind: "done", status: "reserved", handle: null }
        : PREVIEW_TAKEN_HANDLES.includes(handle) ? { kind: "done", status: "taken", handle: null } : { kind: "done", status: "ok", handle };
    } else {
      result = await setFriendHandle(handle, client);
    }
    if (result.kind === "done" && result.status === "ok" && result.handle) {
      const saved = result.handle;
      setMe((current) => ({ handle: saved, acceptsRequests: current?.acceptsRequests ?? true }));
    }
    return result;
  }, [client, preview]);

  const setAcceptsRequests = useCallback(async (allowed: boolean): Promise<boolean> => {
    const ok = preview ? true : await setFriendRequestsAllowed(allowed, client);
    if (ok) setMe((current) => (current ? { ...current, acceptsRequests: allowed } : current));
    return ok;
  }, [client, preview]);

  const acceptSuggestion = useCallback(async (id: string): Promise<AddFriendResult> => {
    if (preview) {
      const suggestion = suggestions.find((entry) => entry.id === id);
      setSuggestions((current) => current.filter((entry) => entry.id !== id));
      if (!suggestion) return { kind: "done", status: "not_found", friendId: null, displayName: null };
      const added = previewNewFriend("preview-" + suggestion.id, suggestion.displayName, "ari", windowEndDay);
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

  const respondRequest = useCallback(async (id: string, accept: boolean): Promise<RespondFriendResult> => {
    if (preview) {
      const request = requests.find((entry) => entry.id === id && entry.direction === "incoming");
      setRequests((current) => current.filter((entry) => entry.id !== id));
      if (!request) return { kind: "done", status: "not_found", friendId: null, displayName: null };
      if (!accept) return { kind: "done", status: "declined", friendId: null, displayName: request.displayName };
      const added = previewNewFriend(request.id, request.displayName, request.handle, windowEndDay);
      setFriends((current) => [...current, added]);
      return { kind: "done", status: "added", friendId: added.id, displayName: added.displayName };
    }
    const result = await respondFriendRequest(id, accept, client);
    if (result.kind === "done") {
      setRequests((current) => current.filter((entry) => entry.id !== id));
      if (result.status === "added") reload();
    }
    return result;
  }, [client, preview, reload, requests, windowEndDay]);

  const cancelRequest = useCallback(async (id: string): Promise<boolean> => {
    const ok = preview ? true : await removeFriend(id, client);
    if (ok) setRequests((current) => current.filter((entry) => entry.id !== id));
    return ok;
  }, [client, preview]);

  const remove = useCallback(async (friendId: string): Promise<boolean> => {
    const ok = preview ? true : await removeFriend(friendId, client);
    if (ok) {
      setFriends((current) => current.filter((entry) => entry.id !== friendId));
      setNews((current) => current.filter((item) => item.friendId !== friendId));
    }
    return ok;
  }, [client, preview]);

  const setPreferences = useCallback(async (friendId: string, preferences: FriendPreferences): Promise<boolean> => {
    const ok = preview ? true : await setFriendPreferences(friendId, preferences, client);
    if (!ok) return false;
    setFriends((current) => current.map((entry) => (entry.id === friendId
      ? { ...entry, hidesMyFocus: preferences.hideMyFocus ?? entry.hidesMyFocus, mutesNews: preferences.muteNews ?? entry.mutesNews }
      : entry)));
    if (preferences.muteNews === true) setNews((current) => current.filter((item) => item.isMine || item.friendId !== friendId));
    if (preferences.muteNews === false) {
      if (preview) {
        const restored = (previewBoard?.news ?? []).filter((item) => item.friendId === friendId);
        setNews((current) => [...current.filter((item) => item.friendId !== friendId), ...restored]
          .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)));
      } else {
        reload();
      }
    }
    return true;
  }, [client, preview, previewBoard, reload]);

  const react = useCallback(async (newsId: string, reaction: FriendReaction | null): Promise<boolean> => {
    const before = news.find((item) => item.id === newsId);
    if (!before || before.isMine) return false;
    setNews((current) => current.map((item) => (item.id === newsId ? applyFriendReaction(item, reaction) : item)));
    const ok = preview ? true : await reactToFriendNews(newsId, reaction, client);
    if (!ok) setNews((current) => current.map((item) => (item.id === newsId ? before : item)));
    return ok;
  }, [client, news, preview]);

  return {
    status: enabled || preview ? status : "unavailable",
    friends,
    suggestions,
    requests,
    news,
    me,
    previewSelf: previewBoard ? { displayName: previewBoard.selfName, days: previewBoard.selfDays } : null,
    reload,
    addByHandle,
    changeHandle,
    setAcceptsRequests,
    acceptSuggestion,
    dismissSuggestion,
    respondRequest,
    cancelRequest,
    remove,
    setPreferences,
    react,
  };
}
