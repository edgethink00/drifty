// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import type { TrackerApi } from "@drifty/domain";
import { describe, expect, it, vi } from "vitest";

import { TrackerInvokeError, type SubscribeToDatabaseRead } from "../../lib/api/trackerErrors";
import { useProjectReadRecovery } from "./useProjectReadRecovery";

type Deferred<T> = {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
  readonly reject: (reason?: unknown) => void;
};

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

const unavailable = new TrackerInvokeError("project read", "tracker_database_unavailable");

function databaseReads() {
  const listeners = new Set<(startedAt: number) => void>();
  return {
    subscribeToDatabaseRead: (listener: (startedAt: number) => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    confirm: (startedAt = performance.now() + 1) => {
      for (const listener of listeners) listener(startedAt);
    },
    listenerCount: () => listeners.size,
  };
}

type RecoveryProps = {
  tracker: TrackerApi;
  scopeKey: string | undefined;
  ownerId: string | null | undefined;
  subscribe: SubscribeToDatabaseRead | undefined;
};

function renderRecovery(overrides: Partial<RecoveryProps> = {}) {
  const initialProps: RecoveryProps = {
    tracker: {} as TrackerApi,
    scopeKey: "scope-a",
    ownerId: "owner-a",
    subscribe: undefined,
    ...overrides,
  };
  const hook = renderHook(
    (props: RecoveryProps) => useProjectReadRecovery(props.tracker, props.scopeKey, props.ownerId, props.subscribe),
    { initialProps },
  );
  return { hook, initialProps };
}

describe("useProjectReadRecovery", () => {
  it("does not revive a waiting read after the tracker changes", async () => {
    const reads = databaseReads();
    const trackerA = { id: "tracker-a" } as unknown as TrackerApi;
    const trackerB = { id: "tracker-b" } as unknown as TrackerApi;
    const read = vi.fn().mockRejectedValue(unavailable);
    const apply = vi.fn();
    const fail = vi.fn();
    const { hook, initialProps } = renderRecovery({
      tracker: trackerA,
      subscribe: reads.subscribeToDatabaseRead,
    });

    let pending!: Promise<void>;
    act(() => { pending = hook.result.current("projects", read, apply, fail); });
    await act(async () => { await pending; });
    expect(read).toHaveBeenCalledTimes(1);
    expect(fail).toHaveBeenCalledTimes(1);

    hook.rerender({ ...initialProps, tracker: trackerB });
    await act(async () => reads.confirm());
    expect(read).toHaveBeenCalledTimes(1);
    expect(apply).not.toHaveBeenCalled();
  });

  it("does not revive a waiting read after subscribe is removed and provided again", async () => {
    const reads = databaseReads();
    const read = vi.fn().mockRejectedValue(unavailable);
    const apply = vi.fn();
    const fail = vi.fn();
    const { hook, initialProps } = renderRecovery({ subscribe: reads.subscribeToDatabaseRead });

    let pending!: Promise<void>;
    act(() => { pending = hook.result.current("projects", read, apply, fail); });
    await act(async () => { await pending; });
    expect(fail).toHaveBeenCalledTimes(1);

    hook.rerender({ ...initialProps, subscribe: undefined });
    await act(async () => {});
    expect(reads.listenerCount()).toBe(0);
    hook.rerender({ ...initialProps, subscribe: reads.subscribeToDatabaseRead });
    await act(async () => {});
    expect(reads.listenerCount()).toBe(1);
    await act(async () => reads.confirm());
    expect(read).toHaveBeenCalledTimes(1);
    expect(apply).not.toHaveBeenCalled();
  });

  it("does not apply a value when the range is no longer owned", async () => {
    const reads = databaseReads();
    const request = deferred<string>();
    const read = vi.fn(() => request.promise);
    const apply = vi.fn();
    const fail = vi.fn();
    let ownsRange = true;
    const { hook } = renderRecovery({ subscribe: reads.subscribeToDatabaseRead });

    let pending!: Promise<void>;
    act(() => {
      pending = hook.result.current("projects", read, apply, fail, () => ownsRange);
    });
    expect(read).toHaveBeenCalledTimes(1);

    ownsRange = false;
    await act(async () => {
      request.resolve("stale");
      await pending;
    });
    expect(apply).not.toHaveBeenCalled();
    expect(fail).not.toHaveBeenCalled();
  });

  it("does not retry a failed read when its range is no longer owned at confirmation", async () => {
    const reads = databaseReads();
    const read = vi.fn().mockRejectedValue(unavailable);
    const apply = vi.fn();
    const fail = vi.fn();
    let ownsRange = true;
    const { hook } = renderRecovery({ subscribe: reads.subscribeToDatabaseRead });

    let pending!: Promise<void>;
    act(() => {
      pending = hook.result.current("projects", read, apply, fail, () => ownsRange);
    });
    await act(async () => { await pending; });
    expect(fail).toHaveBeenCalledTimes(1);

    ownsRange = false;
    await act(async () => reads.confirm());
    expect(read).toHaveBeenCalledTimes(1);
    expect(apply).not.toHaveBeenCalled();
  });

  it("only treats a confirming read that started after the failed read as recovery", async () => {
    const nowSpy = vi.spyOn(performance, "now").mockReturnValue(100);
    try {
      const reads = databaseReads();
      const read = vi.fn()
        .mockRejectedValueOnce(unavailable)
        .mockResolvedValueOnce("recovered");
      const apply = vi.fn();
      const fail = vi.fn();
      const { hook } = renderRecovery({ subscribe: reads.subscribeToDatabaseRead });

      let pending!: Promise<void>;
      act(() => { pending = hook.result.current("projects", read, apply, fail); });
      await act(async () => { await pending; });
      expect(read).toHaveBeenCalledTimes(1);

      await act(async () => reads.confirm(99));
      await act(async () => reads.confirm(100));
      expect(read).toHaveBeenCalledTimes(1);

      await act(async () => reads.confirm(101));
      expect(read).toHaveBeenCalledTimes(2);
      expect(apply).toHaveBeenCalledWith("recovered");
    } finally {
      nowSpy.mockRestore();
    }
  });

  it("reads again after a timeout once another read succeeds, but not after other errors", async () => {
    for (const [message, expectedReads] of [["tracker serve request timed out after 30s", 2], ["tracker returned no data", 1]] as const) {
      const reads = databaseReads();
      const read = vi.fn()
        .mockRejectedValueOnce(new TrackerInvokeError("tracker_get_projects", message))
        .mockResolvedValue("recovered");
      const apply = vi.fn();
      const { hook } = renderRecovery({ subscribe: reads.subscribeToDatabaseRead });
      await act(async () => { await hook.result.current("projects", read, apply, vi.fn()); });
      expect(read).toHaveBeenCalledTimes(1);

      await act(async () => reads.confirm());
      expect(read).toHaveBeenCalledTimes(expectedReads);
      expect(apply).toHaveBeenCalledTimes(expectedReads - 1);
      hook.unmount();
    }
  });

  it("retries a failed read only once while the retry is still pending", async () => {
    const nowSpy = vi.spyOn(performance, "now").mockReturnValue(100);
    try {
      const reads = databaseReads();
      const retry = deferred<string>();
      const read = vi.fn()
        .mockRejectedValueOnce(unavailable)
        .mockImplementationOnce(() => retry.promise)
        .mockResolvedValueOnce("unexpected");
      const apply = vi.fn();
      const fail = vi.fn();
      const { hook } = renderRecovery({ subscribe: reads.subscribeToDatabaseRead });

      let pending!: Promise<void>;
      act(() => { pending = hook.result.current("projects", read, apply, fail); });
      await act(async () => { await pending; });

      await act(async () => reads.confirm(101));
      expect(read).toHaveBeenCalledTimes(2);

      await act(async () => reads.confirm(102));
      expect(read).toHaveBeenCalledTimes(2);

      await act(async () => {
        retry.resolve("recovered");
        await retry.promise;
      });
      expect(apply).toHaveBeenCalledWith("recovered");
    } finally {
      nowSpy.mockRestore();
    }
  });

  it("runs the read again instead of failing when the scope changes while it is in flight", async () => {
    const reads = databaseReads();
    const first = deferred<string>();
    const read = vi.fn()
      .mockImplementationOnce(() => first.promise)
      .mockResolvedValueOnce("fresh");
    const apply = vi.fn();
    const fail = vi.fn();
    const { hook, initialProps } = renderRecovery({
      scopeKey: "scope-a",
      subscribe: reads.subscribeToDatabaseRead,
    });

    let pending!: Promise<void>;
    act(() => { pending = hook.result.current("projects", read, apply, fail); });
    expect(read).toHaveBeenCalledTimes(1);

    hook.rerender({ ...initialProps, scopeKey: "scope-b" });
    await act(async () => {
      first.reject(new Error("stale scope failure"));
      await pending;
    });

    expect(read).toHaveBeenCalledTimes(2);
    expect(fail).not.toHaveBeenCalled();
    expect(apply).toHaveBeenCalledExactlyOnceWith("fresh");
  });

  it("only retries after the second read when a scope change restarted the read", async () => {
    const nowSpy = vi.spyOn(performance, "now").mockReturnValue(100);
    try {
      const reads = databaseReads();
      const first = deferred<string>();
      const read = vi.fn()
        .mockImplementationOnce(() => first.promise)
        .mockRejectedValueOnce(unavailable)
        .mockResolvedValueOnce("recovered");
      const apply = vi.fn();
      const fail = vi.fn();
      const { hook, initialProps } = renderRecovery({
        scopeKey: "scope-a",
        subscribe: reads.subscribeToDatabaseRead,
      });

      let pending!: Promise<void>;
      act(() => { pending = hook.result.current("projects", read, apply, fail); });
      expect(read).toHaveBeenCalledTimes(1);

      hook.rerender({ ...initialProps, scopeKey: "scope-b" });
      nowSpy.mockReturnValue(200);
      await act(async () => {
        first.reject(new Error("stale scope failure"));
        await pending;
      });
      expect(read).toHaveBeenCalledTimes(2);
      expect(fail).toHaveBeenCalledTimes(1);

      await act(async () => reads.confirm(150));
      expect(read).toHaveBeenCalledTimes(2);

      await act(async () => reads.confirm(201));
      expect(read).toHaveBeenCalledTimes(3);
      expect(apply).toHaveBeenCalledWith("recovered");
    } finally {
      nowSpy.mockRestore();
    }
  });
});
