// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FriendsClient } from "./friendsService";
import { useFriendsInvited } from "./useFriendsInvited";

const INCOMING = { request_id: "r1", direction: "incoming", display_name: "Hana" };
const OUTGOING = { request_id: "r2", direction: "outgoing", display_name: "someone@example.com" };
const FRIEND = { friend_id: "f1", display_name: "Hana", hides_my_focus: false };

function fakeServer(answer: { friends?: unknown[]; requests?: unknown[]; fails?: boolean }) {
  const state = { ...answer };
  const rpc = vi.fn(async (name: string) => {
    if (state.fails) return { data: null, error: { message: "offline" } };
    if (name === "get_friends_week") return { data: state.friends ?? [], error: null };
    if (name === "get_friend_requests") return { data: state.requests ?? [], error: null };
    return { data: null, error: { message: "unexpected " + name } };
  });
  return { client: { rpc } as unknown as FriendsClient, rpc, state };
}

function open(client: FriendsClient, props: Partial<{ enabled: boolean; accountId: string | null; isFriendsOpen: boolean }> = {}) {
  return renderHook((next: Partial<{ enabled: boolean; accountId: string | null; isFriendsOpen: boolean }>) => useFriendsInvited({ enabled: true, accountId: "a1", isFriendsOpen: false, client, ...next }), { initialProps: props });
}

describe("useFriendsInvited", () => {
  afterEach(() => window.localStorage.clear());

  it("opens Friends for a request that waits and only reads to find out", async () => {
    const { client, rpc } = fakeServer({ requests: [INCOMING] });
    const view = open(client);
    expect(view.result.current).toBe("none");
    await waitFor(() => expect(view.result.current).toBe("asked"));
    expect(new Set(rpc.mock.calls.map(([name]) => name))).toEqual(new Set(["get_friends_week", "get_friend_requests"]));
  });

  it("stays closed for someone nobody asked, also when they asked someone", async () => {
    const { client, rpc } = fakeServer({ requests: [OUTGOING] });
    const view = open(client);
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(2));
    await Promise.resolve();
    expect(view.result.current).toBe("none");
  });

  it("asks nothing while signed out or offline", () => {
    const { client, rpc } = fakeServer({ requests: [INCOMING] });
    const view = open(client, { enabled: false, accountId: null });
    view.rerender({ enabled: false, accountId: "a1" });
    expect(view.result.current).toBe("none");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("is open from the first frame of the next launch, for that account only", async () => {
    const first = open(fakeServer({ friends: [FRIEND] }).client);
    await waitFor(() => expect(first.result.current).toBe("friend"));
    first.unmount();
    const offline = fakeServer({ fails: true });
    const next = open(offline.client);
    expect(next.result.current).toBe("friend");
    await waitFor(() => expect(offline.rpc).toHaveBeenCalledTimes(2));
    expect(next.result.current).toBe("friend");
    next.rerender({ accountId: "a2" });
    expect(next.result.current).toBe("none");
  });

  it("asks again a minute after a failed read", async () => {
    vi.useFakeTimers();
    try {
      const { client, rpc, state } = fakeServer({ requests: [INCOMING], fails: true });
      const view = open(client);
      await act(() => vi.advanceTimersByTimeAsync(59_000));
      expect(rpc).toHaveBeenCalledTimes(2);
      state.fails = false;
      await act(() => vi.advanceTimersByTimeAsync(1_000));
      expect(view.result.current).toBe("asked");
      await act(() => vi.advanceTimersByTimeAsync(60 * 60_000));
      expect(rpc).toHaveBeenCalledTimes(4);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the page after its last request is declined and closes it once the person leaves", async () => {
    const { client, rpc, state } = fakeServer({ requests: [INCOMING] });
    const view = open(client);
    await waitFor(() => expect(view.result.current).toBe("asked"));
    state.requests = [];
    view.rerender({ isFriendsOpen: true });
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(4));
    await Promise.resolve();
    expect(view.result.current).toBe("asked");
    view.rerender({ isFriendsOpen: false });
    await waitFor(() => expect(view.result.current).toBe("none"));
  });

  it("knows a friend from a request once it is accepted", async () => {
    const { client, state } = fakeServer({ requests: [INCOMING] });
    const view = open(client, { isFriendsOpen: true });
    await waitFor(() => expect(view.result.current).toBe("asked"));
    state.requests = [];
    state.friends = [FRIEND];
    view.rerender({ isFriendsOpen: false });
    await waitFor(() => expect(view.result.current).toBe("friend"));
  });
});
