import { useEffect, useRef } from "react";
import { shouldUsePreviewData } from "../../lib/api/previewData";
import { consumeRemoteSyncControl, dismissRemoteSyncControl, pollRemoteSyncControl } from "./deviceSyncApi";
import { clearRemoteSyncDismissal, markRemoteSyncDismissal, readRemoteSyncDismissal } from "./remoteSyncDismissal";

/** While the person is looking at Drifty, an iPhone request arrives within this. */
export const REMOTE_SYNC_POLL_MS = 30_000;
/** In the background (menu bar, another app in front) a request waits at most
 * this long, the same cadence as the regular sync cycle. Focusing Drifty checks
 * at once. Every poll is a billed Edge Function call, so an always-open window
 * must not ask twice a minute around the clock. */
export const REMOTE_SYNC_BACKGROUND_POLL_MS = 3 * 60 * 1000;
/** The server refused this computer (no paid access, device limit, rate limit).
 * Asking again every 30 seconds cannot change that answer. */
export const REMOTE_SYNC_REFUSED_BACKOFF_MS = 15 * 60 * 1000;
/** Switching back to Drifty checks at once, but rapid app switching does not
 * turn into a burst of calls. */
export const REMOTE_SYNC_FOCUS_MIN_GAP_MS = 10_000;
const REFUSED_STATUSES = new Set([402, 403, 429]);
// Interval timers drift by a few milliseconds; a due check must not slip a whole tick.
const TIMER_SLACK_MS = 1_000;

function isAttentive(): boolean {
  return typeof document !== "undefined" && document.visibilityState === "visible" && document.hasFocus();
}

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
  useEffect(() => {
    if (previousAccount.current !== accountId) {
      markRemoteSyncDismissal(previousAccount.current);
      previousAccount.current = accountId;
    }
  }, [accountId]);

  useEffect(() => {
    if (!active || !accountId || shouldUsePreviewData()) return;
    let disposed = false;
    let running = false;
    let lastPollAt = Number.NEGATIVE_INFINITY;
    let refusedUntil = 0;
    const tick = async (immediate = false) => {
      if (disposed || running) return;
      const now = Date.now();
      if (now < refusedUntil) return;
      const minGap = immediate ? REMOTE_SYNC_FOCUS_MIN_GAP_MS : isAttentive() ? 0 : REMOTE_SYNC_BACKGROUND_POLL_MS;
      if (now - lastPollAt + TIMER_SLACK_MS < minGap) return;
      lastPollAt = now;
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
        if (refusedStatus(error)) refusedUntil = Date.now() + REMOTE_SYNC_REFUSED_BACKOFF_MS;
      } finally {
        running = false;
      }
    };
    void tick(true);
    const interval = window.setInterval(() => { void tick(); }, REMOTE_SYNC_POLL_MS);
    const focus = () => { void tick(true); };
    const visible = () => { if (document.visibilityState === "visible") void tick(true); };
    window.addEventListener("focus", focus);
    window.addEventListener("online", focus);
    document.addEventListener("visibilitychange", visible);
    return () => {
      disposed = true;
      window.clearInterval(interval);
      window.removeEventListener("focus", focus);
      window.removeEventListener("online", focus);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [active, accountId]);
}
