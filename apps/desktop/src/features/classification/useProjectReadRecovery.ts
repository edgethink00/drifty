import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import type { TrackerApi } from "@drifty/domain";
import { isRecoverableTrackerReadError, type SubscribeToDatabaseRead } from "../../lib/api/trackerErrors";

type ProjectReadKey = "projects" | "team" | "runs" | "review" | "day-segments" | "day-windows" | "insight-segments" | "insight-windows";

type PendingRead = { resume?: (startedAt: number) => void };

/** Wait for an existing guarded activity read, without polling or replaying writes. */
export function useProjectReadRecovery(
  tracker: TrackerApi,
  scopeKey: string | undefined,
  ownerId: string | null | undefined,
  subscribe: SubscribeToDatabaseRead | undefined,
) {
  const requests = useRef(new Map<ProjectReadKey, PendingRead>());
  const recoveryEnabled = useRef(false);
  const scope = useRef(0);

  // Another tracker, or no hook: nothing still pending may be applied.
  useLayoutEffect(() => {
    const current = requests.current;
    return () => current.clear();
  }, [tracker]);

  // The account and AI connection settle after the first reads start. Those
  // reads are read again for the scope that replaced theirs instead of being
  // dropped, which left the project list empty until the next reload.
  useLayoutEffect(() => {
    recoveryEnabled.current = subscribe !== undefined;
    if (!subscribe) {
      // Without the signal nothing can confirm recovery for a waiting read.
      for (const [key, request] of requests.current) if (request.resume) requests.current.delete(key);
    }
    return () => {
      recoveryEnabled.current = false;
      scope.current += 1;
    };
  }, [scopeKey, ownerId, subscribe]);

  useEffect(() => subscribe?.((startedAt) => {
    for (const request of requests.current.values()) request.resume?.(startedAt);
  }), [subscribe]);

  return useCallback(async function readProject<T>(
    key: ProjectReadKey,
    read: () => Promise<T>,
    apply: (value: T) => void,
    fail: () => void,
    ownsRange: () => boolean = () => true,
  ): Promise<void> {
    const request: PendingRead = {};
    requests.current.set(key, request);
    const isCurrent = () => requests.current.get(key) === request && ownsRange();
    let startedAt = 0;
    // A value or failure from an earlier scope is neither applied nor reported.
    const readInScope = async (): Promise<T> => {
      for (;;) {
        const readScope = scope.current;
        startedAt = performance.now();
        try {
          const value = await read();
          if (readScope === scope.current || !isCurrent()) return value;
        } catch (error) {
          if (readScope === scope.current || !isCurrent()) throw error;
        }
      }
    };
    try {
      const value = await readInScope();
      if (isCurrent()) apply(value);
    } catch (error) {
      if (!isCurrent()) return;
      fail();
      if (!recoveryEnabled.current || !isRecoverableTrackerReadError(error)) return;
      request.resume = (confirmedReadStartedAt) => {
        // An older activity read can finish after the rejection. Only a read
        // started after this project request can confirm subsequent recovery.
        if (confirmedReadStartedAt <= startedAt) return;
        delete request.resume;
        if (!isCurrent()) {
          requests.current.delete(key);
          return;
        }
        // One try per failed request. The normal native guard still applies;
        // readiness could have changed again since the confirming read.
        void (async () => {
          try {
            const value = await readInScope();
            if (isCurrent()) apply(value);
          } catch {
            // The initial failure already set the fallback.
          } finally {
            if (requests.current.get(key) === request) requests.current.delete(key);
          }
        })();
      };
      return;
    } finally {
      if (!request.resume && requests.current.get(key) === request) requests.current.delete(key);
    }
  }, []);
}
