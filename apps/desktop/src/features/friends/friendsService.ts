import { isSupabaseEnabled, supabase } from "../../lib/supabase/client";
import type { FriendEntry, FriendWeekDay } from "./friendsModel";
import { FRIEND_WEEK_DAYS, friendWeekDays } from "./friendsModel";

/**
 * Friends beta server contract. Every call is an authenticated RPC that acts
 * for auth.uid() only; a friend's week carries seven daily focus totals and
 * nothing about apps, sites or windows.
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
};

export type AddFriendStatus = "added" | "already_friends" | "own_code" | "not_found";
export type AddFriendResult =
  | { readonly kind: "done"; readonly status: AddFriendStatus; readonly friendId: string | null; readonly displayName: string | null }
  | { readonly kind: "failed"; readonly reason: "unavailable" | "sign_in_required" | "error" };

export type FriendsResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly reason: "unavailable" | "sign_in_required" | "error" };

type FriendWeekRow = {
  readonly friend_id?: unknown;
  readonly display_name?: unknown;
  readonly avatar_url?: unknown;
  readonly window_end_date?: unknown;
  readonly day_focus_seconds?: unknown;
  readonly updated_at?: unknown;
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

const ADD_STATUSES: readonly AddFriendStatus[] = ["added", "already_friends", "own_code", "not_found"];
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
  return {
    id,
    displayName,
    avatarUrl: text(row.avatar_url),
    days,
    isSelf: false,
    updatedAt: updatedAt && Number.isFinite(Date.parse(updatedAt)) ? updatedAt : null,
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

/**
 * Publish the signed-in person's own week so friends see it. Only seven daily
 * focus totals, the window's end day, its timezone and the name shown to
 * friends leave the device. The server keeps the week only while the person
 * has a friend.
 */
export async function publishFriendFocusWeek(days: readonly FriendWeekDay[], windowEndDay: string, timezone: string, displayName: string | null, client?: FriendsClient | null): Promise<boolean> {
  const resolved = resolveClient(client);
  if (!resolved || !ISO_DAY.test(windowEndDay)) return false;
  const byDay = new Map(days.map((entry) => [entry.day, entry.focusSeconds]));
  const totals = friendWeekDays(windowEndDay).map((day) => Math.min(MAX_DAY_FOCUS_SECONDS, Math.max(0, Math.round(byDay.get(day) ?? 0))));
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

export function addFriendByCode(code: string, client?: FriendsClient | null): Promise<AddFriendResult> {
  return runAddRpc("add_friend_by_code", { friend_code: code }, client);
}

export function acceptFriendSuggestion(suggestionId: string, client?: FriendsClient | null): Promise<AddFriendResult> {
  return runAddRpc("accept_friend_suggestion", { suggestion_id: suggestionId }, client);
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

