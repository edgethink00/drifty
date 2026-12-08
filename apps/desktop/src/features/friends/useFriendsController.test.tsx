// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { friendWeekDays } from "./friendsModel";
import type { FriendsClient } from "./friendsService";
import { useFriendsController } from "./useFriendsController";

const END = "2026-12-08";
const days = friendWeekDays(END).map((day) => ({ day, focusSeconds: 3600 }));

function fakeClient(friendRows: unknown[]) {
  const rpc = vi.fn(async (name: string) => {
    if (name === "get_friends_week") return { data: friendRows, error: null };
    if (name === "get_friend_suggestions") return { data: [], error: null };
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

describe("useFriendsController", () => {
  it("publishes the person's week only once they have a friend, and not again for the same week", async () => {
    const lonely = fakeClient([]);
    const alone = renderHook(() => useFriendsController(options(lonely.client)));
    await waitFor(() => expect(alone.result.current.status).toBe("ready"));
    expect(lonely.rpc).not.toHaveBeenCalledWith("publish_friend_focus_week", expect.anything());

    const friendly = fakeClient([{ friend_id: "f1", display_name: "Minji", window_end_date: END, day_focus_seconds: [0, 0, 0, 0, 0, 0, 60], updated_at: null }]);
    const view = renderHook(() => useFriendsController(options(friendly.client)));
    await waitFor(() => expect(view.result.current.friends).toHaveLength(1));
    await waitFor(() => expect(friendly.rpc).toHaveBeenCalledWith("publish_friend_focus_week", expect.objectContaining({ display_name: "Ari", window_end_date: END })));
    view.rerender();
    expect(friendly.rpc.mock.calls.filter(([name]) => name === "publish_friend_focus_week")).toHaveLength(1);
  });

  it("reads a refused session as signed out", async () => {
    const rpc = vi.fn(async () => ({ data: null, error: { code: "28000", message: "Sign in with a full Drifty account to use friends." } }));
    const refused = { rpc } as unknown as FriendsClient;
    const view = renderHook(() => useFriendsController(options(refused)));
    await waitFor(() => expect(view.result.current.status).toBe("signed-out"));
  });
});

