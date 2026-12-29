// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { trackerClient } from "../../lib/api/trackerClient";
import { receiveBoundedHistoryCuts } from "./boundedHistorySync";
import { fetchSyncDevices } from "./deviceSyncApi";
import { IDLE_DEVICE_SYNC_STATUS } from "./deviceSyncTypes";
import { DEVICE_SYNC_CYCLE_INTERVAL_MS, useDeviceSyncController } from "./useDeviceSyncController";

const engineMocks = vi.hoisted(() => ({
  runSyncCycle: vi.fn(),
}));

vi.mock("./deviceSyncEngine", () => ({
  runSyncCycle: engineMocks.runSyncCycle,
  SYNC_DEVICE_ID_KEY: "sync.deviceId",
  SYNC_GENERATION_KEY: "sync.generation",
}));
vi.mock("../../lib/api/previewData", () => ({ shouldUsePreviewData: () => false }));
vi.mock("../../lib/api/trackerClient", () => ({
  trackerClient: {
    getSyncState: vi.fn(async () => ({ state: { "sync.generation": "1" } })),
    setSyncState: vi.fn(async () => {}),
    purgeRemoteSegments: vi.fn(async () => {}),
  },
}));
vi.mock("./deviceSyncApi", () => ({
  DeviceSyncHttpError: class DeviceSyncHttpError extends Error {
    readonly code: string | null = null;
    readonly syncGeneration: number | null = null;
  },
  fetchSyncDevices: vi.fn(async () => ({ deviceId: "device-1", devices: [], syncStatus: "active", syncGeneration: 1, serverTime: "2026-10-05T00:00:00Z" })),
  fetchSyncedDeletionsPage: vi.fn(),
  fetchSyncedSegmentsPage: vi.fn(),
  pushSyncBatch: vi.fn(),
}));
vi.mock("./boundedHistorySync", () => ({ receiveBoundedHistoryCuts: vi.fn(async () => false) }));
vi.mock("./deviceSyncAccountScope", () => ({
  prepareDeviceSyncAccountScope: vi.fn(async () => {}),
  suspendDeviceSyncAccountScope: vi.fn(),
}));
vi.mock("./deviceSyncPurgeState", () => ({
  buildSyncStateAfterCloudPurge: vi.fn(() => ({})),
}));
vi.mock("./deviceSyncState", async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>();
  return { ...original };
});

describe("useDeviceSyncController", () => {
  beforeEach(() => {
    window.localStorage.clear();
    engineMocks.runSyncCycle.mockReset();
    vi.mocked(fetchSyncDevices).mockReset().mockResolvedValue({ deviceId: "device-1", devices: [], syncStatus: "active", syncGeneration: 1, serverTime: "2026-10-05T00:00:00Z" });
  });

  it("omits this computer before a cycle finishes, retains other labels while paused, and hides them on account change", async () => {
    vi.mocked(fetchSyncDevices).mockResolvedValue({ deviceId: "device-1", devices: [
      { id: "device-1", label: "This Mac", isCurrent: false, isActive: true, revokedAt: null },
      { id: "pc", label: "Windows PC", isCurrent: false, isActive: true, revokedAt: null },
    ], syncStatus: "active", syncGeneration: 1, serverTime: "2026-10-05T00:00:00Z" });
    engineMocks.runSyncCycle.mockImplementation(() => new Promise(() => {}));
    const { result, rerender } = renderHook((props: { account: string | null; active: boolean }) => useDeviceSyncController({
      syncActive: props.active, syncAccountId: props.account, userScopeKey: props.account ?? "guest",
    }), { initialProps: { account: "account-a" as string | null, active: true } });
    await waitFor(() => expect([...result.current.deviceLabelById]).toEqual([["pc", "Windows PC"]]));
    expect(result.current.status.deviceId).toBeNull();
    rerender({ account: "account-a", active: false });
    expect([...result.current.deviceLabelById]).toEqual([["pc", "Windows PC"]]);
    rerender({ account: "account-b", active: false });
    expect(result.current.deviceLabelById.size).toBe(0);
    rerender({ account: null, active: false });
    expect(result.current.deviceLabelById.size).toBe(0);
  });

  it("ignores a late device-list response after switching accounts", async () => {
    let finishFetch: ((response: Awaited<ReturnType<typeof fetchSyncDevices>>) => void) | undefined;
    vi.mocked(fetchSyncDevices).mockImplementation(() => new Promise((resolve) => { finishFetch = resolve; }));
    const { result, rerender } = renderHook((props: { account: string; active: boolean }) => useDeviceSyncController({
      syncActive: props.active, syncAccountId: props.account, userScopeKey: props.account,
    }), { initialProps: { account: "account-a", active: true } });
    await waitFor(() => expect(fetchSyncDevices).toHaveBeenCalled());
    rerender({ account: "account-b", active: false });
    await act(async () => { finishFetch?.({ deviceId: "device-1", devices: [{ id: "pc", label: "Account A PC", isCurrent: false, isActive: true, revokedAt: null }], syncStatus: "active", syncGeneration: 1, serverTime: "2026-10-05T00:00:00Z" }); });
    expect(result.current.deviceLabelById.size).toBe(0);
    expect(engineMocks.runSyncCycle).not.toHaveBeenCalled();
  });


  it("uses the ending device list for names after records arrive", async () => {
    const device = { id: "pc", label: "Office PC", isCurrent: false, isActive: true, revokedAt: null };
    const before = { deviceId: "device-1", devices: [device], syncStatus: "active" as const, syncGeneration: 1, serverTime: "2026-10-05T00:00:00Z" };
    vi.mocked(fetchSyncDevices).mockResolvedValueOnce(before).mockResolvedValue({
      ...before, devices: [{ ...device, label: "Renamed PC" }, { ...device, id: "laptop", label: "Laptop" }],
    });
    engineMocks.runSyncCycle.mockResolvedValue({ status: IDLE_DEVICE_SYNC_STATUS, pulledCount: 2, pullCaughtUp: true });
    const applied = vi.fn();
    const { result } = renderHook(() => useDeviceSyncController({
      syncActive: true, syncAccountId: "account-1", userScopeKey: "user-1", onRemoteSegmentsApplied: applied,
    }));
    await waitFor(() => expect(applied).toHaveBeenCalledWith(2));
    expect([...result.current.deviceLabelById]).toEqual([["pc", "Renamed PC"], ["laptop", "Laptop"]]);
    expect(fetchSyncDevices).toHaveBeenCalledTimes(2);
  });

  it("discards the pulled result if a cloud purge changed the generation during sync", async () => {
    const before = { deviceId: "device-1", devices: [], syncStatus: "active" as const, syncGeneration: 1, serverTime: "2026-10-05T00:00:00Z" };
    vi.mocked(fetchSyncDevices).mockResolvedValueOnce(before).mockResolvedValue({ ...before, syncGeneration: 2 });
    vi.mocked(trackerClient.purgeRemoteSegments).mockClear();
    engineMocks.runSyncCycle.mockResolvedValue({ status: IDLE_DEVICE_SYNC_STATUS, pulledCount: 2, pullCaughtUp: true });
    const applied = vi.fn();
    renderHook(() => useDeviceSyncController({
      syncActive: true, syncAccountId: "account-1", userScopeKey: "user-1", onRemoteSegmentsApplied: applied,
    }));
    await waitFor(() => expect(applied).toHaveBeenCalledWith(0));
    expect(trackerClient.purgeRemoteSegments).toHaveBeenCalledTimes(1);
    expect(applied).not.toHaveBeenCalledWith(2);
    expect(fetchSyncDevices).toHaveBeenCalledTimes(2);
  });

  it("skips the routine pull on a computer alone on the account and resumes it when another joins", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      engineMocks.runSyncCycle.mockResolvedValue({ status: IDLE_DEVICE_SYNC_STATUS, pulledCount: 0, pullCaughtUp: true });
      renderHook(() => useDeviceSyncController({ syncActive: true, userScopeKey: "user-1", syncAccountId: "account-1" }));
      await waitFor(() => expect(engineMocks.runSyncCycle).toHaveBeenCalledTimes(1));
      expect(engineMocks.runSyncCycle.mock.calls[0].slice(1)).toEqual(["startup", { skipPull: false }]);
      expect(fetchSyncDevices).toHaveBeenCalledTimes(2);

      await act(async () => { await vi.advanceTimersByTimeAsync(DEVICE_SYNC_CYCLE_INTERVAL_MS); });
      await waitFor(() => expect(engineMocks.runSyncCycle).toHaveBeenCalledTimes(2));
      expect(engineMocks.runSyncCycle.mock.calls[1].slice(1)).toEqual(["interval", { skipPull: true }]);
      expect(fetchSyncDevices).toHaveBeenCalledTimes(4);

      vi.mocked(fetchSyncDevices).mockResolvedValue({ deviceId: "device-1", devices: [
        { id: "device-1", label: "This Mac", isCurrent: true, isActive: true, revokedAt: null },
        { id: "pc", label: "Windows PC", isCurrent: false, isActive: true, revokedAt: null },
      ], syncStatus: "active", syncGeneration: 1, serverTime: "2026-10-05T00:00:00Z" });
      await act(async () => { await vi.advanceTimersByTimeAsync(DEVICE_SYNC_CYCLE_INTERVAL_MS); });
      await waitFor(() => expect(engineMocks.runSyncCycle).toHaveBeenCalledTimes(3));
      expect(engineMocks.runSyncCycle.mock.calls[2].slice(1)).toEqual(["interval", { skipPull: false }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ["signing out", { active: false, account: null }],
    ["turning sync off", { active: false, account: "account-1" }],
  ])("pulls again after %s and back, even when the next start is paced out", async (_, stopped) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      engineMocks.runSyncCycle.mockResolvedValue({ status: IDLE_DEVICE_SYNC_STATUS, pulledCount: 0, pullCaughtUp: true });
      const running = { active: true, account: "account-1" as string | null };
      const { rerender } = renderHook((props: { active: boolean; account: string | null }) => useDeviceSyncController({
        syncActive: props.active, syncAccountId: props.account, userScopeKey: "user-1",
      }), { initialProps: running });
      await waitFor(() => expect(window.localStorage.length).toBeGreaterThan(0));
      expect(engineMocks.runSyncCycle).toHaveBeenCalledTimes(1);

      // Stopping removes the rows other computers sent, so the earlier pull no longer stands for anything.
      rerender(stopped);
      rerender(running);
      expect(engineMocks.runSyncCycle).toHaveBeenCalledTimes(1);
      await act(async () => { await vi.advanceTimersByTimeAsync(DEVICE_SYNC_CYCLE_INTERVAL_MS); });
      await waitFor(() => expect(engineMocks.runSyncCycle).toHaveBeenCalledTimes(2));
      expect(engineMocks.runSyncCycle.mock.calls[1].slice(1)).toEqual(["interval", { skipPull: false }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps pulling until a full pull has finished in this launch", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      engineMocks.runSyncCycle.mockResolvedValue({ status: IDLE_DEVICE_SYNC_STATUS, pulledCount: 3, pullCaughtUp: false });
      renderHook(() => useDeviceSyncController({ syncActive: true, userScopeKey: "user-1", syncAccountId: "account-1" }));
      await waitFor(() => expect(engineMocks.runSyncCycle).toHaveBeenCalledTimes(1));
      await act(async () => { await vi.advanceTimersByTimeAsync(DEVICE_SYNC_CYCLE_INTERVAL_MS); });
      await waitFor(() => expect(engineMocks.runSyncCycle).toHaveBeenCalledTimes(2));
      expect(engineMocks.runSyncCycle.mock.calls[1].slice(1)).toEqual(["interval", { skipPull: false }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("finishes ordinary sync but reports a deletion that is still waiting here", async () => {
    const scope = { account: "account-1", device: "device-1", generation: 1 };
    vi.mocked(receiveBoundedHistoryCuts).mockRejectedValueOnce(new Error("cut waiting")).mockResolvedValueOnce(true);
    engineMocks.runSyncCycle.mockImplementation(async (deps: { receiveBoundedHistory: (value: typeof scope) => Promise<void> }) => {
      await deps.receiveBoundedHistory(scope);
      return { status: { ...IDLE_DEVICE_SYNC_STATUS, enabled: true }, pulledCount: 2, pullCaughtUp: true };
    });
    const applied = vi.fn();
    const { result } = renderHook(() => useDeviceSyncController({
      syncActive: true, syncAccountId: "account-1", userScopeKey: "user-1", onRemoteSegmentsApplied: applied,
    }));
    await waitFor(() => expect(result.current.status.lastError).toBe("cut waiting"));
    expect(applied.mock.calls).toEqual([[2]]);
    await act(async () => { await result.current.syncNow(); });
    expect(result.current.status.lastError).toBeNull();
    expect(applied.mock.calls).toEqual([[2], [0], [2]]);
  });

  it("quiesces new work and waits for an in-flight cycle before resolving", async () => {
    let finishCycle: (() => void) | null = null;
    engineMocks.runSyncCycle.mockImplementationOnce(() => new Promise((resolve) => {
      finishCycle = () => resolve({ status: IDLE_DEVICE_SYNC_STATUS, pulledCount: 0 });
    }));

    const { result } = renderHook(() => useDeviceSyncController({
      syncActive: true,
      userScopeKey: "user-1",
      syncAccountId: "account-1",
    }));
    await waitFor(() => expect(engineMocks.runSyncCycle).toHaveBeenCalledTimes(1));

    let quiesced = false;
    const quiescePromise = result.current.quiesce().then(() => { quiesced = true; });
    await act(async () => {
      await result.current.syncNow();
    });
    expect(engineMocks.runSyncCycle).toHaveBeenCalledTimes(1);
    expect(quiesced).toBe(false);

    await act(async () => {
      finishCycle?.();
      await quiescePromise;
    });
    expect(quiesced).toBe(true);
  });
});
