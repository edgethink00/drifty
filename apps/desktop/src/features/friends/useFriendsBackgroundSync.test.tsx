// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FriendsClient } from "./friendsService";
import { useFriendsBackgroundSync } from "./useFriendsBackgroundSync";

const DAY = "2026-12-08";

function fakeClient(publishResult: boolean, extra: Record<string, unknown> = {}) {
  const rpc = vi.fn(async (name: string) => {
    if (name === "publish_friend_focus_week") return { data: publishResult, error: null };
    if (name in extra) return { data: extra[name], error: null };
    if (name.startsWith("get_")) return { data: [], error: null };
    return { data: true, error: null };
  });
  return { client: { rpc } as unknown as FriendsClient, rpc };
}

function callsOf(rpc: ReturnType<typeof vi.fn>, name: string): unknown[] {
  return (rpc.mock.calls as unknown as [string, unknown][]).filter(([called]) => called === name).map(([, args]) => args);
}

function publishes(rpc: ReturnType<typeof vi.fn>) {
  return callsOf(rpc, "publish_friend_focus_week");
}

describe("useFriendsBackgroundSync", () => {
  afterEach(() => window.localStorage.clear());

  it("publishes today alone, at once on crossing an hour step and otherwise at most every 15 minutes", async () => {
    let now = 1_000_000;
    const { client, rpc } = fakeClient(true);
    const view = renderHook((props: { seconds: number }) => useFriendsBackgroundSync({ enabled: true, day: DAY, focusSecondsToday: props.seconds, displayName: "Ari", client, now: () => now }), { initialProps: { seconds: 1200 } });
    await waitFor(() => expect(publishes(rpc)).toHaveLength(1));
    expect(publishes(rpc)[0]).toMatchObject({ window_end_date: DAY, day_focus_seconds: [1200] });
    now += 60_000;
    view.rerender({ seconds: 1500 });
    await Promise.resolve();
    expect(publishes(rpc)).toHaveLength(1);
    now += 60_000;
    view.rerender({ seconds: 3700 });
    await waitFor(() => expect(publishes(rpc)).toHaveLength(2));
    now += 16 * 60_000;
    view.rerender({ seconds: 3900 });
    await waitFor(() => expect(publishes(rpc)).toHaveLength(3));
  });

  it("waits an hour after the server says there are no friends", async () => {
    let now = 1_000_000;
    const { client, rpc } = fakeClient(false);
    const view = renderHook((props: { seconds: number }) => useFriendsBackgroundSync({ enabled: true, day: DAY, focusSecondsToday: props.seconds, displayName: null, client, now: () => now }), { initialProps: { seconds: 1200 } });
    await waitFor(() => expect(publishes(rpc)).toHaveLength(1));
    await Promise.resolve();
    now += 20 * 60_000;
    view.rerender({ seconds: 2000 });
    await Promise.resolve();
    expect(publishes(rpc)).toHaveLength(1);
  });

  it("posts a record run once and again only after ten more minutes", async () => {
    const { client, rpc } = fakeClient(true);
    const view = renderHook(() => useFriendsBackgroundSync({ enabled: true, day: DAY, focusSecondsToday: null, displayName: null, client }));
    view.result.current.reportRecordRun({ day: DAY, runSeconds: 30 * 60, recordDays: 7 });
    view.result.current.reportRecordRun({ day: DAY, runSeconds: 35 * 60, recordDays: 7 });
    view.result.current.reportRecordRun({ day: DAY, runSeconds: 41 * 60, recordDays: 14 });
    expect(callsOf(rpc, "post_friend_focus_run")).toEqual([
      { run_date: DAY, run_minutes: 30, record_days: 7 },
      { run_date: DAY, run_minutes: 41, record_days: 14 },
    ]);
  });

  it("raises one dot for waiting requests until Friends is opened that day", async () => {
    const { client } = fakeClient(true, { get_friend_requests: [{ request_id: "r1", direction: "incoming", display_name: "Hana" }] });
    const view = renderHook(() => useFriendsBackgroundSync({ enabled: true, day: DAY, focusSecondsToday: null, displayName: null, client }));
    await waitFor(() => expect(view.result.current.attention).toBe(true));
    let before: number | null = 0;
    act(() => {
      before = view.result.current.markSeen();
    });
    expect(before).toBeNull();
    expect(view.result.current.attention).toBe(false);
  });
});
