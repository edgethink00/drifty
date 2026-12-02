import { useEffect, useMemo, useState } from "react";
import { logicalDayEndExclusiveMs, logicalDayStartMs, shiftIsoDate, type ActivitySegment, type ClassificationOptions } from "@drifty/domain";
import { getLogicalDayRange, logicalTodayIsoDate } from "../../lib/formatting";
import { mergeActivitySegments } from "../../lib/activitySegments";
import type { CompactHistoryLoad, CompactHistoryRange } from "../dashboard/compactHistoryCache";
import { BASELINE_WEEKS, buildHomeModel, type HomeModel } from "./homeModel";

export type HomeModelInputs = {
  readonly loadHistory: (range: CompactHistoryRange) => Promise<CompactHistoryLoad>;
  readonly recentSegments: readonly ActivitySegment[];
  readonly classificationOptions: ClassificationOptions;
  readonly startOfDayMinutes: number;
  readonly goalHours: number | null;
  /** HH:MM to pin the clock in previews; null for now. */
  readonly clock: string | null;
};

function asOfFor(clock: string | null, today: string, startOfDayMinutes: number, nowMs: number): number {
  if (!clock) return nowMs;
  const [hours, minutes] = clock.split(":").map(Number);
  const [year, month, date] = today.split("-").map(Number);
  let at = new Date(year, month - 1, date, hours, minutes, 0, 0).getTime();
  if (at < logicalDayStartMs(today, startOfDayMinutes)) at += 24 * 60 * 60 * 1000;
  return at;
}

/** Today's records against the usual same weekdays, refreshed every minute. Null while loading; "failed" if the load failed. */
export function useHomeModel({ loadHistory, recentSegments, classificationOptions, startOfDayMinutes, goalHours, clock }: HomeModelInputs): HomeModel | null | "failed" {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const today = logicalTodayIsoDate(startOfDayMinutes);
  const range = useMemo(() => getLogicalDayRange(shiftIsoDate(today, -7 * BASELINE_WEEKS - 1), today, startOfDayMinutes), [today, startOfDayMinutes]);
  const key = range.start + ":" + range.end;
  const [history, setHistory] = useState<{ readonly key: string; readonly segments: readonly ActivitySegment[] } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    void loadHistory(range)
      .then((load) => { if (!cancelled) setHistory({ key, segments: load.materialized.segments }); })
      .catch(() => { if (!cancelled) setFailed(key); });
    return () => { cancelled = true; };
  }, [key, range, loadHistory]);
  const asOfMs = Math.min(asOfFor(clock, today, startOfDayMinutes, nowMs), logicalDayEndExclusiveMs(today, startOfDayMinutes) - 1);
  const model = useMemo(() => {
    if (!history || history.key !== key) return null;
    const segments = mergeActivitySegments(history.segments, recentSegments);
    return buildHomeModel({ segments, today, asOfMs, startOfDayMinutes, classificationOptions: { ...classificationOptions, fallbackCandidates: segments }, goalHours });
  }, [history, key, recentSegments, today, asOfMs, startOfDayMinutes, classificationOptions, goalHours]);
  if (model) return model;
  return failed === key ? "failed" : null;
}
