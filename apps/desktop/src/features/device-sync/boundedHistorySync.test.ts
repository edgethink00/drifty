import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ invoke: vi.fn(), build: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke }));
vi.mock("./deviceSyncApi", () => ({ buildBoundedHistoryRequest: mocks.build }));

const scope = { account: "owner", device: "device", generation: 2 };
const request = { url: "https://example.supabase.co/functions/v1/sync-activity" };

describe("exact deletion transport", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useRealTimers();
    mocks.invoke.mockReset();
    mocks.build.mockReset().mockResolvedValue(request);
  });

  it("asks every cycle while supported, but only hourly once the server says no", async () => {
    vi.useFakeTimers();
    const { receiveBoundedHistoryCuts, isBoundedHistoryUnsupported } = await import("./boundedHistorySync");
    mocks.invoke.mockResolvedValueOnce("changed").mockResolvedValueOnce("unchanged").mockResolvedValueOnce("unsupported");
    expect(await receiveBoundedHistoryCuts(scope)).toBe(true);
    expect(await receiveBoundedHistoryCuts(scope)).toBe(false);
    expect(await receiveBoundedHistoryCuts(scope)).toBe(false);
    expect(isBoundedHistoryUnsupported("owner")).toBe(true);
    expect(isBoundedHistoryUnsupported("another")).toBe(false);
    await receiveBoundedHistoryCuts(scope);
    expect(mocks.invoke).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(60 * 60 * 1000);
    mocks.invoke.mockResolvedValueOnce("unchanged");
    await receiveBoundedHistoryCuts(scope);
    expect(mocks.invoke).toHaveBeenCalledTimes(4);
    expect(isBoundedHistoryUnsupported("owner")).toBe(false);
  });

  it("a failed request does not count as an unsupported server", async () => {
    const { receiveBoundedHistoryCuts, isBoundedHistoryUnsupported } = await import("./boundedHistorySync");
    mocks.invoke.mockRejectedValueOnce("recent_history_unavailable");
    await expect(receiveBoundedHistoryCuts(scope)).rejects.toBe("recent_history_unavailable");
    expect(isBoundedHistoryUnsupported("owner")).toBe(false);
  });

  it("never submits after the account changed while the session was read", async () => {
    const { deleteBoundedHistory } = await import("./boundedHistorySync");
    await expect(deleteBoundedHistory("id", scope, () => false)).rejects.toThrow("scope changed");
    expect(mocks.invoke).not.toHaveBeenCalled();
    mocks.invoke.mockResolvedValueOnce("deviceUnsupported");
    await expect(deleteBoundedHistory("id", scope, () => true)).resolves.toBe("deviceUnsupported");
    expect(mocks.invoke).toHaveBeenCalledWith("confirm_recent_history_selection", { id: "id", sync: request });
  });
});
