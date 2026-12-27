import type { AiConnectionStatus } from "./AiConnectionStatusBar";
import type { AiConnectionIssueKind } from "./aiConnectionHealth";
import { aiFailureResolvesWithoutUser } from "./aiFailureGuidance";

const ISSUE_KINDS: readonly AiConnectionIssueKind[] = [
  "network", "provider", "entitlement", "authentication", "credits", "access", "model_unavailable", "rate_limited", "unavailable",
];

/**
 * The AI failure the macOS bottom-right notice speaks for, or null.
 *
 * The sidebar carries no AI status. The notice appears only for a real failure
 * the person has to act on (aiFailureGuidance's needsUserAction): rate limiting
 * and provider capacity resolve on their own and stay quiet, as they do for the
 * sidebar recovery card. Setup and plan states (no issueKind) are offers rather
 * than failures; the sidebar card and the Calendar recovery block speak for
 * them, and onboarding never finishes without AI.
 *
 * A network failure also waits until repeated checks confirm it, as the sidebar
 * recovery card does, so waking from sleep or a Wi-Fi change raises nothing.
 */
export function aiConnectionNoticeIssue(
  status: Pick<AiConnectionStatus, "tone" | "issueKind">,
  { disconnectConfirmed }: { readonly disconnectConfirmed: boolean },
): AiConnectionIssueKind | null {
  if (status.tone !== "error" && status.tone !== "warning") return null;
  if (status.issueKind === null) return null;
  if (status.issueKind === "network" && !disconnectConfirmed) return null;
  return aiFailureResolvesWithoutUser(status.issueKind) ? null : status.issueKind;
}

export function aiIssueKindOrNull(value: unknown): AiConnectionIssueKind | null {
  return ISSUE_KINDS.find((kind) => kind === value) ?? null;
}

/** Dev-only: ?aiNoticePreview=network (or another issue kind) shows the notice with sample data. */
export function readAiNoticePreview(): AiConnectionIssueKind | null {
  if (!import.meta.env.DEV || typeof window === "undefined") return null;
  return aiIssueKindOrNull(new URLSearchParams(window.location.search).get("aiNoticePreview"));
}
