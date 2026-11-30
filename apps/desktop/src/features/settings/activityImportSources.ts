import type { ActivityImportProvider } from "@drifty/domain";

import { formatLocalizedDateRangeLabel, localDateKey } from "../../lib/formatting";
import type { DisplayLanguage } from "../localization/languagePreference";
import type { TranslationKey } from "../localization/translations";

/** Apps whose exports Drifty reads. `timeline` sources restore calendar records; others keep app totals. */
export const ACTIVITY_IMPORT_SOURCES = [
  { id: "rize", name: "Rize", formats: "CSV", accept: ".csv", timeline: true },
  { id: "activitywatch", name: "ActivityWatch", formats: "JSON", accept: ".json", timeline: true },
  { id: "timing", name: "Timing", formats: "CSV · JSON", accept: ".csv,.json", timeline: true },
  { id: "manictime", name: "ManicTime", formats: "CSV", accept: ".csv", timeline: true },
  { id: "rescuetime", name: "RescueTime", formats: "CSV", accept: ".csv", timeline: false },
  { id: "drifty", name: "Drifty", formats: "CSV · JSON", accept: ".csv,.json", timeline: true },
] as const satisfies readonly {
  readonly id: ActivityImportProvider;
  readonly name: string;
  readonly formats: string;
  readonly accept: string;
  readonly timeline: boolean;
}[];

export type ActivityImportSource = (typeof ACTIVITY_IMPORT_SOURCES)[number];

export function activityImportSource(id: ActivityImportProvider): ActivityImportSource {
  return ACTIVITY_IMPORT_SOURCES.find((source) => source.id === id) ?? ACTIVITY_IMPORT_SOURCES[0];
}

/** The days an import covers in the app's date-range notation, naming the year outside the current one. */
export function activityImportDateRange(start: string, end: string, language: DisplayLanguage): string {
  const first = localDateKey(new Date(start));
  // The end is the moment the last record stops: one ending at midnight belongs to the day before.
  const last = localDateKey(new Date(Math.max(Date.parse(start), Date.parse(end) - 1)));
  const thisYear = localDateKey(new Date()).slice(0, 4);
  const withYear = first.slice(0, 4) !== thisYear || last.slice(0, 4) !== thisYear;
  return formatLocalizedDateRangeLabel(first, last, language, { withYear });
}

/**
 * Recognizes exports whose shape is distinctive, so a file chosen under the
 * wrong app still reads correctly. Timing and ManicTime share a generic
 * interval layout and keep the person's choice.
 */
export function detectActivityImportProvider(contents: string): ActivityImportProvider | null {
  const head = contents.replace(/^\uFEFF/, "").trimStart().slice(0, 4096);
  if (head.startsWith("{") || head.startsWith("[")) {
    if (/"buckets"\s*:|"aw-watcher-/.test(head)) return "activitywatch";
    if (/"app"\s*:\s*"Drifty"/.test(head)) return "drifty";
    return null;
  }
  const header = head.split(/\r?\n/, 1)[0].toLowerCase();
  if (header.includes("bundle id") && header.includes("app name")) return "rize";
  if (header.startsWith("started_at,ended_at,duration_seconds,app")) return "drifty";
  if (header.includes("time spent") || /^"?\d{4}-\d\d-\d\d[ t]/.test(header)) return "rescuetime";
  return null;
}

/** Exports are UTF-8 or, from some Windows tools, UTF-16 with a byte-order mark. */
export function decodeActivityImportFile(bytes: Uint8Array): string {
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le"
    : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8";
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch {
    throw new Error("malformed_file");
  }
}

const ERRORS = {
  activitywatch_missing_afk: "settings.importRecords.missingAfk",
  invalid_timezone: "settings.importRecords.invalidTimezone",
  wrong_format: "settings.importRecords.wrongFormat",
  malformed_file: "settings.importRecords.malformed",
  empty_file: "settings.importRecords.empty",
  too_large: "settings.importRecords.tooLarge",
  drop_too_large: "settings.importRecords.dropTooLarge",
  preview_changed: "settings.importRecords.changed",
} as const satisfies Record<string, TranslationKey>;

export function activityImportErrorCode(error: unknown): keyof typeof ERRORS | null {
  const message = error instanceof Error ? error.message : String(error);
  return (Object.keys(ERRORS) as (keyof typeof ERRORS)[]).find((code) => message.endsWith(code)) ?? null;
}

export function activityImportErrorMessage(error: unknown): TranslationKey {
  const code = activityImportErrorCode(error);
  return code ? ERRORS[code] : "settings.importRecords.failed";
}
