/** How the Calendar header's morning brief button looks. Design review on the dev
 * server only (?briefIcon=&briefCount=&briefChrome=&briefPlace=&briefShape=&briefGap=); production always
 * uses the default. Kept out of the lazily loaded button so the App can read it. */
export const BRIEF_ICONS = ["list", "resume", "clipboard", "inbox", "coffee", "bubble", "flag", "bookmark"] as const;
export const BRIEF_COUNTS = ["badge", "accent", "dot", "inline", "none"] as const;
export const BRIEF_CHROMES = ["outline", "ghost", "fill"] as const;
/** start/mid/end sit in the header row; the others are moved there only for review. */
export const BRIEF_PLACES = ["start", "mid", "end", "title", "toolbar-start", "toolbar-end", "panel"] as const;
export const BRIEF_GAPS = ["0", "4", "8", "12", "16", "24"] as const;
export const BRIEF_SHAPES = ["rounded", "circle", "circle32", "square"] as const;

export type BriefEntryStyle = {
  readonly icon: (typeof BRIEF_ICONS)[number];
  readonly count: (typeof BRIEF_COUNTS)[number];
  readonly chrome: (typeof BRIEF_CHROMES)[number];
  readonly place: (typeof BRIEF_PLACES)[number];
  readonly shape: (typeof BRIEF_SHAPES)[number];
  /** Space between the button and its neighbour, in px. */
  readonly gap: (typeof BRIEF_GAPS)[number];
};

export const DEFAULT_BRIEF_ENTRY: BriefEntryStyle = { icon: "list", count: "badge", chrome: "outline", place: "start", shape: "rounded", gap: "8" };

function pick<T extends string>(params: URLSearchParams, key: string, options: readonly T[], fallback: T): T {
  const value = params.get(key);
  return value !== null && (options as readonly string[]).includes(value) ? value as T : fallback;
}

export function resolveBriefEntryStyle(
  search = typeof window === "undefined" ? "" : window.location.search,
  dev = import.meta.env.DEV,
): BriefEntryStyle {
  if (!dev) return DEFAULT_BRIEF_ENTRY;
  const params = new URLSearchParams(search);
  return {
    icon: pick(params, "briefIcon", BRIEF_ICONS, DEFAULT_BRIEF_ENTRY.icon),
    count: pick(params, "briefCount", BRIEF_COUNTS, DEFAULT_BRIEF_ENTRY.count),
    chrome: pick(params, "briefChrome", BRIEF_CHROMES, DEFAULT_BRIEF_ENTRY.chrome),
    place: pick(params, "briefPlace", BRIEF_PLACES, DEFAULT_BRIEF_ENTRY.place),
    shape: pick(params, "briefShape", BRIEF_SHAPES, DEFAULT_BRIEF_ENTRY.shape),
    gap: pick(params, "briefGap", BRIEF_GAPS, DEFAULT_BRIEF_ENTRY.gap),
  };
}
