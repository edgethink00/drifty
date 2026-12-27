import {
  categorizeActivity,
  isFailedForegroundCaptureSegment,
  logicalDayIsoDateForDate,
  shiftIsoDate,
  type ActivitySegment,
  type ClassificationOptions,
} from "@drifty/domain";
import { buildCompanionDayArt, type CompanionMomentArt } from "./companionMomentArt";

/** Today beside the seven days before it, for a daily focus card's line and chart. */
export type CompanionDayHistory = {
  /** When today's first focus began. */
  readonly focusStartedAt: number | null;
  /** Null when nothing was recorded yesterday. */
  readonly yesterdayFocusSeconds: number | null;
  /** Mean over the recorded days of the last seven; null with fewer than three. */
  readonly averageFocusSeconds: number | null;
  readonly art: CompanionMomentArt | null;
};

export const COMPANION_DAY_HISTORY_DAYS = 7;
const MIN_AVERAGE_DAYS = 3;

export function buildCompanionDayHistory({ segments, day, startOfDayMinutes, now, classificationOptions }: {
  readonly segments: readonly ActivitySegment[];
  readonly day: string;
  readonly startOfDayMinutes: number;
  readonly now: number;
  readonly classificationOptions?: ClassificationOptions;
}): CompanionDayHistory {
  const options: ClassificationOptions = { ...classificationOptions, fallbackCandidates: [...segments] };
  const focusByDay = new Map<string, number>();
  const today: ActivitySegment[] = [];
  let focusStartedAt: number | null = null;
  for (const segment of segments) {
    const startedAt = new Date(segment.startedAt);
    if (segment.durationSeconds <= 0 || isFailedForegroundCaptureSegment(segment) || !Number.isFinite(startedAt.getTime())) continue;
    const segmentDay = logicalDayIsoDateForDate(startedAt, startOfDayMinutes);
    const isFocus = categorizeActivity(segment, options) === "focus";
    if (segmentDay === day) {
      today.push(segment);
      if (isFocus) focusStartedAt = Math.min(focusStartedAt ?? Number.POSITIVE_INFINITY, startedAt.getTime());
    }
    focusByDay.set(segmentDay, (focusByDay.get(segmentDay) ?? 0) + (isFocus ? segment.durationSeconds : 0));
  }
  const earlier = Array.from({ length: COMPANION_DAY_HISTORY_DAYS }, (_unused, index) => focusByDay.get(shiftIsoDate(day, -(index + 1))))
    .filter((seconds): seconds is number => seconds !== undefined);
  return {
    focusStartedAt,
    yesterdayFocusSeconds: focusByDay.get(shiftIsoDate(day, -1)) ?? null,
    averageFocusSeconds: earlier.length >= MIN_AVERAGE_DAYS
      ? earlier.reduce((sum, seconds) => sum + seconds, 0) / earlier.length
      : null,
    art: buildCompanionDayArt(today, now, options),
  };
}
