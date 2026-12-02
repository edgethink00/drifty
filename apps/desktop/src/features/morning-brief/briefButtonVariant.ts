/** Which Calendar header entry the morning brief uses. Design review on the dev
 * server only (?briefButton=...); production always uses the default. Kept out of
 * the lazily loaded entry so the App can read it without loading that module. */
export const BRIEF_BUTTON_VARIANTS = ["icon", "label", "dots", "ring", "split", "tab", "link", "soft", "solid", "terminal", "agents", "note"] as const;
export type BriefButtonVariant = (typeof BRIEF_BUTTON_VARIANTS)[number];
export const DEFAULT_BRIEF_BUTTON: BriefButtonVariant = "label";

export function resolveBriefButtonVariant(
  search = typeof window === "undefined" ? "" : window.location.search,
  dev = import.meta.env.DEV,
): BriefButtonVariant {
  const value = new URLSearchParams(search).get("briefButton");
  return dev && (BRIEF_BUTTON_VARIANTS as readonly string[]).includes(value ?? "") ? value as BriefButtonVariant : DEFAULT_BRIEF_BUTTON;
}
