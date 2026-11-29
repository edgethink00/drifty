import { useEffect, useRef } from "react";
import { shouldUsePreviewData } from "../../lib/api/previewData";
import { consumeRemoteSyncControl, dismissRemoteSyncControl, pollRemoteSyncControl } from "./deviceSyncApi";
import { clearRemoteSyncDismissal, markRemoteSyncDismissal, readRemoteSyncDismissal } from "./remoteSyncDismissal";

/** Remote settings are checked at startup, on reconnection and every three minutes. */
export const REMOTE_SYNC_POLL_MS = 3 * 60 * 1000;
export const REMOTE_SYNC_REFUSED_BACKOFF_MS = 15 * 60 * 1000;
const REFUSED_STATUSES = new Set([402, 403, 429]);

function refusedStatus(error: unknown): boolean {
  const status = typeof error === "object" && error !== null ? (error as { status?: unknown }).status : undefined;
  return typeof status === "number" && REFUSED_STATUSES.has(status);
}

type Options = {
  active: boolean;
  accountId: string | null;
  enabled: boolean;
  getLocalRevision: () => number;
  onEnable: (generation: number, isCurrent: () => boolean) => Promise<void>;
  /** The iPhone turned this computer off; save a local OFF like the switch. */
  onDisable: () => void;
};

/** Metadata-only receiver: remains active when activity upload is OFF. A
 * consumed request is never retried; local OFF, purge and account changes win
 * over an outstanding response. Only new explicit iPhone consent can retry.
 * An iPhone OFF turns local upload off; the next poll reports OFF and clears it. */
export function useRemoteSyncControl(options: Options): void {
  const latest = useRef(options);
  latest.current = options;
  const { accountId, active } = options;
  const previousAccount = useRef(accountId);
  const refusedUntil = useRef(0);
  useEffect(() => {
    if (previousAccount.current !== accountId) {
      markRemoteSyncDismissal(previousAccount.current);
      previousAccount.current = accountId;
      refusedUntil.current = 0;
    }
  }, [accountId]);

  useEffect(() => {
    if (!active || !accountId || shouldUsePreviewData()) return;
    let disposed = false;
    let running = false;
    let offline = !navigator.onLine;
    let checkAfterRecovery = false;
    let timer: number | undefined;
    const schedule = (delay: number) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { void tick(); }, delay);
    };
    const tick = async () => {
      if (disposed || offline || running) return;
      const remaining = refusedUntil.current - Date.now();
      if (remaining > 0) {
        schedule(remaining);
        return;
      }
      running = true;
      const revision = latest.current.getLocalRevision();
      const isCurrent = () => !disposed && latest.current.active
        && latest.current.accountId === accountId && latest.current.getLocalRevision() === revision;
      try {
        const dismissal = readRemoteSyncDismissal(accountId);
        if (dismissal) {
          await dismissRemoteSyncControl(accountId, latest.current.enabled);
          if (isCurrent()) clearRemoteSyncDismissal(accountId, dismissal);
          return;
        }
        const pending = await pollRemoteSyncControl(accountId, latest.current.enabled);
        if (!isCurrent() || readRemoteSyncDismissal(accountId)) return;
        if (!pending.requestId) {
          if (pending.disable === true && latest.current.enabled) latest.current.onDisable();
          return;
        }
        const received = await consumeRemoteSyncControl(accountId, pending.requestId);
        if (!isCurrent() || readRemoteSyncDismissal(accountId) || !received.accepted) return;
        const generation = received.syncGeneration;
        if (typeof generation !== "number" || !Number.isSafeInteger(generation) || generation < 1) return;
        await latest.current.onEnable(generation, isCurrent);
      } catch (error) {
        // Old edge deployments, offline computers and exhausted admission all
        // leave local consent OFF. The iPhone continues to show waiting.
        if (!disposed && refusedStatus(error)) refusedUntil.current = Date.now() + REMOTE_SYNC_REFUSED_BACKOFF_MS;
      } finally {
        running = false;
        if (!disposed && !offline) {
          const delay = checkAfterRecovery ? 0 : REMOTE_SYNC_POLL_MS;
          schedule(Math.max(delay, refusedUntil.current - Date.now()));
        }
        checkAfterRecovery = false;
      }
    };
    const onOffline = () => {
      offline = true;
      window.clearTimeout(timer);
    };
    const onOnline = () => {
      if (!offline) return;
      offline = false;
      if (running) checkAfterRecovery = true;
      else void tick();
    };
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    void tick();
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, [active, accountId]);
}
