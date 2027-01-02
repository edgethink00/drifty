// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useBackgroundLeaderboardUpdate } from "./useBackgroundLeaderboardUpdate";

describe("useBackgroundLeaderboardUpdate", () => {
  it("returns at once and shares one follow-up that uses the latest update", async () => {
    let finishFirst = () => {};
    const first = vi.fn(() => new Promise<void>((resolve) => { finishFirst = resolve; }));
    const latest = vi.fn(async () => undefined);
    const { result, rerender } = renderHook(({ update }) => useBackgroundLeaderboardUpdate(update), {
      initialProps: { update: first as () => Promise<void> },
    });
    const request = result.current;

    expect(request()).toBeUndefined();
    request();
    request();
    expect(first).toHaveBeenCalledTimes(1);

    rerender({ update: latest });
    expect(result.current).not.toBe(request);
    expect(latest).not.toHaveBeenCalled();
    await act(async () => finishFirst());
    expect(first).toHaveBeenCalledTimes(1);
    expect(latest).toHaveBeenCalledTimes(1);
  });

  it("runs again after an update fails", async () => {
    const update = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(undefined);
    const { result } = renderHook(() => useBackgroundLeaderboardUpdate(update));

    await act(async () => result.current());
    await act(async () => result.current());
    expect(update).toHaveBeenCalledTimes(2);
  });
});
