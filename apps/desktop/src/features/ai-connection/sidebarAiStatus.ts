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
 * quiet, as the filled-in timeline already shows that things work. In the
 * open sidebar an AI card above already says it, so the row steps aside;
 * the collapsed rail hides the card, so its chip stays.
 */
export function sidebarAiStatusVisible(
  status: Pick<AiConnectionStatus, "tone">,
  { railCollapsed, cardKind }: { readonly railCollapsed: boolean; readonly cardKind: string | null },
): boolean {
  if (status.tone !== "error" && status.tone !== "warning") return false;
  if (railCollapsed) return true;
  return cardKind === null || !AI_CARD_KINDS.has(cardKind);
}
