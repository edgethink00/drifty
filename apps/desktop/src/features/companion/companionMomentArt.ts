import {
  categorizeActivity,
  isFailedForegroundCaptureSegment,
  type ActivitySegment,
  type ClassificationOptions,
} from "@drifty/domain";

/**
 * The picture on a Companion card, as plain data so it survives the trip to
 * the Companion window. Each is one object that says what the card says, not a
 * chart (owner review 2026-12-28).
 */
export type CompanionMomentArt =
  /** A pomodoro starting: one match per round, the first one lit. */
  | { readonly kind: "match"; readonly rounds: number }
  /** A finished session: one burning match per round, its flame as big as the round's share of focus, 0 to 1. */
  | { readonly kind: "session"; readonly rounds: readonly number[] }
  /** 3, 5 or 8 hours of focus: a sun that grows and reddens. */
  | { readonly kind: "sun"; readonly hours: 3 | 5 | 8 }
  /** A new longest run: a shooting star whose tail outruns the previous best's. Seconds. */
  | { readonly kind: "record"; readonly previousBest: number; readonly current: number }
  /** The top 10%: the tallest of ten peaks. */
  | { readonly kind: "standing" }
  /** A weekly first place. */
  | { readonly kind: "first" };

export type CompanionMomentRange = { readonly start: number; readonly end: number };

/** The share of each range that was focus, 0 to 1. */
export function companionFocusShares(
  segments: readonly ActivitySegment[],
  ranges: readonly CompanionMomentRange[],
  classificationOptions?: ClassificationOptions,
): number[] {
  const focus = ranges.map(() => 0);
  for (const segment of segments) {
    if (segment.durationSeconds <= 0 || isFailedForegroundCaptureSegment(segment)) continue;
    const start = Date.parse(segment.startedAt);
    const end = Date.parse(segment.endedAt);
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    let isFocus: boolean | null = null;
    ranges.forEach((range, index) => {
      const overlap = Math.min(end, range.end) - Math.max(start, range.start);
      if (overlap <= 0) return;
      isFocus ??= categorizeActivity(segment, classificationOptions) === "focus";
      if (isFocus) focus[index] += overlap;
    });
  }
  return focus.map((total, index) => Math.min(1, total / Math.max(1, ranges[index].end - ranges[index].start)));
}
