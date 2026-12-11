import { isSupabaseEnabled, supabase } from "../../lib/supabase/client";
import type { FriendEntry, FriendNewsItem, FriendNewsKind, FriendReaction, FriendReactionCount, FriendReactor, FriendWeekDay } from "./friendsModel";
import { FRIEND_NEWS_KINDS, FRIEND_WEEK_DAYS, friendWeekDays, isFriendReaction } from "./friendsModel";

/**
 * Friends beta server contract. Every call is an authenticated RPC that acts
 * for auth.uid() only. A friend's week carries seven daily focus totals and
 * nothing about apps, sites or windows; news carries a kind, a number and a
 * day; reactions are one of five fixed words.
 */
type RpcError = { readonly message?: string; readonly code?: string } | null;
export type FriendsClient = {
  rpc(name: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: RpcError }>;
};

export type FriendSuggestion = {
  readonly id: string;
  readonly displayName: string;
  readonly avatarUrl: string | null;
  readonly createdAt: string | null;
  /** How the invitee arrived; review flows C and E word the card by it. */
  readonly via?: "gift" | "link" | "email";
};

/** How a request reached the person: by ID, an invite code, an invite, or email. */
export type FriendRequestSource = "handle" | "code" | "invite" | "email";

export type FriendRequest = {
  /** The friendship id the request becomes once accepted. */
  readonly id: string;
  readonly direction: "incoming" | "outgoing";
  /**
   * The other person's name. An outgoing request by ID or email carries no
   * name until it is accepted; it reads as the ID ("@minji.k") or the email.
   */
  readonly displayName: string;
  /** The other person's ID, so a request from a familiar name can be checked. */
  readonly handle: string | null;
  readonly avatarUrl: string | null;
  readonly createdAt: string | null;
  readonly source?: FriendRequestSource | null;
  /** Review flow B: names of friends both people share; [] warns about an unfamiliar request. */
  readonly mutualFriends?: readonly string[] | null;
};

/**
 * requested: waiting for the other person (for an email, also when no one
 * uses Drifty with it). added: a request the other way was waiting, so you
 * are friends now. not_found (IDs only) also covers an ID whose owner turned
 * off requests. rate_limited: 20 new requests a day.
 */
export type AddFriendStatus = "requested" | "already_requested" | "added" | "already_friends" | "own_handle" | "own_email" | "not_found" | "rate_limited";
export type AddFriendResult =
  | { readonly kind: "done"; readonly status: AddFriendStatus; readonly friendId: string | null; readonly displayName: string | null }
  | { readonly kind: "failed"; readonly reason: "unavailable" | "sign_in_required" | "error" };

/** The signed-in person's own ID and whether others may send requests to it. */
export type FriendHandle = { readonly handle: string; readonly acceptsRequests: boolean };
/** limited: three changes in 30 days; availableAt says when the next one opens. */
export type SetFriendHandleStatus = "ok" | "taken" | "invalid" | "reserved" | "limited";
export type SetFriendHandleResult =
  | { readonly kind: "done"; readonly status: SetFriendHandleStatus; readonly handle: string | null; readonly availableAt?: string | null }
  | { readonly kind: "failed"; readonly reason: "unavailable" | "sign_in_required" | "error" };

export type FriendsResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly reason: "unavailable" | "sign_in_required" | "error" };

type FriendWeekRow = {
  readonly friend_id?: unknown;
  readonly display_name?: unknown;
  readonly handle?: unknown;
  readonly avatar_url?: unknown;
  readonly window_end_date?: unknown;
  readonly day_focus_seconds?: unknown;
  readonly updated_at?: unknown;
  readonly hides_my_focus?: unknown;
  readonly mutes_news?: unknown;
  readonly streak_days?: unknown;
  readonly streak_today?: unknown;
};

type SuggestionRow = {
  readonly suggestion_id?: unknown;
  readonly display_name?: unknown;
  readonly avatar_url?: unknown;
  readonly created_at?: unknown;
};

type AddFriendRow = {
  readonly status?: unknown;
  readonly friend_id?: unknown;
  readonly display_name?: unknown;
};

type RequestRow = {
  readonly request_id?: unknown;
  readonly direction?: unknown;
  readonly display_name?: unknown;
  readonly handle?: unknown;
  readonly avatar_url?: unknown;
  readonly created_at?: unknown;
  readonly source?: unknown;
};

type NewsRow = {
  readonly news_id?: unknown;
  readonly friend_id?: unknown;
  readonly is_mine?: unknown;
  readonly display_name?: unknown;
  readonly avatar_url?: unknown;
  readonly kind?: unknown;
  readonly value?: unknown;
  readonly detail?: unknown;
  readonly event_date?: unknown;
  readonly updated_at?: unknown;
  readonly my_reaction?: unknown;
  readonly reactions?: unknown;
  readonly reactors?: unknown;
};

const ADD_STATUSES: readonly AddFriendStatus[] = ["requested", "already_requested", "added", "already_friends", "own_handle", "own_email", "not_found", "rate_limited"];
const REQUEST_SOURCES: readonly FriendRequestSource[] = ["handle", "code", "invite", "email"];
const HANDLE_STATUSES: readonly SetFriendHandleStatus[] = ["ok", "taken", "invalid", "reserved", "limited"];
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/u;
/** The physical limit the leaderboard also enforces: 24 hours plus a daylight-saving hour. */
export const MAX_DAY_FOCUS_SECONDS = 25 * 60 * 60;

function resolveClient(client?: FriendsClient | null): FriendsClient | null {
  if (client) return client;
  if (!isSupabaseEnabled() || !supabase) return null;
  return supabase as unknown as FriendsClient;
}

function failureReason(error: RpcError): "sign_in_required" | "error" {
  const code = error?.code ?? "";
  const message = (error?.message ?? "").toLowerCase();
  return code === "28000" || code === "42501" || message.includes("sign in") || message.includes("jwt") ? "sign_in_required" : "error";
}

function rows(data: unknown): unknown[] {
  if (Array.isArray(data)) return data;
  return data && typeof data === "object" ? [data] : [];
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** Read a published week: seven totals, oldest first, ending on window_end_date. */
export function readFriendWeekRow(value: unknown): FriendEntry | null {
  if (!value || typeof value !== "object") return null;
  const row = value as FriendWeekRow;
  const id = text(row.friend_id);
  const displayName = text(row.display_name);
  const windowEnd = text(row.window_end_date);
  if (!id || !displayName) return null;
  const totals = Array.isArray(row.day_focus_seconds) ? row.day_focus_seconds : [];
  const days: FriendWeekDay[] = [];
  if (windowEnd && ISO_DAY.test(windowEnd) && totals.length === FRIEND_WEEK_DAYS) {
    friendWeekDays(windowEnd).forEach((day, index) => {
      const seconds = Number(totals[index]);
      days.push({ day, focusSeconds: Number.isFinite(seconds) ? Math.min(MAX_DAY_FOCUS_SECONDS, Math.max(0, Math.round(seconds))) : 0 });
    });
  }
  const updatedAt = text(row.updated_at);
  const streakDays = Number(row.streak_days);
  return {
    id,
    displayName,
    handle: text(row.handle),
    avatarUrl: text(row.avatar_url),
    days,
    isSelf: false,
    updatedAt: updatedAt && Number.isFinite(Date.parse(updatedAt)) ? updatedAt : null,
    hidesMyFocus: row.hides_my_focus === true,
    mutesNews: row.mutes_news === true,
    streakDays: Number.isFinite(streakDays) && streakDays > 0 ? Math.round(streakDays) : 0,
    streakToday: row.streak_today === true,
  };
}

export function readSuggestionRow(value: unknown): FriendSuggestion | null {
  if (!value || typeof value !== "object") return null;
  const row = value as SuggestionRow;
  const id = text(row.suggestion_id);
  const displayName = text(row.display_name);
  if (!id || !displayName) return null;
  return { id, displayName, avatarUrl: text(row.avatar_url), createdAt: text(row.created_at) };
}

export function readAddFriendRow(value: unknown): AddFriendResult {
  const row = (rows(value)[0] ?? null) as AddFriendRow | null;
  const status = row?.status;
  if (typeof status !== "string" || !ADD_STATUSES.includes(status as AddFriendStatus)) return { kind: "failed", reason: "error" };
  return { kind: "done", status: status as AddFriendStatus, friendId: text(row?.friend_id), displayName: text(row?.display_name) };
}

export function readRequestRow(value: unknown): FriendRequest | null {
  if (!value || typeof value !== "object") return null;
  const row = value as RequestRow;
  const id = text(row.request_id);
  const handle = text(row.handle);
  const displayName = text(row.display_name) ?? (handle ? "@" + handle : null);
  const direction = row.direction === "incoming" || row.direction === "outgoing" ? row.direction : null;
  if (!id || !displayName || !direction) return null;
  const source = REQUEST_SOURCES.find((entry) => entry === row.source) ?? null;
  return { id, direction, displayName, handle, avatarUrl: text(row.avatar_url), createdAt: text(row.created_at), source };
}

function readReactionCounts(value: unknown): FriendReactionCount[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const { reaction, count } = entry as { reaction?: unknown; count?: unknown };
    const n = Number(count);
    return isFriendReaction(reaction) && Number.isFinite(n) && n > 0 ? [{ reaction, count: Math.round(n) }] : [];
  });
}

function readReactors(value: unknown): FriendReactor[] | null {
  if (!Array.isArray(value)) return null;
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const row = entry as { friend_id?: unknown; name?: unknown; reaction?: unknown; at?: unknown };
    const name = text(row.name);
    return name && isFriendReaction(row.reaction) ? [{ friendId: text(row.friend_id), name, reaction: row.reaction, at: text(row.at) }] : [];
  });
}

export function readNewsRow(value: unknown): FriendNewsItem | null {
  if (!value || typeof value !== "object") return null;
  const row = value as NewsRow;
  const id = text(row.news_id);
  const displayName = text(row.display_name);
  const kind = FRIEND_NEWS_KINDS.includes(row.kind as FriendNewsKind) ? row.kind as FriendNewsKind : null;
  const eventDate = text(row.event_date);
  const updatedAt = text(row.updated_at);
  const amount = Number(row.value);
  if (!id || !displayName || !kind || !eventDate || !ISO_DAY.test(eventDate) || !updatedAt || !Number.isFinite(amount) || amount <= 0) return null;
  const detail = Number(row.detail);
  const isMine = row.is_mine === true;
  return {
    id,
    friendId: isMine ? null : text(row.friend_id),
    isMine,
    displayName,
    avatarUrl: text(row.avatar_url),
    kind,
    value: Math.round(amount),
    detail: row.detail !== null && row.detail !== undefined && Number.isFinite(detail) ? Math.round(detail) : null,
    eventDate,
    updatedAt,
    myReaction: isFriendReaction(row.my_reaction) ? row.my_reaction : null,
    reactions: readReactionCounts(row.reactions),
    reactors: isMine ? readReactors(row.reactors) ?? [] : null,
  };
}

export async function fetchFriendsWeek(client?: FriendsClient | null): Promise<FriendsResult<FriendEntry[]>> {
  const resolved = resolveClient(client);
  if (!resolved) return { ok: false, reason: "unavailable" };
  try {
    const { data, error } = await resolved.rpc("get_friends_week");
    if (error) return { ok: false, reason: failureReason(error) };
    return { ok: true, data: rows(data).map(readFriendWeekRow).filter((entry): entry is FriendEntry => entry !== null) };
  } catch {
    return { ok: false, reason: "error" };
  }
}

export async function fetchFriendSuggestions(client?: FriendsClient | null): Promise<FriendsResult<FriendSuggestion[]>> {
  const resolved = resolveClient(client);
  if (!resolved) return { ok: false, reason: "unavailable" };
  try {
    const { data, error } = await resolved.rpc("get_friend_suggestions");
    if (error) return { ok: false, reason: failureReason(error) };
    return { ok: true, data: rows(data).map(readSuggestionRow).filter((entry): entry is FriendSuggestion => entry !== null) };
  } catch {
    return { ok: false, reason: "error" };
  }
}

async function fetchRows<T>(name: string, read: (row: unknown) => T | null, client?: FriendsClient | null): Promise<FriendsResult<T[]>> {
  const resolved = resolveClient(client);
  if (!resolved) return { ok: false, reason: "unavailable" };
  try {
    const { data, error } = await resolved.rpc(name);
    if (error) return { ok: false, reason: failureReason(error) };
    return { ok: true, data: rows(data).map(read).filter((entry): entry is T => entry !== null) };
  } catch {
    return { ok: false, reason: "error" };
  }
}

export function fetchFriendRequests(client?: FriendsClient | null): Promise<FriendsResult<FriendRequest[]>> {
  return fetchRows("get_friend_requests", readRequestRow, client);
}

export function fetchFriendNews(client?: FriendsClient | null): Promise<FriendsResult<FriendNewsItem[]>> {
  return fetchRows("get_friend_news", readNewsRow, client);
}

/**
 * Publish the signed-in person's own daily focus totals so friends see them:
 * the seven days ending windowEndDay, or only that day (onlyLastDay). Only
 * those totals, the day, its timezone and the name shown to friends leave the
 * device. The server keeps them only while the person has a friend and
 * answers false when there is none.
 */
export async function publishFriendFocusWeek(days: readonly FriendWeekDay[], windowEndDay: string, timezone: string, displayName: string | null, client?: FriendsClient | null, onlyLastDay = false): Promise<boolean> {
  const resolved = resolveClient(client);
  if (!resolved || !ISO_DAY.test(windowEndDay)) return false;
  const byDay = new Map(days.map((entry) => [entry.day, entry.focusSeconds]));
  const window = onlyLastDay ? [windowEndDay] : friendWeekDays(windowEndDay);
  const totals = window.map((day) => Math.min(MAX_DAY_FOCUS_SECONDS, Math.max(0, Math.round(byDay.get(day) ?? 0))));
  const name = displayName?.trim().slice(0, 64) || null;
  try {
    const { data, error } = await resolved.rpc("publish_friend_focus_week", { window_end_date: windowEndDay, timezone, day_focus_seconds: totals, display_name: name });
    return !error && data !== false;
  } catch {
    return false;
  }
}

async function runAddRpc(name: string, args: Record<string, unknown>, client?: FriendsClient | null): Promise<AddFriendResult> {
  const resolved = resolveClient(client);
  if (!resolved) return { kind: "failed", reason: "unavailable" };
  try {
    const { data, error } = await resolved.rpc(name, args);
    if (error) return { kind: "failed", reason: failureReason(error) };
    return readAddFriendRow(data);
  } catch {
    return { kind: "failed", reason: "error" };
  }
}

/** Ask the owner of an ID (already normalized) to be friends. */
export function addFriendByHandle(handle: string, client?: FriendsClient | null): Promise<AddFriendResult> {
  return runAddRpc("add_friend_by_handle", { friend_handle: handle }, client);
}

/**
 * Ask whoever signs in with an email (already normalized). The answer is
 * "requested" whether or not anyone uses Drifty with it.
 */
export function addFriendByEmail(email: string, client?: FriendsClient | null): Promise<AddFriendResult> {
  return runAddRpc("add_friend_by_email", { friend_email: email }, client);
}

/** The person's own ID, made from their sign-in email before "@" the first time. */
export async function ensureFriendHandle(client?: FriendsClient | null): Promise<FriendsResult<FriendHandle>> {
  const resolved = resolveClient(client);
  if (!resolved) return { ok: false, reason: "unavailable" };
  try {
    const { data, error } = await resolved.rpc("ensure_friend_handle");
    if (error) return { ok: false, reason: failureReason(error) };
    const row = (rows(data)[0] ?? null) as { handle?: unknown; accepts_requests?: unknown } | null;
    const handle = text(row?.handle);
    if (!handle) return { ok: false, reason: "error" };
    return { ok: true, data: { handle, acceptsRequests: row?.accepts_requests !== false } };
  } catch {
    return { ok: false, reason: "error" };
  }
}

export async function setFriendHandle(handle: string, client?: FriendsClient | null): Promise<SetFriendHandleResult> {
  const resolved = resolveClient(client);
  if (!resolved) return { kind: "failed", reason: "unavailable" };
  try {
    const { data, error } = await resolved.rpc("set_friend_handle", { new_handle: handle });
    if (error) return { kind: "failed", reason: failureReason(error) };
    const row = (rows(data)[0] ?? null) as { status?: unknown; handle?: unknown; available_at?: unknown } | null;
    const status = row?.status;
    if (typeof status !== "string" || !HANDLE_STATUSES.includes(status as SetFriendHandleStatus)) return { kind: "failed", reason: "error" };
    const availableAt = text(row?.available_at);
    return { kind: "done", status: status as SetFriendHandleStatus, handle: text(row?.handle), availableAt: availableAt && Number.isFinite(Date.parse(availableAt)) ? availableAt : null };
  } catch {
    return { kind: "failed", reason: "error" };
  }
}

export function acceptFriendSuggestion(suggestionId: string, client?: FriendsClient | null): Promise<AddFriendResult> {
  return runAddRpc("accept_friend_suggestion", { suggestion_id: suggestionId }, client);
}

export type RespondFriendResult =
  | AddFriendResult
  | { readonly kind: "done"; readonly status: "declined"; readonly friendId: null; readonly displayName: string | null };

export async function respondFriendRequest(requestId: string, accept: boolean, client?: FriendsClient | null): Promise<RespondFriendResult> {
  const resolved = resolveClient(client);
  if (!resolved) return { kind: "failed", reason: "unavailable" };
  try {
    const { data, error } = await resolved.rpc("respond_friend_request", { request_id: requestId, accept });
    if (error) return { kind: "failed", reason: failureReason(error) };
    const row = (rows(data)[0] ?? null) as AddFriendRow | null;
    if (row?.status === "declined") return { kind: "done", status: "declined", friendId: null, displayName: text(row.display_name) };
    return readAddFriendRow(data);
  } catch {
    return { kind: "failed", reason: "error" };
  }
}

async function runBooleanRpc(name: string, args: Record<string, unknown>, client?: FriendsClient | null): Promise<boolean> {
  const resolved = resolveClient(client);
  if (!resolved) return false;
  try {
    const { data, error } = await resolved.rpc(name, args);
    return !error && data !== false;
  } catch {
    return false;
  }
}

export function dismissFriendSuggestion(suggestionId: string, client?: FriendsClient | null): Promise<boolean> {
  return runBooleanRpc("dismiss_friend_suggestion", { suggestion_id: suggestionId }, client);
}

export function removeFriend(friendId: string, client?: FriendsClient | null): Promise<boolean> {
  return runBooleanRpc("remove_friend", { friend_id: friendId }, client);
}

export function setFriendRequestsAllowed(allowed: boolean, client?: FriendsClient | null): Promise<boolean> {
  return runBooleanRpc("set_friend_requests_allowed", { allowed }, client);
}

export type FriendPreferences = { readonly hideMyFocus?: boolean; readonly muteNews?: boolean };

export function setFriendPreferences(friendId: string, preferences: FriendPreferences, client?: FriendsClient | null): Promise<boolean> {
  return runBooleanRpc("set_friend_preferences", {
    friend_id: friendId,
    hide_my_focus: preferences.hideMyFocus ?? null,
    mute_news: preferences.muteNews ?? null,
  }, client);
}

export function reactToFriendNews(newsId: string, reaction: FriendReaction | null, client?: FriendsClient | null): Promise<boolean> {
  return runBooleanRpc("react_to_friend_news", { news_id: newsId, reaction }, client);
}

/** A new longest focus run, in whole minutes, and the 7, 14 or 30 days it beat. */
export function postFriendFocusRun(day: string, runMinutes: number, recordDays: 7 | 14 | 30, client?: FriendsClient | null): Promise<boolean> {
  if (!ISO_DAY.test(day) || runMinutes < 25) return Promise.resolve(false);
  return runBooleanRpc("post_friend_focus_run", { run_date: day, run_minutes: Math.min(1440, Math.floor(runMinutes)), record_days: recordDays }, client);
}

