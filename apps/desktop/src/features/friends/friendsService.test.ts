import { describe, expect, it, vi } from "vitest";
import type { FriendsClient } from "./friendsService";
import {
  addFriendByHandle,
  ensureFriendHandle,
  fetchFriendsWeek,
  MAX_DAY_FOCUS_SECONDS,
  postFriendFocusRun,
  publishFriendFocusWeek,
  reactToFriendNews,
  readFriendWeekRow,
  readNewsRow,
  readRequestRow,
  removeFriend,
  respondFriendRequest,
  setFriendPreferences,
  setFriendHandle,
} from "./friendsService";

function client(result: { data: unknown; error: { message?: string; code?: string } | null }) {
  const rpc = vi.fn(async () => result);
  return { client: { rpc } as unknown as FriendsClient, rpc };
}

describe("friendsService", () => {
  it("reads a friend's published week as seven daily totals within the physical limit", () => {
    const entry = readFriendWeekRow({
      friend_id: "f1",
      display_name: " Minji ",
      avatar_url: "",
      window_end_date: "2026-12-07",
      day_focus_seconds: [3600, "7200", -5, 999999, null, 60, 0],
      updated_at: "2026-12-07T10:00:00Z",
    });
    expect(entry).toMatchObject({ id: "f1", displayName: "Minji", avatarUrl: null, isSelf: false, updatedAt: "2026-12-07T10:00:00Z" });
    expect(entry?.days.map((day) => day.day)).toEqual(["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07"]);
    expect(entry?.days.map((day) => day.focusSeconds)).toEqual([3600, 7200, 0, MAX_DAY_FOCUS_SECONDS, 0, 60, 0]);
  });

  it("skips rows without an id or a name and keeps a friend whose week has the wrong shape with no days", () => {
    expect(readFriendWeekRow({ display_name: "x" })).toBeNull();
    expect(readFriendWeekRow({ friend_id: "f" })).toBeNull();
    expect(readFriendWeekRow({ friend_id: "f", display_name: "x", window_end_date: "2026-12-07", day_focus_seconds: [1, 2] })?.days).toEqual([]);
  });

  it("publishes only seven daily totals, the window's end day, its timezone and the chosen name", async () => {
    const { client: rpcClient, rpc } = client({ data: true, error: null });
    const ok = await publishFriendFocusWeek([
      { day: "2026-12-08", focusSeconds: 1800.4 },
      { day: "2026-12-02", focusSeconds: 30 * 3600 },
      { day: "2026-11-01", focusSeconds: 500 },
    ], "2026-12-08", "Asia/Seoul", "  Ari  ", rpcClient);
    expect(ok).toBe(true);
    expect(rpc).toHaveBeenCalledWith("publish_friend_focus_week", {
      window_end_date: "2026-12-08",
      timezone: "Asia/Seoul",
      day_focus_seconds: [MAX_DAY_FOCUS_SECONDS, 0, 0, 0, 0, 0, 1800],
      display_name: "Ari",
    });
    expect(await publishFriendFocusWeek([], "2026-12-08", "UTC", null, client({ data: false, error: null }).client)).toBe(false);
  });

  it("maps add results and failures", async () => {
    expect(await addFriendByHandle("minji", client({ data: [{ status: "added", friend_id: "f", display_name: "Minji" }], error: null }).client))
      .toEqual({ kind: "done", status: "added", friendId: "f", displayName: "Minji" });
    expect(await addFriendByHandle("ari", client({ data: { status: "own_handle" }, error: null }).client))
      .toEqual({ kind: "done", status: "own_handle", friendId: null, displayName: null });
    expect(await addFriendByHandle("ari", client({ data: { status: "rate_limited" }, error: null }).client))
      .toEqual({ kind: "done", status: "rate_limited", friendId: null, displayName: null });
    expect(await addFriendByHandle("minji", client({ data: { status: "surprise" }, error: null }).client)).toEqual({ kind: "failed", reason: "error" });
    expect(await addFriendByHandle("minji", client({ data: null, error: { code: "42501", message: "permission denied" } }).client)).toEqual({ kind: "failed", reason: "sign_in_required" });
  });

  it("reports a failed load and a refused removal", async () => {
    expect(await fetchFriendsWeek(client({ data: null, error: { message: "boom" } }).client)).toEqual({ ok: false, reason: "error" });
    expect(await removeFriend("f", client({ data: false, error: null }).client)).toBe(false);
    expect(await removeFriend("f", client({ data: true, error: null }).client)).toBe(true);
  });
});



describe("friendsService requests, news and reactions", () => {
  it("publishes only today when asked", async () => {
    const { client: rpcClient, rpc } = client({ data: true, error: null });
    await publishFriendFocusWeek([{ day: "2026-12-08", focusSeconds: 4000 }, { day: "2026-12-07", focusSeconds: 9000 }], "2026-12-08", "UTC", null, rpcClient, true);
    expect(rpc).toHaveBeenCalledWith("publish_friend_focus_week", { window_end_date: "2026-12-08", timezone: "UTC", day_focus_seconds: [4000], display_name: null });
  });

  it("reads requests and news, keeping only the five reactions and who reacted on one's own news", () => {
    expect(readRequestRow({ request_id: "r", direction: "incoming", display_name: "Hana" })).toEqual({ id: "r", direction: "incoming", displayName: "Hana", handle: null, avatarUrl: null, createdAt: null, source: null });
    expect(readRequestRow({ request_id: "r", direction: "sideways", display_name: "Hana" })).toBeNull();
    const mine = readNewsRow({
      news_id: "n", friend_id: "ignored", is_mine: true, display_name: "Ari", kind: "focus_run", value: 96, detail: 7,
      event_date: "2026-12-08", updated_at: "2026-12-08T09:00:00Z", my_reaction: null,
      reactions: [{ reaction: "clap", count: 2 }, { reaction: "skull", count: 1 }],
      reactors: [{ friend_id: "f", name: "Minji", reaction: "fire", at: "2026-12-08T09:00:00Z" }, { name: "x", reaction: "skull" }],
    });
    expect(mine).toMatchObject({ friendId: null, isMine: true, kind: "focus_run", value: 96, detail: 7, reactions: [{ reaction: "clap", count: 2 }] });
    expect(mine?.reactors).toEqual([{ friendId: "f", name: "Minji", reaction: "fire", at: "2026-12-08T09:00:00Z" }]);
    const theirs = readNewsRow({ news_id: "n", friend_id: "f", is_mine: false, display_name: "Minji", kind: "weekly_top", value: 4, event_date: "2026-12-07", updated_at: "2026-12-08T09:00:00Z", my_reaction: "heart", reactors: [{ name: "x", reaction: "clap" }] });
    expect(theirs).toMatchObject({ friendId: "f", myReaction: "heart", reactors: null, detail: null });
    expect(readNewsRow({ news_id: "n", display_name: "x", kind: "apps", value: 1, event_date: "2026-12-08", updated_at: "x" })).toBeNull();
  });

  it("asks by ID and reads the person's own ID", async () => {
    const { client: rpcClient, rpc } = client({ data: [{ status: "requested", friend_id: "r", display_name: "Hana" }], error: null });
    await addFriendByHandle("hana", rpcClient);
    expect(rpc).toHaveBeenCalledWith("add_friend_by_handle", { friend_handle: "hana" });
    expect(await ensureFriendHandle(client({ data: [{ handle: "ari", accepts_requests: false }], error: null }).client)).toEqual({ ok: true, data: { handle: "ari", acceptsRequests: false } });
    expect(await ensureFriendHandle(client({ data: [], error: null }).client)).toEqual({ ok: false, reason: "error" });
  });

  it("reads when a limited ID can change again", async () => {
    const limited = client({ data: [{ status: "limited", handle: null, available_at: "2027-01-09T12:00:00Z" }], error: null });
    expect(await setFriendHandle("ari.k", limited.client)).toEqual({ kind: "done", status: "limited", handle: null, availableAt: "2027-01-09T12:00:00Z" });
    expect(limited.rpc).toHaveBeenCalledWith("set_friend_handle", { new_handle: "ari.k" });
    const odd = client({ data: [{ status: "limited", handle: null, available_at: "soon" }], error: null });
    expect(await setFriendHandle("ari.k", odd.client)).toEqual({ kind: "done", status: "limited", handle: null, availableAt: null });
  });

  it("sends preferences, reactions and record runs as the server expects", async () => {
    const { client: rpcClient, rpc } = client({ data: true, error: null });
    await setFriendPreferences("f", { hideMyFocus: true }, rpcClient);
    await reactToFriendNews("n", null, rpcClient);
    await postFriendFocusRun("2026-12-08", 134.9, 14, rpcClient);
    expect(await postFriendFocusRun("2026-12-08", 10, 7, rpcClient)).toBe(false);
    expect(rpc.mock.calls).toEqual([
      ["set_friend_preferences", { friend_id: "f", hide_my_focus: true, mute_news: null }],
      ["react_to_friend_news", { news_id: "n", reaction: null }],
      ["post_friend_focus_run", { run_date: "2026-12-08", run_minutes: 134, record_days: 14 }],
    ]);
  });

  it("maps a sent request and an accepted one waiting the other way", async () => {
    expect(await addFriendByHandle("minji", client({ data: [{ status: "requested", friend_id: "r", display_name: "Hana" }], error: null }).client))
      .toEqual({ kind: "done", status: "requested", friendId: "r", displayName: "Hana" });
    expect(await respondFriendRequest("r", true, client({ data: [{ status: "added", friend_id: "r", display_name: "Hana" }], error: null }).client))
      .toEqual({ kind: "done", status: "added", friendId: "r", displayName: "Hana" });
  });
});
