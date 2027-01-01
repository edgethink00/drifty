// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { friendWeekDays } from "./friendsModel";
import type { FriendsClient } from "./friendsService";
import { useFriendsController } from "./useFriendsController";

const END = "2026-12-08";
const days = friendWeekDays(END).map((day) => ({ day, focusSeconds: 3600 }));

function fakeClient(friendRows: unknown[], extra: Record<string, unknown> = {}) {
  const rpc = vi.fn(async (name: string) => {
    if (name === "get_friends_week") return { data: friendRows, error: null };
    if (name in extra) return { data: extra[name], error: null };
    if (name.startsWith("get_")) return { data: [], error: null };
    return { data: true, error: null };
  });
  return { client: { rpc } as unknown as FriendsClient, rpc };
}

const options = (client: FriendsClient) => ({
  enabled: true,
  isSignedIn: true,
  previewScenario: null,
  windowEndDay: END,
  language: "en" as const,
  selfDays: days,
  selfDisplayName: "Ari",
  client,
});

const minjiRow = { friend_id: "f1", display_name: "Minji", window_end_date: END, day_focus_seconds: [0, 0, 0, 0, 0, 0, 60], updated_at: null };

describe("useFriendsController", () => {
  it("publishes the person's week only once they have a friend, and not again for the same week", async () => {
    const lonely = fakeClient([]);
    const alone = renderHook(() => useFriendsController(options(lonely.client)));
    await waitFor(() => expect(alone.result.current.status).toBe("ready"));
    expect(lonely.rpc).not.toHaveBeenCalledWith("publish_friend_focus_week", expect.anything());

    const friendly = fakeClient([minjiRow]);
    const view = renderHook(() => useFriendsController(options(friendly.client)));
    await waitFor(() => expect(view.result.current.friends).toHaveLength(1));
    await waitFor(() => expect(friendly.rpc).toHaveBeenCalledWith("publish_friend_focus_week", expect.objectContaining({ display_name: "Ari", window_end_date: END })));
    view.rerender();
    expect(friendly.rpc.mock.calls.filter(([name]) => name === "publish_friend_focus_week")).toHaveLength(1);
  });

  it("loads requests and emoji with the list, and drops an answered request", async () => {
    const { client, rpc } = fakeClient([minjiRow], {
      get_friend_requests: [{ request_id: "r1", direction: "incoming", display_name: "Hana", avatar_url: null, created_at: null }],
      get_friend_cheers: [{ friend_id: "f1", my_reaction: null, day_reactions: [], week_reactions: [{ reaction: "fire", count: 1 }], latest_at: null }],
      respond_friend_request: [{ status: "declined", friend_id: null, display_name: "Hana" }],
    });
    const view = renderHook(() => useFriendsController(options(client)));
    await waitFor(() => expect(view.result.current.requests).toHaveLength(1));
    expect(view.result.current.cheers.get("f1")?.week).toEqual([{ reaction: "fire", count: 1 }]);
    expect(rpc).toHaveBeenCalledWith("get_friend_cheers", { window_end_date: END });
    await act(async () => {
      expect(await view.result.current.respondRequest("r1", false)).toMatchObject({ kind: "done", status: "declined" });
    });
    expect(rpc).toHaveBeenCalledWith("respond_friend_request", { request_id: "r1", accept: false });
    expect(view.result.current.requests).toEqual([]);
  });

  it("shows an emoji at once and takes it back if the server refuses", async () => {
    const { client, rpc } = fakeClient([minjiRow], { get_friend_cheers: [{ friend_id: "f1", my_reaction: null, day_reactions: [], week_reactions: [{ reaction: "fire", count: 1 }] }], cheer_friend: false });
    const view = renderHook(() => useFriendsController(options(client)));
    await waitFor(() => expect(view.result.current.cheers.size).toBe(1));
    let pending: Promise<boolean> | null = null;
    act(() => {
      pending = view.result.current.cheer("f1", "clap");
    });
    expect(view.result.current.cheers.get("f1")).toEqual({ myReaction: "clap", day: [{ reaction: "clap", count: 1 }], week: [{ reaction: "clap", count: 1 }, { reaction: "fire", count: 1 }] });
    await act(async () => {
      expect(await pending).toBe(false);
    });
    expect(rpc).toHaveBeenCalledWith("cheer_friend", { friend_id: "f1", cheer_date: END, reaction: "clap" });
    expect(view.result.current.cheers.get("f1")).toEqual({ myReaction: null, day: [], week: [{ reaction: "fire", count: 1 }] });
  });

  it("sends quick presses on one friend in order and falls back to the last one kept", async () => {
    const answers: ((value: unknown) => void)[] = [];
    const rpc = vi.fn((name: string) => name === "cheer_friend"
      ? new Promise((resolve) => { answers.push(resolve); })
      : Promise.resolve({ data: name === "get_friends_week" ? [minjiRow] : name.startsWith("get_") ? [] : true, error: null }));
    const client = { rpc } as unknown as FriendsClient;
    const view = renderHook(() => useFriendsController(options(client)));
    await waitFor(() => expect(view.result.current.status).toBe("ready"));
    act(() => void view.result.current.cheer("f1", "clap"));
    act(() => void view.result.current.cheer("f1", "heart"));
    expect(view.result.current.cheers.get("f1")?.myReaction).toBe("heart");
    await waitFor(() => expect(answers).toHaveLength(1));
    await act(async () => answers[0]?.({ data: true, error: null }));
    await waitFor(() => expect(answers).toHaveLength(2));
    await act(async () => answers[1]?.({ data: false, error: null }));
    expect(view.result.current.cheers.get("f1")?.myReaction).toBe("clap");
  });

  it("hides my focus from one friend", async () => {
    const { client, rpc } = fakeClient([minjiRow]);
    const view = renderHook(() => useFriendsController(options(client)));
    await waitFor(() => expect(view.result.current.friends).toHaveLength(1));
    await act(async () => {
      await view.result.current.setHidesMyFocus("f1", true);
    });
    expect(rpc).toHaveBeenCalledWith("set_friend_preferences", { friend_id: "f1", hide_my_focus: true });
    expect(view.result.current.friends[0]?.hidesMyFocus).toBe(true);
  });

  it("loads the person's ID and asks by a typed ID or email", async () => {
    const { client, rpc } = fakeClient([minjiRow], {
      ensure_friend_handle: [{ handle: "ari", accepts_requests: true }],
      add_friend_by_handle: [{ status: "requested", friend_id: "r1", display_name: null }],
      add_friend_by_email: [{ status: "requested", friend_id: "r2", display_name: null }],
    });
    const view = renderHook(() => useFriendsController(options(client)));
    await waitFor(() => expect(view.result.current.me).toEqual({ handle: "ari", acceptsRequests: true }));
    await act(async () => {
      expect(await view.result.current.addFriend("x")).toEqual({ kind: "invalid" });
      expect(await view.result.current.addFriend("  @Hana ")).toMatchObject({ kind: "done", status: "requested", target: { kind: "handle", handle: "hana" } });
      expect(await view.result.current.addFriend("Jun@Example.com")).toMatchObject({ kind: "done", status: "requested", target: { kind: "email", email: "jun@example.com" } });
    });
    expect(rpc).toHaveBeenCalledWith("add_friend_by_handle", { friend_handle: "hana" });
    expect(rpc).toHaveBeenCalledWith("add_friend_by_email", { friend_email: "jun@example.com" });
  });


  it("lets the server mail a new email request in the app's language, and keeps the request when that fails", async () => {
    let status = "requested";
    const rpc = vi.fn(async (name: string) => ({ data: name.startsWith("add_friend_by_") ? [{ status, friend_id: "r9", display_name: null }] : [], error: null }));
    const invoke = vi.fn(async () => { throw new Error("offline"); });
    const mailing = { rpc, functions: { invoke } } as unknown as FriendsClient;
    const view = renderHook(() => useFriendsController({ ...options(mailing), language: "ko" }));
    await waitFor(() => expect(view.result.current.status).toBe("ready"));
    await act(async () => {
      expect(await view.result.current.addFriend("Jun@Example.com")).toMatchObject({ kind: "done", status: "requested" });
    });
    expect(invoke.mock.calls).toEqual([["friend-request-mail", { body: { requestId: "r9", locale: "ko" } }]]);
    await act(async () => { await view.result.current.addFriend("hana"); });
    status = "already_requested";
    await act(async () => { await view.result.current.addFriend("jun@example.com"); });
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it("reads a refused session as signed out", async () => {
    const rpc = vi.fn(async () => ({ data: null, error: { code: "28000", message: "Sign in with a full Drifty account to use friends." } }));
    const refused = { rpc } as unknown as FriendsClient;
    const view = renderHook(() => useFriendsController(options(refused)));
    await waitFor(() => expect(view.result.current.status).toBe("signed-out"));
  });
});
