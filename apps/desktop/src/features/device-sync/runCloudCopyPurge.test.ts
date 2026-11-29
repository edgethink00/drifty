import { describe, expect, it, vi } from "vitest";

import { runCloudCopyPurge, type CloudCopyPurgeSteps } from "./runCloudCopyPurge";

function steps(overrides: Partial<CloudCopyPurgeSteps> = {}) {
  let currentAccount: string | null = "account-1";
  let generation = 0;
  const calls: string[] = [];
  const base: CloudCopyPurgeSteps = {
    accountId: "account-1",
    isCurrentAccount: (accountId) => currentAccount === accountId,
    stopSync: () => { calls.push("stopSync"); generation += 1; return generation; },
    isCurrentGeneration: (value) => value === generation,
    keepSyncOff: vi.fn(() => { calls.push("keepSyncOff"); }),
    clearLocalGeneration: vi.fn(async () => { calls.push("clearLocalGeneration"); }),
    purgeCloud: vi.fn(async () => { calls.push("purgeCloud"); return { syncGeneration: 7 }; }),
    reconcileLocal: vi.fn(async () => { calls.push("reconcileLocal"); }),
    refresh: vi.fn(() => { calls.push("refresh"); }),
  };
  return {
    steps: { ...base, ...overrides },
    calls,
    switchAccount: (accountId: string | null) => { currentAccount = accountId; },
    bumpGeneration: () => { generation += 1; },
  };
}

describe("runCloudCopyPurge", () => {
  it("stops sync, deletes the cloud copy, then reconciles this computer", async () => {
    const { steps: purge, calls } = steps();
    await expect(runCloudCopyPurge(purge)).resolves.toEqual({ kind: "done" });
    expect(calls).toEqual(["stopSync", "clearLocalGeneration", "purgeCloud", "keepSyncOff", "reconcileLocal", "refresh"]);
    expect(purge.reconcileLocal).toHaveBeenCalledWith(7);
  });

  it("reports the cloud step when nobody is signed in or the cloud deletion fails", async () => {
    const signedOut = steps({ accountId: null });
    const outcome = await runCloudCopyPurge(signedOut.steps);
    expect(outcome).toMatchObject({ kind: "failed", stage: "cloud" });
    expect(signedOut.calls).toEqual([]);

    const offline = steps({ purgeCloud: vi.fn(async () => { throw new Error("network unavailable"); }) });
    await expect(runCloudCopyPurge(offline.steps)).resolves.toMatchObject({ kind: "failed", stage: "cloud" });
    expect(offline.steps.reconcileLocal).not.toHaveBeenCalled();
  });

  it("reports the local step once the cloud copy is already gone", async () => {
    const { steps: purge } = steps({ reconcileLocal: vi.fn(async () => { throw new Error("tracker busy"); }) });
    await expect(runCloudCopyPurge(purge)).resolves.toMatchObject({ kind: "failed", stage: "local" });
    expect(purge.purgeCloud).toHaveBeenCalledOnce();
  });

  it("leaves a newer toggle's switch alone but still reconciles this computer", async () => {
    const run = steps();
    const purgeCloud = vi.fn(async () => { run.bumpGeneration(); return { syncGeneration: 8 }; });
    await expect(runCloudCopyPurge({ ...run.steps, purgeCloud })).resolves.toEqual({ kind: "done" });
    expect(run.steps.keepSyncOff).not.toHaveBeenCalled();
    expect(run.steps.reconcileLocal).toHaveBeenCalledWith(8);
  });

  it("reports nothing to an account that signed in while it ran", async () => {
    const run = steps();
    const purgeCloud = vi.fn(async () => { run.switchAccount("account-2"); throw new Error("request cancelled"); });
    await expect(runCloudCopyPurge({ ...run.steps, purgeCloud })).resolves.toEqual({ kind: "superseded" });

    const later = steps();
    const purgeLater = vi.fn(async () => { later.switchAccount("account-2"); return { syncGeneration: 9 }; });
    await expect(runCloudCopyPurge({ ...later.steps, purgeCloud: purgeLater })).resolves.toEqual({ kind: "superseded" });
    expect(later.steps.reconcileLocal).not.toHaveBeenCalled();
  });
});
