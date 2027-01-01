import type { ErrorEvent, EventHint } from "@sentry/react";

import { detectHostPlatform } from "../api/accessibilityClient";
import { sanitizeSentryEvent } from "./sentryPrivacy";

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_REPORTS_PER_DAY = 10;
const MAX_TRACKED_FAILURES = 64;
// The names native reports use, so both kinds are counted per operating system.
const OS_NAMES: Readonly<Record<string, string>> = { macos: "macOS", windows: "Windows" };

const SAFE_CODE_PATTERN = /^[A-Za-z0-9_-]{1,40}$/;
// Parser errors, Rust debug output and JSON.stringify quote the data they
// failed on with double quotes. Engine messages name code in single quotes.
const QUOTED_DATA_PATTERN = /"(?:\\.|[^"\\])*(?:"|$)/g;
const WEB_URL_PATTERN = /\bhttps?:\/\/[^\s"'<>]+/gi;
const OWN_HOST_PATTERN = /^(?:localhost|127\.0\.0\.1|(?:.+\.)?(?:localhost|drifty\.so|supabase\.co))$/;
// How supabase-js words a request that got no response, such as "TypeError: Load failed".
const NO_RESPONSE_PATTERN = /^\w*Error: /;

type ReportLimit = {
  readonly now?: () => number;
};

/**
 * Decides what an interface error report may contain and how often it is sent.
 *
 * - A server error keeps its code. Its message, details and hint can quote the
 *   row being saved, so they stay on the computer.
 * - A rejected object keeps its code only: its keys and values can be activity,
 *   and a rejected DOM event describes the element it came from.
 * - Quoted data and addresses of other sites are removed from the error text.
 * - A request that never reached the server is not an app error and is dropped.
 * - While a window stays open, the same failure is sent once a day with the number
 *   of repeats, and the window sends at most ten reports a day, so one broken install cannot use up the
 *   error quota every other report depends on.
 */
export function createSentryBeforeSend({ now = Date.now }: ReportLimit = {}) {
  const failures = new Map<string, { sentAt: number | null; repeats: number }>();
  let sentTimes: number[] = [];

  return (event: ErrorEvent, hint: EventHint = {}): ErrorEvent | null => {
    const original = hint.originalException;
    if (isServerError(event, original)) {
      const code = readSafeCode(original);
      if (!code && NO_RESPONSE_PATTERN.test(readMessage(original))) return null;
      replaceException(event, "ServerError", code ? `Server request failed (${code})` : "Server request failed");
    } else if (isPlainFailure(original)) {
      const code = readSafeCode(original);
      replaceException(event, "RejectedObject", code ? `Rejected with an object (${code})` : "Rejected with an object");
    }

    const report = sanitizeSentryEvent(event);
    const osName = OS_NAMES[detectHostPlatform()];
    if (osName) report.contexts = { os: { name: osName } };
    report.message = withoutActivityText(report.message);
    for (const value of report.exception?.values ?? []) value.value = withoutActivityText(value.value);

    const time = now();
    const key = failureKey(report);
    const previous = failures.get(key);
    sentTimes = sentTimes.filter((sentAt) => time - sentAt < DAY_MS);
    const sentToday = previous?.sentAt != null && time - previous.sentAt < DAY_MS;
    if (sentToday || sentTimes.length >= MAX_REPORTS_PER_DAY) {
      remember(failures, key, { sentAt: previous?.sentAt ?? null, repeats: (previous?.repeats ?? 0) + 1 });
      return null;
    }
    if (previous?.repeats) report.extra = { ...report.extra, unreportedRepeats: previous.repeats };
    remember(failures, key, { sentAt: time, repeats: 0 });
    sentTimes.push(time);
    return report;
  };
}

function isServerError(event: ErrorEvent, original: unknown): boolean {
  if (event.contexts?.supabase) return true;
  return isObject(original) && "code" in original && "details" in original && "hint" in original;
}

function isPlainFailure(original: unknown): boolean {
  return isObject(original)
    && !(original instanceof Error)
    && !(original instanceof DOMException);
}

function readSafeCode(original: unknown): string | null {
  const code = isObject(original) ? original.code : undefined;
  return typeof code === "string" && SAFE_CODE_PATTERN.test(code) ? code : null;
}

function readMessage(original: unknown): string {
  return isObject(original) && typeof original.message === "string" ? original.message : "";
}

function replaceException(event: ErrorEvent, type: string, value: string): void {
  // The SDK puts a rejected object's contents in extra and its keys in the text.
  delete event.extra?.__serialized__;
  event.message = undefined;
  // Linked causes come first and carry the same server text; keep the last one.
  const outermost = last(event.exception?.values);
  event.exception = { values: [{ ...outermost, type, value }] };
}

function withoutActivityText(text: string | undefined): string | undefined {
  return text
    ?.replace(QUOTED_DATA_PATTERN, '"[text]"')
    .replace(WEB_URL_PATTERN, (url) => (isOwnUrl(url) ? url : "[url]"));
}

function isOwnUrl(url: string): boolean {
  try {
    return OWN_HOST_PATTERN.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

function failureKey(event: ErrorEvent): string {
  const exception = last(event.exception?.values);
  const frame = last(exception?.stacktrace?.frames);
  return JSON.stringify([
    exception?.type,
    exception?.value ?? event.message,
    frame?.filename,
    frame?.lineno,
    frame?.colno,
  ]);
}

function remember<Value>(entries: Map<string, Value>, key: string, value: Value): void {
  entries.delete(key);
  entries.set(key, value);
  if (entries.size > MAX_TRACKED_FAILURES) entries.delete(entries.keys().next().value as string);
}

function last<Value>(values: readonly Value[] | undefined): Value | undefined {
  return values?.[values.length - 1];
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
