import { describe, expect, it, vi } from "vitest";
import type { FriendsClient } from "./friendsService";
import { addFriendByCode, fetchFriendsWeek, MAX_DAY_FOCUS_SECONDS, publishFriendFocusWeek, readFriendWeekRow, removeFriend } from "./friendsService";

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
    expect(await addFriendByCode("DRIFTY-1", client({ data: [{ status: "added", friend_id: "f", display_name: "Minji" }], error: null }).client))
      .toEqual({ kind: "done", status: "added", friendId: "f", displayName: "Minji" });
    expect(await addFriendByCode("DRIFTY-1", client({ data: { status: "own_code" }, error: null }).client))
      .toEqual({ kind: "done", status: "own_code", friendId: null, displayName: null });
    expect(await addFriendByCode("DRIFTY-1", client({ data: { status: "surprise" }, error: null }).client)).toEqual({ kind: "failed", reason: "error" });
    expect(await addFriendByCode("DRIFTY-1", client({ data: null, error: { code: "42501", message: "permission denied" } }).client)).toEqual({ kind: "failed", reason: "sign_in_required" });
  });

  it("reports a failed load and a refused removal", async () => {
    expect(await fetchFriendsWeek(client({ data: null, error: { message: "boom" } }).client)).toEqual({ ok: false, reason: "error" });
    expect(await removeFriend("f", client({ data: false, error: null }).client)).toBe(false);
    expect(await removeFriend("f", client({ data: true, error: null }).client)).toBe(true);
  });
});

