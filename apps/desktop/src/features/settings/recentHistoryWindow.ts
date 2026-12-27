export type RecentHistoryMinutes = 10 | 60;

export type RecentHistoryWindow = Readonly<{ start: string; end: string }>;

/** Freeze once when opening confirmation. Match the displayed second exactly. */
export function recentHistoryWindow(minutes: RecentHistoryMinutes, selectedAtMs: number): RecentHistoryWindow {
  const end = Math.floor(selectedAtMs / 1_000) * 1_000;
  return { start: new Date(end - minutes * 60_000).toISOString(), end: new Date(end).toISOString() };
}

/** Keep dates at midnight and include offsets when a clock hour repeats. */
export function formatRecentHistoryWindow(window: RecentHistoryWindow, locale: string, timeZone?: string): string {
  const start = new Date(window.start);
  const end = new Date(window.end);
  const day = new Intl.DateTimeFormat(locale, { year: "numeric", month: "numeric", day: "numeric", timeZone });
  const offset = new Intl.DateTimeFormat("en", { timeZone, timeZoneName: "longOffset" });
  const zoneAt = (date: Date) => offset.formatToParts(date).find((part) => part.type === "timeZoneName")?.value;
  const format = new Intl.DateTimeFormat(locale, {
    hour: "numeric", minute: "2-digit", second: "2-digit", timeZone,
    ...(day.format(start) !== day.format(end) ? { year: "numeric", month: "short", day: "numeric" } : {}),
    ...(zoneAt(start) !== zoneAt(end) ? { timeZoneName: "shortOffset" } : {}),
  });
  // Don't let formatRange elide different UTC offsets from a repeated hour.
  return `${format.format(start)} – ${format.format(end)}`;
}

/** Short form for the system alert: minutes only, and dates only past midnight. */
export function formatRecentHistoryPeriod(window: RecentHistoryWindow, locale: string, timeZone?: string): string {
  const start = new Date(window.start);
  const end = new Date(window.end);
  const offset = new Intl.DateTimeFormat("en", { timeZone, timeZoneName: "longOffset" });
  const zoneAt = (date: Date) => offset.formatToParts(date).find((part) => part.type === "timeZoneName")?.value;
  const time = { hour: "numeric", minute: "2-digit", timeZone } as const;
  // formatRange would hide which side of a repeated clock hour is meant.
  if (zoneAt(start) !== zoneAt(end)) {
    const format = new Intl.DateTimeFormat(locale, { ...time, timeZoneName: "shortOffset" });
    return `${format.format(start)} – ${format.format(end)}`;
  }
  const day = new Intl.DateTimeFormat("en", { dateStyle: "short", timeZone });
  const crossesMidnight = day.format(start) !== day.format(end);
  const format = new Intl.DateTimeFormat(locale, { ...time, ...(crossesMidnight ? { month: "short", day: "numeric" } : {}) });
  // The configured TypeScript library predates formatRange; supported WebViews have it.
  return (format as Intl.DateTimeFormat & { formatRange(start: Date, end: Date): string }).formatRange(start, end);
}
