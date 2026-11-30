import type { AiConnectionStatus } from "./AiConnectionStatusBar";

/**
 * Sidebar cards that already speak for the AI connection: Drifty Cloud and
 * trial offers, a broken provider's recovery card and a local model's
 * download. Tracker, phone app, sync and billing cards are about other things.
 */
const AI_CARD_KINDS: ReadonlySet<string> = new Set(["ai", "upgrade", "trial", "trial-ended", "download", "preparing"]);

/**
 * The macOS sidebar names the AI connection only when the person has to act:
 * an error, a warning or setup. Connected, checking and classifying stay
 * quiet, as the filled-in timeline already shows that things work.
 *
 * Setup and plan states (no issueKind) are offers, not failures: they follow
 * the AI card. While the card is there, open or folded, nothing else shows;
 * once the person has dismissed it, a quiet row (chip on the rail) remains.
 * A real failure always keeps its rail chip, as the rail hides the card; in
 * the open sidebar it steps aside for a recovery card that already says it.
 */
export function sidebarAiStatusVisible(
  status: Pick<AiConnectionStatus, "tone" | "issueKind">,
  { railCollapsed, cardKind }: { readonly railCollapsed: boolean; readonly cardKind: string | null },
): boolean {
  if (status.tone !== "error" && status.tone !== "warning") return false;
  const aiCardShown = cardKind !== null && AI_CARD_KINDS.has(cardKind);
  if (status.issueKind === null) return !aiCardShown;
  return railCollapsed || !aiCardShown;
}
