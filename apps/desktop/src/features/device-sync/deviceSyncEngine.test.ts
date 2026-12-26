import { describe, expect, it, vi } from "vitest";
import type { SyncDeletionRecord, SyncOutboxPage, SyncOutboxSegment, SyncStateSnapshot } from "@drifty/domain";
import {
  SYNC_ACCOUNT_ID_KEY,
  SYNC_DEVICE_ID_KEY,
  SYNC_GENERATION_KEY,
  SYNC_PUSH_BATCH_LIMIT,
  SYNC_PUSH_SEQ_KEY,
  runSyncPullCycle,
  runSyncPushCycle,
  runSyncCycle,
  type DeviceSyncEngineDeps,
} from "./deviceSyncEngine";

describe("runSyncCycle exact deletions", () => {
  const registered = { [SYNC_ACCOUNT_ID_KEY]: "owner", [SYNC_DEVICE_ID_KEY]: "registered", [SYNC_GENERATION_KEY]: "2" };

  it("receives cuts before reading the outbox", async () => {
    const { tracker } = makeTracker({ snapshot: emptySnapshot(registered), outboxPages: [{ items: [], counterSeq: 0, batchMaxSeq: 0, pendingCount: 0 }] });
    const readOutbox = vi.spyOn(tracker, "getSyncOutbox");
    const receiveBoundedHistory = vi.fn(async () => { expect(readOutbox).not.toHaveBeenCalled(); });
    await runSyncCycle({ tracker, pushBatch: vi.fn(), syncAccountId: "owner", receiveBoundedHistory }, "manual");
    expect(receiveBoundedHistory).toHaveBeenCalledWith({ account: "owner", device: "registered", generation: 2 });
    expect(readOutbox).toHaveBeenCalled();
  });

  it("does not ask before this computer is registered", async () => {
    const { tracker } = makeTracker({ snapshot: emptySnapshot({ [SYNC_ACCOUNT_ID_KEY]: "owner" }), outboxPages: [{ items: [], counterSeq: 0, batchMaxSeq: 0, pendingCount: 0 }] });
    const receiveBoundedHistory = vi.fn(async () => undefined);
    await runSyncCycle({ tracker, pushBatch: vi.fn(), syncAccountId: "owner", receiveBoundedHistory }, "manual");
    expect(receiveBoundedHistory).not.toHaveBeenCalled();
  });
});

describe("runSyncCycle exclusion account boundary", () => {
  it("rejects a stale account before touching exclusions", async () => {
    const { tracker } = makeTracker({
      snapshot: emptySnapshot({ [SYNC_ACCOUNT_ID_KEY]: "user-2" }),
      outboxPages: [],
    });
    const syncExcludedApps = vi.fn();
    const pushBatch = vi.fn();
    await expect(runSyncCycle({ tracker, pushBatch, syncAccountId: "user-1", syncExcludedApps }, "manual"))
      .rejects.toThrow("account scope changed");
    expect(syncExcludedApps).not.toHaveBeenCalled();
    expect(pushBatch).not.toHaveBeenCalled();
  });

  it("does not push history after the account changes during exclusion sync", async () => {
    const { tracker } = makeTracker({
      snapshot: emptySnapshot({ [SYNC_ACCOUNT_ID_KEY]: "user-1" }),
      outboxPages: [],
    });
    const pushBatch = vi.fn();
    await expect(runSyncCycle({
      tracker, pushBatch, syncAccountId: "user-1",
      syncExcludedApps: async () => { await tracker.setSyncState({ [SYNC_ACCOUNT_ID_KEY]: "user-2" }); },
    }, "manual")).rejects.toThrow("account scope changed");
    expect(pushBatch).not.toHaveBeenCalled();
  });

  it("keeps syncing activity when the category definitions pass fails", async () => {
    const { tracker } = makeTracker({
      snapshot: emptySnapshot({ [SYNC_ACCOUNT_ID_KEY]: "user-1" }),
      outboxPages: [{ items: [], batchMaxSeq: 0, counterSeq: 0, pendingCount: 0 }],
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const syncCategoryDefinitions = vi.fn().mockRejectedValue(new Error("relation does not exist"));
    await expect(runSyncCycle({ tracker, pushBatch: vi.fn(), syncAccountId: "user-1", syncCategoryDefinitions }, "manual")).resolves.toBeTruthy();
    expect(syncCategoryDefinitions).toHaveBeenCalledWith("user-1");
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("syncs projects and rules after the category definitions and keeps activity sync when that pass fails", async () => {
    const { tracker } = makeTracker({
      snapshot: emptySnapshot({ [SYNC_ACCOUNT_ID_KEY]: "user-1" }),
      outboxPages: [{ items: [], batchMaxSeq: 0, counterSeq: 0, pendingCount: 0 }],
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const order: string[] = [];
    const syncCategoryDefinitions = vi.fn(async () => { order.push("categories"); });
    const syncProjectRuleDefinitions = vi.fn(async () => { order.push("projects and rules"); throw new Error("relation does not exist"); });
    await expect(runSyncCycle({ tracker, pushBatch: vi.fn(), syncAccountId: "user-1", syncCategoryDefinitions, syncProjectRuleDefinitions }, "manual")).resolves.toBeTruthy();
    expect(order).toEqual(["categories", "projects and rules"]);
    expect(syncProjectRuleDefinitions).toHaveBeenCalledWith("user-1");
    warn.mockRestore();
  });

  it("does not push history after the account changes during the category definitions pass", async () => {
    const { tracker } = makeTracker({
      snapshot: emptySnapshot({ [SYNC_ACCOUNT_ID_KEY]: "user-1" }),
      outboxPages: [],
    });
    const pushBatch = vi.fn();
    await expect(runSyncCycle({
      tracker, pushBatch, syncAccountId: "user-1",
      syncCategoryDefinitions: async () => { await tracker.setSyncState({ [SYNC_ACCOUNT_ID_KEY]: "user-2" }); throw new Error("Device sync account scope changed."); },
    }, "manual")).rejects.toThrow("account scope changed");
    expect(pushBatch).not.toHaveBeenCalled();
  });
});

function outboxSegment(syncSeq: number): SyncOutboxSegment {
  return {
    segmentUid: `uid-${syncSeq}`,
    startedAt: "2026-07-06T09:00:00+00:00",
    endedAt: "2026-07-06T09:01:00+00:00",
    durationSeconds: 60,
    appName: "Code",
    platform: "macos",
    source: "accessibility",
    syncSeq,
    classification: null,
  };
}

function emptySnapshot(state: Record<string, string> = {}, counterSeq = 0): SyncStateSnapshot {
  return { state, counterSeq, pendingDeletions: 0 };
}

type TrackerStub = DeviceSyncEngineDeps["tracker"];

function makeTracker({
  snapshot,
  subsequentSnapshot,
  outboxPages,
  deletions = [],
}: {
  snapshot: SyncStateSnapshot;
  subsequentSnapshot?: SyncStateSnapshot;
  outboxPages: SyncOutboxPage[];
  deletions?: SyncDeletionRecord[][];
}) {
  let outboxCall = 0;
  let deletionCall = 0;
  let currentState = { ...snapshot.state };
  const setSyncState = vi.fn(async (entries: Record<string, string | null>) => {
    for (const [key, value] of Object.entries(entries)) {
      if (value === null) delete currentState[key];
      else currentState[key] = value;
    }
    return { written: 1 };
  });
  const markSyncDeletionsPushed = vi.fn(async () => ({ marked: 0 }));
  const applySyncedSegments = vi.fn(async (segments: unknown[]) => ({ inserted: segments.length, updated: 0, skipped: 0 }));
  const applySyncedDeletions = vi.fn(async (items: unknown[]) => ({ applied: items.length, skipped: 0 }));
  let syncStateCall = 0;
  const tracker: TrackerStub = {
    getSyncState: async () => {
      syncStateCall += 1;
      return syncStateCall > 1 && subsequentSnapshot
        ? subsequentSnapshot
        : { ...snapshot, state: { ...currentState } };
    },
    getSyncOutbox: async () => {
      const page = outboxPages[Math.min(outboxCall, outboxPages.length - 1)];
      outboxCall += 1;
      return page;
    },
    getPendingSyncDeletions: async () => {
      const batch = deletions[Math.min(deletionCall, Math.max(0, deletions.length - 1))] ?? [];
      deletionCall += 1;
      return batch;
    },
    setSyncState,
    markSyncDeletionsPushed,
    applySyncedSegments,
    applySyncedDeletions,
  };
  return { tracker, setSyncState, markSyncDeletionsPushed, applySyncedSegments, applySyncedDeletions };
}

describe("runSyncPushCycle", () => {
  it("pushes the outbox and advances the cursor to batchMaxSeq only", async () => {
    const { tracker, setSyncState } = makeTracker({
      snapshot: emptySnapshot({}, 12),
      outboxPages: [
        { items: [outboxSegment(1), outboxSegment(2)], batchMaxSeq: 2, counterSeq: 12, pendingCount: 2 },
        { items: [], batchMaxSeq: 2, counterSeq: 12, pendingCount: 0 },
      ],
    });
    const pushBatch = vi.fn(async () => ({
      deviceId: "device-1",
      syncGeneration: 1,
      acceptedSegments: 2,
      acceptedDeletions: 0,
      serverTime: "2026-07-09T00:00:00+00:00",
    }));

    const status = await runSyncPushCycle({ tracker, pushBatch, sleep: async () => {} }, "startup");

    expect(pushBatch).toHaveBeenCalledTimes(1);
    expect(pushBatch).toHaveBeenCalledWith(expect.any(Array), expect.any(Array), null);
    expect(setSyncState).toHaveBeenCalledWith(
      expect.objectContaining({
        [SYNC_PUSH_SEQ_KEY]: "2",
        [SYNC_DEVICE_ID_KEY]: "device-1",
        [SYNC_GENERATION_KEY]: "1",
      }),
    );
    expect(status.deviceId).toBe("device-1");
    expect(status.lastPushedAt).toBe("2026-07-09T00:00:00+00:00");
    // counterSeq 12 vs pushed 2 → backfill progress is visible.
    expect(status.backfill).toEqual({ totalSeq: 12, pushedSeq: 2 });
  });

  it("keeps chunking until the outbox is drained", async () => {
    const fullPage: SyncOutboxPage = {
      items: Array.from({ length: SYNC_PUSH_BATCH_LIMIT }, (_, index) => outboxSegment(index + 1)),
      batchMaxSeq: SYNC_PUSH_BATCH_LIMIT,
      counterSeq: SYNC_PUSH_BATCH_LIMIT + 3,
      pendingCount: SYNC_PUSH_BATCH_LIMIT + 3,
    };
    const finalPage: SyncOutboxPage = {
      items: [outboxSegment(SYNC_PUSH_BATCH_LIMIT + 3)],
      batchMaxSeq: SYNC_PUSH_BATCH_LIMIT + 3,
      counterSeq: SYNC_PUSH_BATCH_LIMIT + 3,
      pendingCount: 1,
    };
    const { tracker } = makeTracker({
      snapshot: emptySnapshot(),
      outboxPages: [fullPage, finalPage, { items: [], batchMaxSeq: 0, counterSeq: 0, pendingCount: 0 }],
    });
    const pushBatch = vi.fn(async () => ({
      deviceId: "device-1",
      syncGeneration: 1,
      acceptedSegments: 1,
      acceptedDeletions: 0,
      serverTime: "2026-07-09T00:00:00+00:00",
    }));

    await runSyncPushCycle({ tracker, pushBatch, sleep: async () => {} }, "interval");

    expect(pushBatch).toHaveBeenCalledTimes(2);
  });

  it("marks deletions pushed only after the server accepted them", async () => {
    const deletion: SyncDeletionRecord = {
      deletionUid: "del-1",
      kind: "range",
      rangeStart: "2026-07-06T00:00:00+00:00",
      rangeEnd: "2026-07-06T23:59:59+00:00",
      createdAt: "2026-07-06T10:00:00+00:00",
    };
    const { tracker, markSyncDeletionsPushed } = makeTracker({
      snapshot: emptySnapshot(),
      outboxPages: [{ items: [], batchMaxSeq: 0, counterSeq: 0, pendingCount: 0 }],
      deletions: [[deletion], []],
    });
    const pushBatch = vi.fn(async () => ({
      deviceId: "device-1",
      syncGeneration: 1,
      acceptedSegments: 0,
      acceptedDeletions: 1,
      serverTime: "2026-07-09T00:00:00+00:00",
    }));

    await runSyncPushCycle({ tracker, pushBatch, sleep: async () => {} }, "interval");

    expect(pushBatch).toHaveBeenCalledTimes(1);
    expect(markSyncDeletionsPushed).toHaveBeenCalledWith(["del-1"]);
  });

  it("leaves the cursor untouched when the push fails", async () => {
    const { tracker, setSyncState, markSyncDeletionsPushed } = makeTracker({
      snapshot: emptySnapshot({ [SYNC_PUSH_SEQ_KEY]: "5" }),
      outboxPages: [{ items: [outboxSegment(6)], batchMaxSeq: 6, counterSeq: 6, pendingCount: 1 }],
    });
    const pushBatch = vi.fn(async () => {
      throw new Error("HTTP 402");
    });

    await expect(runSyncPushCycle({ tracker, pushBatch, sleep: async () => {} }, "interval")).rejects.toThrow("HTTP 402");
    expect(setSyncState).not.toHaveBeenCalled();
    expect(markSyncDeletionsPushed).not.toHaveBeenCalled();
  });

  it("sends and preserves the account sync generation after a purge barrier exists", async () => {
    const { tracker, setSyncState } = makeTracker({
      snapshot: emptySnapshot({ [SYNC_PUSH_SEQ_KEY]: "5", [SYNC_GENERATION_KEY]: "3" }, 6),
      outboxPages: [{ items: [outboxSegment(6)], batchMaxSeq: 6, counterSeq: 6, pendingCount: 1 }],
    });
    const pushBatch = vi.fn(async () => ({
      deviceId: "device-1",
      syncGeneration: 3,
      acceptedSegments: 1,
      acceptedDeletions: 0,
      serverTime: "2026-07-09T00:00:00+00:00",
    }));

    await runSyncPushCycle({ tracker, pushBatch, sleep: async () => {} }, "manual");

    expect(pushBatch).toHaveBeenCalledWith(expect.any(Array), expect.any(Array), 3);
    expect(setSyncState).toHaveBeenCalledWith(expect.objectContaining({ [SYNC_GENERATION_KEY]: "3" }));
  });

  it("does not advance a cursor when the account scope changes while a push is in flight", async () => {
    const { tracker, setSyncState } = makeTracker({
      snapshot: emptySnapshot({ [SYNC_ACCOUNT_ID_KEY]: "user-1" }, 1),
      subsequentSnapshot: emptySnapshot({ [SYNC_ACCOUNT_ID_KEY]: "user-2" }, 1),
      outboxPages: [{ items: [outboxSegment(1)], batchMaxSeq: 1, counterSeq: 1, pendingCount: 1 }],
    });
    const pushBatch = vi.fn(async () => ({
      deviceId: "device-1",
      syncGeneration: 1,
      acceptedSegments: 1,
      acceptedDeletions: 0,
      serverTime: "2026-07-09T00:00:00+00:00",
    }));

    await expect(runSyncPushCycle({ tracker, pushBatch, syncAccountId: "user-1" }, "manual"))
      .rejects.toThrow("account scope changed");
    expect(setSyncState).not.toHaveBeenCalled();
  });

  it("does not advance a cursor when live auth changes while a push is in flight", async () => {
    const { tracker, setSyncState } = makeTracker({
      snapshot: emptySnapshot({ [SYNC_ACCOUNT_ID_KEY]: "user-1" }, 1),
      outboxPages: [{ items: [outboxSegment(1)], batchMaxSeq: 1, counterSeq: 1, pendingCount: 1 }],
    });
    let currentAccount = true;
    const pushBatch = vi.fn(async () => {
      currentAccount = false;
      return {
        deviceId: "device-1",
        syncGeneration: 1,
        acceptedSegments: 1,
        acceptedDeletions: 0,
        serverTime: "2026-07-09T00:00:00+00:00",
      };
    });

    await expect(runSyncPushCycle({
      tracker,
      pushBatch,
      syncAccountId: "user-1",
      isSyncAccountCurrent: () => currentAccount,
    }, "manual")).rejects.toThrow("account scope changed");
    expect(setSyncState).not.toHaveBeenCalled();
  });

  it("does nothing when the outbox and deletion queue are empty", async () => {
    const { tracker, setSyncState } = makeTracker({
      snapshot: emptySnapshot({ [SYNC_PUSH_SEQ_KEY]: "9", [SYNC_DEVICE_ID_KEY]: "device-1" }, 9),
      outboxPages: [{ items: [], batchMaxSeq: 9, counterSeq: 9, pendingCount: 0 }],
    });
    const pushBatch = vi.fn();

    const status = await runSyncPushCycle({ tracker, pushBatch, sleep: async () => {} }, "focus");

    expect(pushBatch).not.toHaveBeenCalled();
    expect(setSyncState).not.toHaveBeenCalled();
    expect(status.deviceId).toBe("device-1");
    expect(status.pendingPushCount).toBe(0);
  });
});

describe("runSyncPullCycle", () => {
  it("does not apply fetched rows after live auth changes", async () => {
    const { tracker, applySyncedSegments, setSyncState } = makeTracker({
      snapshot: emptySnapshot({
        [SYNC_ACCOUNT_ID_KEY]: "user-1",
        [SYNC_DEVICE_ID_KEY]: "device-1",
      }),
      outboxPages: [{ items: [], batchMaxSeq: 0, counterSeq: 0, pendingCount: 0 }],
    });
    let currentAccount = true;

    await expect(runSyncPullCycle({
      tracker,
      pushBatch: vi.fn(),
      syncAccountId: "user-1",
      isSyncAccountCurrent: () => currentAccount,
      fetchPullPage: async () => {
        currentAccount = false;
        return {
          segments: [{
            segmentUid: "remote-1",
            originDeviceId: "device-2",
            startedAt: "2026-07-06T09:00:00+00:00",
            endedAt: "2026-07-06T09:01:00+00:00",
            durationSeconds: 60,
            appName: "Code",
            platform: "macos",
            source: "accessibility",
            classification: null,
          }],
          nextCursor: "cursor-1",
          hasMore: false,
        };
      },
    })).rejects.toThrow("account scope changed");
    expect(applySyncedSegments).not.toHaveBeenCalled();
    expect(setSyncState).not.toHaveBeenCalled();
  });

  it("does not apply a page fetched for an older purge generation", async () => {
    const { tracker, applySyncedSegments, setSyncState } = makeTracker({
      snapshot: emptySnapshot({
        [SYNC_ACCOUNT_ID_KEY]: "user-1",
        [SYNC_DEVICE_ID_KEY]: "device-1",
        [SYNC_GENERATION_KEY]: "1",
      }),
      subsequentSnapshot: emptySnapshot({
        [SYNC_ACCOUNT_ID_KEY]: "user-1",
        [SYNC_DEVICE_ID_KEY]: "device-1",
        [SYNC_GENERATION_KEY]: "2",
      }),
      outboxPages: [{ items: [], batchMaxSeq: 0, counterSeq: 0, pendingCount: 0 }],
    });

    await expect(runSyncPullCycle({
      tracker,
      pushBatch: vi.fn(),
      syncAccountId: "user-1",
      fetchPullPage: async () => ({
        segments: [{
          segmentUid: "remote-stale",
          originDeviceId: "device-2",
          startedAt: "2026-07-06T09:00:00+00:00",
          endedAt: "2026-07-06T09:01:00+00:00",
          durationSeconds: 60,
          appName: "Code",
          platform: "macos",
          source: "accessibility",
          classification: null,
        }],
        nextCursor: "cursor-stale",
        hasMore: false,
      }),
    })).rejects.toThrow("account scope changed");
    expect(applySyncedSegments).not.toHaveBeenCalled();
    expect(setSyncState).not.toHaveBeenCalled();
  });
});

describe("runSyncCycle pull skipping", () => {
  const remote = (uid: string) => ({
    segmentUid: uid, originDeviceId: "device-2", startedAt: "2026-07-06T09:00:00+00:00", endedAt: "2026-07-06T09:01:00+00:00",
    durationSeconds: 60, appName: "Code", platform: "macos", source: "accessibility", classification: null,
  });
  const snapshot = () => emptySnapshot({ [SYNC_ACCOUNT_ID_KEY]: "user-1", [SYNC_DEVICE_ID_KEY]: "device-1" });
  const empty = [{ items: [], batchMaxSeq: 0, counterSeq: 0, pendingCount: 0 }];

  it("reports a pull read to its end as caught up", async () => {
    const { tracker } = makeTracker({ snapshot: snapshot(), outboxPages: empty });
    const result = await runSyncCycle({
      tracker, pushBatch: vi.fn(), syncAccountId: "user-1",
      fetchPullPage: async () => ({ segments: [remote("r-1")], nextCursor: "c-1", hasMore: false }),
      fetchDeletionsPullPage: async () => ({ deletions: [], nextCursor: null, hasMore: false }),
    }, "startup");
    expect(result.pullCaughtUp).toBe(true);
    expect(result.pulledCount).toBe(1);
  });

  it("does not report caught up when the chunk budget stops a backfill", async () => {
    const { tracker } = makeTracker({ snapshot: snapshot(), outboxPages: empty });
    let page = 0;
    const result = await runSyncPullCycle({
      tracker, pushBatch: vi.fn(), syncAccountId: "user-1", sleep: async () => {},
      fetchPullPage: async () => { page += 1; return { segments: [remote(`r-${page}`)], nextCursor: `c-${page}`, hasMore: true }; },
    });
    expect(result.caughtUp).toBe(false);
  });

  it("reads no remote pages when asked to skip and keeps this device's identity", async () => {
    const { tracker } = makeTracker({ snapshot: snapshot(), outboxPages: empty });
    const fetchPullPage = vi.fn();
    const fetchDeletionsPullPage = vi.fn();
    const result = await runSyncCycle({ tracker, pushBatch: vi.fn(), syncAccountId: "user-1", fetchPullPage, fetchDeletionsPullPage }, "interval", { skipPull: true });
    expect(fetchPullPage).not.toHaveBeenCalled();
    expect(fetchDeletionsPullPage).not.toHaveBeenCalled();
    expect(result.status.deviceId).toBe("device-1");
    expect(result.pullCaughtUp).toBe(false);
  });
});


describe("device sync recovery", () => {
  const state = { [SYNC_ACCOUNT_ID_KEY]: "fixture-owner", [SYNC_GENERATION_KEY]: "1", [SYNC_DEVICE_ID_KEY]: "fixture-device" };
  const response = { deviceId: "fixture-device", syncGeneration: 1, acceptedSegments: 2, acceptedDeletions: 1,
    serverTime: "2026-10-12T07:02:00Z" };
  const tombstone: SyncDeletionRecord = { deletionUid: "fixture-deletion", kind: "uids", segmentUids: ["fixture-target"], createdAt: response.serverTime };

  it("handles the deletion independently and sends both normal rows around the held one", async () => {
    const first = outboxSegment(1);
    const blocked = { ...outboxSegment(2), windowTitle: "fixture\0title" };
    const later = { ...outboxSegment(3), windowTitle: String.raw`literal \u0000` };
    const { tracker } = makeTracker({
      snapshot: emptySnapshot(state, 3),
      outboxPages: [{ items: [first, blocked, later], batchMaxSeq: 3, counterSeq: 3, pendingCount: 3 }],
      deletions: [[tombstone]],
    });
    const setSyncState = vi.spyOn(tracker, "setSyncState").mockResolvedValueOnce({
      written: 2, pushRecovery: { scanSeq: 0, pushedSeq: 0, heldCount: 0 },
    }).mockResolvedValueOnce({
      written: 2, pushRecovery: { scanSeq: 3, pushedSeq: 1, heldCount: 1 },
    });
    const pushBatch = vi.fn().mockResolvedValue(response);
    const status = await runSyncPushCycle({ tracker, pushBatch, syncAccountId: "fixture-owner" }, "manual");
    expect(pushBatch.mock.calls).toEqual([[[], [tombstone], 1], [[first, later], [], 1]]);
    expect(setSyncState.mock.calls[0][1]).toMatchObject({ beforeSeq: 0, throughSeq: 0, deletionUids: [tombstone.deletionUid] });
    expect(setSyncState.mock.calls[1][1]).toMatchObject({
      beforeSeq: 0, throughSeq: 3, sent: [{ uid: first.segmentUid, seq: 1 }, { uid: later.segmentUid, seq: 3 }],
      held: [{ uid: blocked.segmentUid, seq: 2 }],
    });
    expect(status).toMatchObject({ pendingPushCount: 0, heldPushCount: 1 });
  });

  it("first verifies the live scope before recording progress through an entirely held page", async () => {
    const first = { ...outboxSegment(1), windowTitle: "fixture\0title" };
    const { tracker } = makeTracker({
      snapshot: emptySnapshot(state, 1),
      outboxPages: [{ items: [first], batchMaxSeq: 1, counterSeq: 1, pendingCount: 1 }],
    });
    const setSyncState = vi.spyOn(tracker, "setSyncState").mockResolvedValue({
      written: 1, pushRecovery: { scanSeq: 1, pushedSeq: 0, heldCount: 1 },
    });
    const pushBatch = vi.fn();
    const verifyPushRecoveryScope = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const options = { tracker, pushBatch, syncAccountId: "fixture-owner", verifyPushRecoveryScope };
    await expect(runSyncPushCycle(options, "manual")).rejects.toThrow("scope could not be verified");
    expect(setSyncState).not.toHaveBeenCalled();
    await runSyncPushCycle(options, "manual");
    expect(verifyPushRecoveryScope).toHaveBeenCalledWith("fixture-device", 1);
    expect(pushBatch).not.toHaveBeenCalled();
    expect(setSyncState.mock.calls[0][1]).toMatchObject({ throughSeq: 1, held: [{ uid: first.segmentUid, seq: 1 }] });
  });

  it("keeps the checkpoint below a hot row and does not acknowledge records above it", async () => {
    const first = { ...outboxSegment(1), windowTitle: "fixture\0title" };
    const { tracker } = makeTracker({
      snapshot: emptySnapshot(state, 3),
      outboxPages: [{ items: [first, outboxSegment(3)], batchMaxSeq: 1, counterSeq: 3, pendingCount: 2 }],
    });
    const setSyncState = vi.spyOn(tracker, "setSyncState").mockResolvedValue({
      written: 1, pushRecovery: { scanSeq: 1, pushedSeq: 0, heldCount: 1 },
    });
    const pushBatch = vi.fn();
    const status = await runSyncPushCycle({ tracker, pushBatch, syncAccountId: "fixture-owner",
      verifyPushRecoveryScope: async () => true }, "manual");
    expect(setSyncState.mock.calls[0][1]).toMatchObject({ throughSeq: 1, sent: [] });
    expect(pushBatch).not.toHaveBeenCalled();
    expect(status).toMatchObject({ pendingPushCount: 1, heldPushCount: 1 });
  });
});
