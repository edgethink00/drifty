import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DisplayLanguage } from "../localization/languageCatalog";
import type { FriendsAddFlow } from "./friendsAddFlow";
import { buildFriendLinkUrl } from "./friendsAddFlow";
import type { FriendCheer, FriendEntry, FriendNewsItem, FriendReaction, FriendTarget, FriendWeekDay } from "./friendsModel";
import { applyFriendCheer, applyFriendReaction, NO_FRIEND_CHEER, parseFriendTarget } from "./friendsModel";
import type { FriendsPreviewScenario } from "./friendsPreview";
import {
  PREVIEW_NEXT_LINK_CODES,
  PREVIEW_SELF_EMAIL,
  previewAriId,
  previewFriendLinkOwner,
  previewFriendsBoard,
  previewHandleExists,
  previewNewFriend,
  previewSentRequest,
} from "./friendsPreview";
import type {
  AddFriendResult,
  AddFriendStatus,
  FriendHandle,
  FriendPreferences,
  FriendRequest,
  FriendSuggestion,
  FriendsClient,
  RespondFriendResult,
} from "./friendsService";
import {
  acceptFriendSuggestion,
  addFriendByEmail,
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
  setFriendPreferences,
} from "./friendsService";
import { friendsLocalTimezone } from "./useFriendsBackgroundSync";

export type FriendsStatus = "signed-out" | "unavailable" | "loading" | "ready" | "error";

/** C: the app was opened by someone's friend link and waits for one press. */
export type PendingFriendLink = {
  readonly code: string;
  /** unsupported: this build has no server for friend links yet. */
  readonly status: "ready" | "invalid" | "own" | "already_friends" | "unsupported";
  readonly owner: { readonly displayName: string; readonly handle: string | null; readonly avatarUrl: string | null } | null;
};

export type FriendsController = {
  readonly status: FriendsStatus;
  /** Which review flow the page follows; the app itself uses "a". */
  readonly addFlow: FriendsAddFlow;
  readonly friends: readonly FriendEntry[];
  readonly suggestions: readonly FriendSuggestion[];
  readonly requests: readonly FriendRequest[];
  readonly news: readonly FriendNewsItem[];
  /** The person's own ID (changed in Settings › Account); null until it loads. */
  readonly me: FriendHandle | null;
  /** C: the person's friend link. */
  readonly friendLink: { readonly code: string; readonly url: string } | null;
  /** C: the link the app was opened by, until it is accepted or set aside. */
  readonly pendingLink: PendingFriendLink | null;
  /** In the preview, the invented week that stands in for local records. */
  readonly previewSelf: { readonly displayName: string; readonly days: readonly FriendWeekDay[] } | null;
  readonly reload: () => void;
  /** Ask by ID or email; the result names what was typed. */
  readonly addFriend: (input: string) => Promise<(AddFriendResult & { readonly target: FriendTarget }) | { readonly kind: "invalid" }>;
  readonly regenerateFriendLink: () => Promise<boolean>;
  readonly acceptPendingLink: () => Promise<AddFriendResult>;
  readonly dismissPendingLink: () => void;
  readonly acceptSuggestion: (id: string) => Promise<AddFriendResult>;
  readonly dismissSuggestion: (id: string) => Promise<boolean>;
  readonly respondRequest: (id: string, accept: boolean) => Promise<RespondFriendResult>;
  readonly cancelRequest: (id: string) => Promise<boolean>;
  readonly remove: (friendId: string) => Promise<boolean>;
  readonly setPreferences: (friendId: string, preferences: FriendPreferences) => Promise<boolean>;
  /** Emoji on each person's focus (the plain list); the preview only until the server keeps them. */
  readonly cheers: ReadonlyMap<string, FriendCheer>;
  readonly cheer: (friendId: string, reaction: FriendReaction | null) => void;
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
  /** Review flow; only the browser preview passes anything but "a". */
  readonly addFlow?: FriendsAddFlow;
  /** C: a friend link that opened the app (drifty://friend?code=…). */
  readonly pendingLinkCode?: string | null;
  /** Called once the pending link is accepted or set aside. */
  readonly onPendingLinkHandled?: () => void;
  readonly client?: FriendsClient | null;
};

/** Publish at most this often while the numbers keep moving. */
const PUBLISH_INTERVAL_MS = 15 * 60 * 1000;

export function useFriendsController(options: FriendsControllerOptions): FriendsController {
  const { enabled, isSignedIn, previewScenario, windowEndDay, language, selfDays, selfDisplayName, client, onPendingLinkHandled } = options;
  const addFlow = options.addFlow ?? "a";
  const preview = previewScenario !== null;
  const previewBoard = useMemo(
    () => (previewScenario ? previewFriendsBoard(previewScenario, windowEndDay, language, new Date(), addFlow) : null),
    [addFlow, language, previewScenario, windowEndDay],
  );
  const [status, setStatus] = useState<FriendsStatus>(preview ? "ready" : isSignedIn ? "loading" : "signed-out");
  const [friends, setFriends] = useState<readonly FriendEntry[]>(previewBoard?.friends ?? []);
  const [suggestions, setSuggestions] = useState<readonly FriendSuggestion[]>(previewBoard?.suggestions ?? []);
  const [requests, setRequests] = useState<readonly FriendRequest[]>(previewBoard?.requests ?? []);
  const [news, setNews] = useState<readonly FriendNewsItem[]>(previewBoard?.news ?? []);
  const [cheers, setCheers] = useState<ReadonlyMap<string, FriendCheer>>(previewBoard?.cheers ?? new Map());
  const [me, setMe] = useState<FriendHandle | null>(previewBoard?.me ?? null);
  const [friendLinkCode, setFriendLinkCode] = useState<string | null>(previewBoard?.friendLinkCode ?? null);
  const linkTurn = useRef(0);
  const pendingLinkCode = options.pendingLinkCode ?? previewBoard?.pendingLinkCode ?? null;
  const [pendingLinkSetAside, setPendingLinkSetAside] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const lastPublish = useRef<{ readonly signature: string; readonly at: number; readonly friendCount: number } | null>(null);

  useEffect(() => {
    if (!previewBoard) return;
    setFriends(previewBoard.friends);
    setSuggestions(previewBoard.suggestions);
    setRequests(previewBoard.requests);
    setNews(previewBoard.news);
    setCheers(previewBoard.cheers);
    setMe(previewBoard.me);
    setFriendLinkCode(previewBoard.friendLinkCode);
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

  const addFriend = useCallback(async (input: string): Promise<(AddFriendResult & { readonly target: FriendTarget }) | { readonly kind: "invalid" }> => {
    const target = parseFriendTarget(input);
    if (!target) return { kind: "invalid" };
    if (preview) {
      const done = (status: AddFriendStatus, friendId: string | null = null, displayName: string | null = null) => ({ kind: "done" as const, status, friendId, displayName, target });
      if (target.kind === "handle") {
        if (target.handle === me?.handle) return done("own_handle");
        if (!previewHandleExists(target.handle)) return done("not_found");
        const friend = friends.find((entry) => entry.handle === target.handle);
        if (friend) return done("already_friends", friend.id, friend.displayName);
        const incoming = requests.find((entry) => entry.handle === target.handle && entry.direction === "incoming");
        if (incoming) {
          setRequests((current) => current.filter((entry) => entry.id !== incoming.id));
          const added = previewNewFriend(incoming.id, incoming.displayName, incoming.handle, windowEndDay);
          setFriends((current) => [...current, added]);
          return done("added", added.id, added.displayName);
        }
      } else if (target.email === PREVIEW_SELF_EMAIL) {
        return done("own_email");
      }
      // Like the server: what was typed, and no name until it is accepted.
      const sent = previewSentRequest(target);
      const already = requests.some((entry) => entry.id === sent.id);
      if (!already) setRequests((current) => [sent, ...current]);
      return done(already ? "already_requested" : "requested", sent.id);
    }
    const result = target.kind === "handle" ? await addFriendByHandle(target.handle, client) : await addFriendByEmail(target.email, client);
    if (result.kind === "done" && (result.status === "requested" || result.status === "added")) reload();
    return { ...result, target };
  }, [client, friends, me, preview, reload, requests, windowEndDay]);

  const regenerateFriendLink = useCallback(async (): Promise<boolean> => {
    if (!preview) return false;
    const next = PREVIEW_NEXT_LINK_CODES[linkTurn.current % PREVIEW_NEXT_LINK_CODES.length] ?? null;
    linkTurn.current += 1;
    setFriendLinkCode(next);
    return next !== null;
  }, [preview]);

  const pendingLink = useMemo<PendingFriendLink | null>(() => {
    if (!pendingLinkCode || pendingLinkSetAside === pendingLinkCode) return null;
    if (!preview) return { code: pendingLinkCode, status: "unsupported", owner: null };
    if (pendingLinkCode === friendLinkCode) return { code: pendingLinkCode, status: "own", owner: null };
    const owner = previewFriendLinkOwner(pendingLinkCode);
    if (!owner) return { code: pendingLinkCode, status: "invalid", owner: null };
    const known = friends.some((entry) => entry.id === "preview-link-" + pendingLinkCode);
    return { code: pendingLinkCode, status: known ? "already_friends" : "ready", owner };
  }, [friendLinkCode, friends, pendingLinkCode, pendingLinkSetAside, preview]);

  const dismissPendingLink = useCallback(() => {
    if (pendingLinkCode) setPendingLinkSetAside(pendingLinkCode);
    onPendingLinkHandled?.();
  }, [onPendingLinkHandled, pendingLinkCode]);

  const acceptPendingLink = useCallback(async (): Promise<AddFriendResult> => {
    if (!pendingLink || pendingLink.status !== "ready" || !pendingLink.owner) {
      return { kind: "done", status: "not_found", friendId: null, displayName: null };
    }
    const added = previewNewFriend("preview-link-" + pendingLink.code, pendingLink.owner.displayName, pendingLink.owner.handle, windowEndDay);
    setFriends((current) => [...current, added]);
    setPendingLinkSetAside(pendingLink.code);
    onPendingLinkHandled?.();
    return { kind: "done", status: "added", friendId: added.id, displayName: added.displayName };
  }, [onPendingLinkHandled, pendingLink, windowEndDay]);

  const acceptSuggestion = useCallback(async (id: string): Promise<AddFriendResult> => {
    if (preview) {
      const suggestion = suggestions.find((entry) => entry.id === id);
      setSuggestions((current) => current.filter((entry) => entry.id !== id));
      if (!suggestion) return { kind: "done", status: "not_found", friendId: null, displayName: null };
      const added = previewNewFriend("preview-" + suggestion.id, suggestion.displayName, previewAriId(), windowEndDay);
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

  const cheer = useCallback((friendId: string, reaction: FriendReaction | null) => {
    if (preview) setCheers((current) => new Map(current).set(friendId, applyFriendCheer(current.get(friendId) ?? NO_FRIEND_CHEER, reaction)));
  }, [preview]);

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
    addFlow,
    friends,
    suggestions,
    requests,
    news,
    me,
    friendLink: friendLinkCode ? { code: friendLinkCode, url: buildFriendLinkUrl(friendLinkCode) } : null,
    pendingLink,
    previewSelf: previewBoard ? { displayName: previewBoard.selfName, days: previewBoard.selfDays } : null,
    reload,
    addFriend,
    regenerateFriendLink,
    acceptPendingLink,
    dismissPendingLink,
    acceptSuggestion,
    dismissSuggestion,
    respondRequest,
    cancelRequest,
    remove,
    setPreferences,
    cheers,
    cheer,
    react,
  };
}
