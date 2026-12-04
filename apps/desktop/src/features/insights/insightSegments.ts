import { aggregateDeviceElapsedTime, clipDeviceElapsedTimeSegment, isFailedForegroundCaptureSegment, type ActivitySegment } from "@drifty/domain";
import { mergeActivitySegments } from "../../lib/activitySegments";
import { filterSegmentsForRange } from "../../lib/formatting";

type InsightSegmentRange = {
  readonly start: string;
  readonly end: string;
};

type InsightSegmentSelectionInput = {
  readonly historySegments: ActivitySegment[];
  readonly supplementalSegments?: ActivitySegment[];
  readonly selectedDaySegments: ActivitySegment[];
  readonly range: InsightSegmentRange;
  // Query ranges end at HH:mm:59; display intervals include that final second.
  readonly endExclusiveMs?: number;
};

export function selectInsightSegments(input: InsightSegmentSelectionInput): ActivitySegment[] {
  const clipWindow = { start: Date.parse(input.range.start), end: input.endExclusiveMs ?? Date.parse(input.range.end) };
  const historySegments = filterHistoryForWindow(input.historySegments, input.range, clipWindow);
  // A wider history load can also satisfy the recent-week cache lookup.
  const supplementalSegments = input.supplementalSegments === input.historySegments
    ? historySegments
    : filterHistoryForWindow(input.supplementalSegments ?? [], input.range, clipWindow);
  const selectedDaySegments = filterSegmentsForRange(input.selectedDaySegments, input.range.start, input.range.end, clipWindow);
  // Trends reads history directly, outside the dashboard's filtered arrays, so
  // failed Windows foreground captures have to be dropped here as well.
  return aggregateDeviceElapsedTime(mergeActivitySegments(mergeActivitySegments(historySegments, supplementalSegments), selectedDaySegments)
    .filter((segment) => !isFailedForegroundCaptureSegment(segment)))
    .map(segment => clipDeviceElapsedTimeSegment(segment, clipWindow));
}

// A live record or a reclassified day rebuilds the selection while the loaded
// history stays the same array. Filtering it parses every timestamp again, so
// the result is kept for that array and window.
const filteredHistory = new WeakMap<readonly ActivitySegment[], { readonly key: string; readonly segments: ActivitySegment[] }>();

function filterHistoryForWindow(
  segments: ActivitySegment[], range: InsightSegmentRange, clipWindow: { readonly start: number; readonly end: number },
): ActivitySegment[] {
  if (segments.length === 0) return [];
  const key = `${range.start}|${range.end}|${clipWindow.start}|${clipWindow.end}`;
  const cached = filteredHistory.get(segments);
  if (cached?.key === key) return cached.segments;
  const filtered = filterSegmentsForRange(segments, range.start, range.end, clipWindow);
  filteredHistory.set(segments, { key, segments: filtered });
  return filtered;
}
