import type { ActivitySegment, TimelinePage, TimelinePageQuery } from "@drifty/domain";

export type RecordsExportFormat = "csv" | "json";

/** One exported activity. Column names stay in English so scripts and spreadsheets can rely on them. */
export type RecordsExportRow = {
  readonly started_at: string;
  readonly ended_at: string;
  readonly duration_seconds: number;
  readonly app: string;
  readonly bundle_id: string;
  readonly window_title: string;
  readonly browser: string;
  readonly site: string;
  readonly page_title: string;
  readonly url: string;
  readonly category: string;
  readonly category_name: string;
  readonly productivity: string;
  readonly device: string;
};

export const RECORDS_EXPORT_COLUMNS: readonly (keyof RecordsExportRow)[] = [
  "started_at", "ended_at", "duration_seconds", "app", "bundle_id", "window_title", "browser",
  "site", "page_title", "url", "category", "category_name", "productivity", "device",
];

/** Calendar days, inclusive. `all` reaches back to the first record. */
export type RecordsExportRange = { readonly start?: string; readonly end?: string };

const EARLIEST_DAY = "2000-01-01";
const PAGE_LIMIT = 500;

/** Every activity in the range, oldest first, read page by page. */
export async function collectExportSegments(
  range: RecordsExportRange,
  today: string,
  fetchPage: (query: TimelinePageQuery) => Promise<TimelinePage>,
): Promise<ActivitySegment[]> {
  const start = `${range.start ?? EARLIEST_DAY}T00:00:00`;
  const end = `${range.end ?? today}T23:59:59`;
  const segments: ActivitySegment[] = [];
  const seen = new Set<string>();
  let cursor: { beforeEndedAt: string; beforeSegmentId: string } | null = null;
  for (;;) {
    const page = await fetchPage({ start, end, limit: PAGE_LIMIT, ...(cursor ?? {}) });
    for (const segment of page.items) {
      if (seen.has(segment.id)) continue;
      seen.add(segment.id);
      segments.push(segment);
    }
    if (!page.hasMore || !page.nextCursor) break;
    cursor = page.nextCursor;
  }
  return segments.sort((left, right) => left.startedAt.localeCompare(right.startedAt) || left.id.localeCompare(right.id));
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/**
 * The tracker stores UTC instants. A spreadsheet shows the cell as written, so
 * each time is written in this computer's local time with its offset:
 * 2026-11-30T10:20:00+09:00 reads as the hour it happened and still names the
 * exact instant. A value that does not parse is kept as it is.
 */
export function localTimestamp(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const offset = -date.getTimezoneOffset();
  const sign = offset >= 0 ? "+" : "-";
  const zone = sign + pad(Math.floor(Math.abs(offset) / 60)) + ":" + pad(Math.abs(offset) % 60);
  return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate())
    + "T" + pad(date.getHours()) + ":" + pad(date.getMinutes()) + ":" + pad(date.getSeconds()) + zone;
}

/** With device sync on, the timeline also holds the user's other computers; each row names its device. */
export function exportRows(
  segments: readonly ActivitySegment[],
  categoryName: (category: string) => string,
  deviceName: (deviceId: string | null | undefined) => string = () => "",
): RecordsExportRow[] {
  return segments.map((segment) => {
    const category = segment.classification?.category ?? "unknown";
    return {
      started_at: localTimestamp(segment.startedAt),
      ended_at: localTimestamp(segment.endedAt),
      duration_seconds: Math.round(segment.durationSeconds),
      app: segment.appName,
      bundle_id: segment.bundleId ?? "",
      window_title: segment.windowTitle ?? "",
      browser: segment.browserName ?? "",
      site: segment.siteDomain ?? "",
      page_title: segment.siteTitle ?? "",
      url: segment.siteUrl ?? "",
      category,
      category_name: categoryName(category),
      productivity: segment.classification?.productivity ?? "",
      device: deviceName(segment.deviceId),
    };
  });
}

function csvCell(value: string | number): string {
  // Spreadsheet apps can treat imported titles and other text as formulas,
  // even when the CSV field is quoted. Mark those values as literal text.
  const text = typeof value === "string" && /^(?:[\t\r\n]|\s*[=+@＝＋－＠-])/u.test(value)
    ? "'" + value
    : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function recordsToCsv(rows: readonly RecordsExportRow[]): string {
  const lines = [RECORDS_EXPORT_COLUMNS.join(",")];
  for (const row of rows) lines.push(RECORDS_EXPORT_COLUMNS.map((column) => csvCell(row[column])).join(","));
  return lines.join("\r\n") + "\r\n";
}

export function recordsToJson(rows: readonly RecordsExportRow[], range: { readonly start: string; readonly end: string }, exportedAt: string): string {
  return JSON.stringify({ app: "Drifty", exportedAt, range, count: rows.length, records: rows }, null, 2) + "\n";
}

/** drifty-records-2026-11-01-to-2026-11-30.csv, or drifty-records-until-2026-11-30.json for everything. */
export function recordsExportFileName(range: RecordsExportRange, today: string, format: RecordsExportFormat): string {
  const end = range.end ?? today;
  const span = range.start ? (range.start === end ? range.start : `${range.start}-to-${end}`) : `until-${end}`;
  return `drifty-records-${span}.${format}`;
}

