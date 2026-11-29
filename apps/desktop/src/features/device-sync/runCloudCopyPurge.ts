/** Which step failed: before the cloud copy was deleted, or after it, while this computer was being cleared. */
export type CloudCopyPurgeFailure = "cloud" | "local";

export type CloudCopyPurgeOutcome =
  | { readonly kind: "done" }
  /** Another account signed in while it ran; nothing is reported to the new one. */
  | { readonly kind: "superseded" }
  | { readonly kind: "failed"; readonly stage: CloudCopyPurgeFailure; readonly error: unknown };

export type CloudCopyPurgeSteps = {
  /** The signed-in account at the moment the person confirmed. */
  readonly accountId: string | null;
  readonly isCurrentAccount: (accountId: string) => boolean;
  /** Turns this computer's sync off before anything is deleted and returns the toggle generation it now owns. */
  readonly stopSync: (accountId: string) => number;
  readonly isCurrentGeneration: (generation: number) => boolean;
  readonly keepSyncOff: () => void;
  readonly clearLocalGeneration: () => Promise<void>;
  readonly purgeCloud: (accountId: string) => Promise<{ readonly syncGeneration: number }>;
  readonly reconcileLocal: (syncGeneration: number) => Promise<void>;
  readonly refresh: () => void;
};

/**
 * Deletes the account's cloud copy, then brings this computer's sync state in
 * line with it. The outcome records how far it got so Settings can say what
 * happened instead of failing silently.
 */
export async function runCloudCopyPurge(steps: CloudCopyPurgeSteps): Promise<CloudCopyPurgeOutcome> {
  const { accountId } = steps;
  if (!accountId) {
    return { kind: "failed", stage: "cloud", error: new Error("Device sync requires a signed-in account.") };
  }
  let cloudDeleted = false;
  try {
    const generation = steps.stopSync(accountId);
    await steps.clearLocalGeneration();
    // Purge must not depend on the paid devices endpoint: an expired Pro
    // account still owns its cloud copy and can delete it immediately.
    const purge = await steps.purgeCloud(accountId);
    cloudDeleted = true;
    if (!steps.isCurrentAccount(accountId)) return { kind: "superseded" };
    // The cloud deletion happened either way. A newer toggle may own the
    // visible switch; this computer's copy is still reconciled.
    if (steps.isCurrentGeneration(generation)) steps.keepSyncOff();
    await steps.reconcileLocal(purge.syncGeneration);
    steps.refresh();
    return { kind: "done" };
  } catch (error) {
    if (!steps.isCurrentAccount(accountId)) return { kind: "superseded" };
    return { kind: "failed", stage: cloudDeleted ? "local" : "cloud", error };
  }
}
