import type { AchievementId } from "./achievementCatalog";

export type AchievementGlyphName = AchievementId | "hidden" | "lock";

/** Line marks drawn for Drifty's achievements; 24 × 24, stroked in the current colour. */
export const ACHIEVEMENT_GLYPH_PATHS: Record<AchievementGlyphName, readonly string[]> = {
  firstFlow: ["M12 20v-7", "M12 13c0-3.3 2.2-5.5 5.5-5.5 0 3.3-2.2 5.5-5.5 5.5Z", "M12 15c0-2.8-1.9-4.6-4.8-4.6 0 2.8 1.9 4.6 4.8 4.6Z"],
  flow90: ["M12 21a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15Z", "M12 13.5V9.5", "M10 3h4"],
  flow180: ["M3 19 9 9l4 6 2-3 6 7H3Z"],
  flow300: ["M3 19 10 8l3.5 5.5 2-2.5L21 19H3Z", "M10 8V3", "M10 3h4.5l-1.2 1.6 1.2 1.6H10"],
  focusDay8h: ["M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z", "M12 3v2", "M12 19v2", "M3 12h2", "M19 12h2", "m5.6 5.6 1.4 1.4", "m17 17 1.4 1.4", "m5.6 18.4 1.4-1.4", "m17 7 1.4-1.4"],
  focusDay12h: ["M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z", "M18.4 12L20.8 12", "M17.5 15.2L19.6 16.4", "M15.2 17.5L16.4 19.6", "M12 18.4L12 20.8", "M8.8 17.5L7.6 19.6", "M6.5 15.2L4.4 16.4", "M5.6 12L3.2 12", "M6.5 8.8L4.4 7.6", "M8.8 6.5L7.6 4.4", "M12 5.6L12 3.2", "M15.2 6.5L16.4 4.4", "M17.5 8.8L19.6 7.6"],
  focusWeek50h: ["M4 20h16", "M5.5 20v-6", "M8.5 20v-9", "M11.5 20v-7", "M14.5 20v-12", "M17.5 20v-8"],
  earlyStart: ["M4 18h16", "M7 18a5 5 0 0 1 10 0", "M12 6v3", "m5.5 11.5 1.4 1.4", "m18.5 11.5-1.4 1.4"],
  nightOwl: ["M19.5 14.5A7.5 7.5 0 1 1 9.5 4.5a6 6 0 0 0 10 10Z"],
  weekendShift: ["M4 8h16v11H4Z", "M9 8V5.5h6V8", "M4 13h16"],
  streak7: ["M5 5h14v15H5Z", "M9 3v4", "M15 3v4", "M5 10h14", "m9 15 2 2 4-4"],
  streak30: ["M5 5h14v15H5Z", "M9 3v4", "M15 3v4", "M5 10h14", "M9 14h.01", "M12 14h.01", "M15 14h.01", "M9 17h.01", "M12 17h.01"],
  streak100: ["M5 5h14v15H5Z", "M9 3v4", "M15 3v4", "M5 10h14", "m12 12.4 1.2 2.3 2.5.4-1.8 1.8.4 2.5-2.3-1.2-2.3 1.2.4-2.5-1.8-1.8 2.5-.4Z"],
  eightHourWeek: ["M5 5h14v15H5Z", "M9 3v4", "M15 3v4", "M5 10h14", "M12 16.6a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2Z", "M15 16.3L16.1 16.7", "M13.3 18L13.7 19.1", "M10.7 18L10.3 19.1", "M9 16.3L7.9 16.7", "M9 13.7L7.9 13.3", "M10.7 12L10.3 10.9", "M13.3 12L13.7 10.9", "M15 13.7L16.1 13.3"],
  focus100h: ["M7 4h10l3.5 5L12 20 3.5 9 7 4Z", "M3.5 9h17", "m9.5 4 2.5 16 2.5-16"],
  focus1000h: ["M4 20h16", "M5 16.5 3.5 7l5 4L12 4.5l3.5 6.5 5-4-1.5 9.5H5Z"],
  driftDay: ["M3 8c2-1.6 4-1.6 6 0s4 1.6 6 0 4-1.6 6 0", "M3 13c2-1.6 4-1.6 6 0s4 1.6 6 0 4-1.6 6 0", "M3 18c2-1.6 4-1.6 6 0s4 1.6 6 0 4-1.6 6 0"],
  noDriftDay: ["M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z", "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z", "M12 12h.01"],
  comeback: ["m4 16 5-5 4 4 7-7", "M15 8h5v5"],
  longHaul: ["M3 10.5 12 5l9 5.5", "M6.5 11h11v6.5h-11Z", "M4 20h16"],
  allDayer: ["M5 9h11v5.5a4.5 4.5 0 0 1-4.5 4.5h-2A4.5 4.5 0 0 1 5 14.5V9Z", "M16 10.5h1.5a2.5 2.5 0 0 1 0 5H16", "M8.5 3.5v3", "M12.5 3.5v3"],
  hidden: ["M9.5 9.2a2.5 2.5 0 1 1 3.6 2.3c-.7.3-1.1.9-1.1 1.6v.4", "M12 17h.01"],
  lock: ["M7 11h10v9H7Z", "M9.5 11V8.5a2.5 2.5 0 0 1 5 0V11"],
};

export function AchievementGlyph({ name, className }: { readonly name: AchievementGlyphName; readonly className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {ACHIEVEMENT_GLYPH_PATHS[name].map((d) => <path key={d} d={d} />)}
    </svg>
  );
}

