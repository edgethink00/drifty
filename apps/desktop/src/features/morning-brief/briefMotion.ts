/**
 * How the sheet opens over the Calendar and closes again (?briefMotion= picks a review variant on the dev server).
 * rise (chosen): lifts into place and its parts settle in one after another; it sinks a little as it goes.
 * unfold: grows out of the Calendar button with the same settling and closes back into the button.
 * grow: unfold without the settling. pop: the shared dialog scale.
 * Kept in its own module so the Calendar button can read it without loading the brief.
 */
export const BRIEF_MOTIONS = ["rise", "unfold", "grow", "pop"] as const;
export type BriefMotion = (typeof BRIEF_MOTIONS)[number];

export function resolveBriefMotion(search = typeof window === "undefined" ? "" : window.location.search, dev = import.meta.env.DEV): BriefMotion {
  const value = new URLSearchParams(search).get("briefMotion");
  return dev && (BRIEF_MOTIONS as readonly string[]).includes(value ?? "") ? value as BriefMotion : "rise";
}

/** Whether closing lands the sheet in the Calendar button, so the button should answer. */
export function closesIntoButton(motion: BriefMotion): boolean {
  return motion === "unfold" || motion === "grow";
}
