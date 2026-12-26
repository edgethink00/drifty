import { invoke } from "@tauri-apps/api/core";
import { buildBoundedHistoryRequest, type BoundedScope } from "./deviceSyncApi";

/** Native result of one confirmed exact deletion. A rejection means unknown. */
export type RecentHistoryOutcome = "deleted" | "unsupported" | "deviceUnsupported";

// A server without exact deletion is asked again occasionally, not every cycle.
const UNSUPPORTED_RECHECK_MS = 60 * 60 * 1000;
let unsupported: { account: string; until: number } | null = null;

export function isBoundedHistoryUnsupported(account: string, now = Date.now()): boolean {
  return unsupported !== null && unsupported.account === account && now < unsupported.until;
}

/**
 * Apply the account's exact cuts on this computer. Asking is also how it tells
 * the server that it can apply them. Resolves true when local history changed.
 */
export async function receiveBoundedHistoryCuts(scope: BoundedScope): Promise<boolean> {
  if (isBoundedHistoryUnsupported(scope.account)) return false;
  const sync = await buildBoundedHistoryRequest(scope);
  const received = await invoke<"changed" | "unchanged" | "unsupported">("receive_recent_history_cuts", { sync });
  unsupported = received === "unsupported" ? { account: scope.account, until: Date.now() + UNSUPPORTED_RECHECK_MS } : null;
  return received === "changed";
}

export async function deleteBoundedHistory(id: string, scope: BoundedScope, isCurrent: () => boolean): Promise<RecentHistoryOutcome> {
  const sync = await buildBoundedHistoryRequest(scope);
  if (!isCurrent()) throw new Error("Recent history scope changed");
  return invoke<RecentHistoryOutcome>("confirm_recent_history_selection", { id, sync });
}
