import {
  categorizeActivity,
  isFailedForegroundCaptureSegment,
  type ActivitySegment,
  type ClassificationOptions,
} from "@drifty/domain";

/** One column of a card's chart: how much of its time was focus and how much drift, 0 to 1. */
export type CompanionMomentSlice = { readonly focus: number; readonly drift: number };

/**
 * The picture on a Companion card, as plain data so it survives the trip to
 * the Companion window. Every chart is drawn from the user's own record; the
 * producers leave the art out when they have no record to draw.
 */
export type CompanionMomentArt =
  /** A pomodoro starting: one match per round, the first one lit. */
  | { readonly kind: "match"; readonly rounds: number }
  /** Today by the hour, from startHour. */
  | { readonly kind: "hours"; readonly startHour: number; readonly slices: readonly CompanionMomentSlice[] }
  /** A finished session, one column per round, or per equal part when it had no rounds. */
  | { readonly kind: "session"; readonly numbered: boolean; readonly slices: readonly CompanionMomentSlice[] }
  /** Where today stands among everyone, as a place under a bell curve. */
  | { readonly kind: "standing"; readonly topPercent: number }
  /** Each earlier day's longest run, the best of them, and the run that beat it. */
  | { readonly kind: "record"; readonly days: readonly number[]; readonly previousBest: number; readonly current: number }
  /** A weekly first place. */
  | { readonly kind: "first" };

export type CompanionMomentRange = { readonly start: number; readonly end: number };

const HOUR = 60 * 60 * 1000;
const MIN_HOUR_COLUMNS = 12;
const MAX_HOUR_COLUMNS = 18;
const DEFAULT_START_HOUR = 8;

/** The share of focus and drift in each range. Idle and unclassified time stays empty. */
export function sliceCompanionActivity(
  segments: readonly ActivitySegment[],
  ranges: readonly CompanionMomentRange[],
  classificationOptions?: ClassificationOptions,
): CompanionMomentSlice[] {
  const totals = ranges.map(() => ({ focus: 0, drift: 0 }));
  for (const segment of segments) {
    if (segment.durationSeconds <= 0 || isFailedForegroundCaptureSegment(segment)) continue;
    const start = Date.parse(segment.startedAt);
    const end = Date.parse(segment.endedAt);
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    let productivity: string | null = null;
    ranges.forEach((range, index) => {
      const overlap = Math.min(end, range.end) - Math.max(start, range.start);
      if (overlap <= 0) return;
      productivity ??= categorizeActivity(segment, classificationOptions);
      if (productivity === "focus") totals[index].focus += overlap;
      else if (productivity === "drift") totals[index].drift += overlap;
    });
  }
  return totals.map((total, index) => {
    const length = Math.max(1, ranges[index].end - ranges[index].start);
    const focus = Math.min(1, total.focus / length);
    return { focus, drift: Math.min(1 - focus, total.drift / length) };
  });
}

/** Today's focus and drift by the hour, or null before anything was recorded. */
export function buildCompanionDayArt(
  segments: readonly ActivitySegment[],
  now: number,
  classificationOptions?: ClassificationOptions,
): CompanionMomentArt | null {
  const starts = segments
    .filter((segment) => segment.durationSeconds > 0 && !isFailedForegroundCaptureSegment(segment))
    .map((segment) => Date.parse(segment.startedAt))
    .filter(Number.isFinite);
  if (starts.length === 0) return null;
  const firstStart = Math.min(...starts);
  // The columns open at 8 so a usual day keeps the same shape; an earlier
  // start or a late evening moves or adds columns.
  const opening = new Date(firstStart);
  opening.setMinutes(0, 0, 0);
  if (opening.getHours() > DEFAULT_START_HOUR) opening.setHours(DEFAULT_START_HOUR);
  let start = opening.getTime();
  const hoursSoFar = Math.max(1, Math.ceil((now - start) / HOUR));
  const count = Math.min(MAX_HOUR_COLUMNS, Math.max(MIN_HOUR_COLUMNS, hoursSoFar));
  if (hoursSoFar > MAX_HOUR_COLUMNS) start += (hoursSoFar - MAX_HOUR_COLUMNS) * HOUR;
  const slices = sliceCompanionActivity(
    segments,
    Array.from({ length: count }, (_unused, index) => ({ start: start + index * HOUR, end: start + (index + 1) * HOUR })),
    classificationOptions,
  );
  if (!slices.some((slice) => slice.focus > 0 || slice.drift > 0)) return null;
  return { kind: "hours", startHour: new Date(start).getHours(), slices };
}

/** The parts a session without rounds is drawn in: about ten minutes each. */
export function splitCompanionSession(start: number, end: number): CompanionMomentRange[] {
  const count = Math.min(12, Math.max(3, Math.round((end - start) / (10 * 60 * 1000))));
  const length = (end - start) / count;
  return Array.from({ length: count }, (_unused, index) => ({ start: start + index * length, end: start + (index + 1) * length }));
}
