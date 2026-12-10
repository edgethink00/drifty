import { useEffect, useRef } from "react";
import { shiftIsoDate, type ClassificationOptions } from "@drifty/domain";
import { trackerClient } from "../../lib/api/trackerClient";
import { getLogicalDayRange } from "../../lib/formatting";
import {
  buildCompanionFocusRunRecordBaseline,
  COMPANION_FOCUS_RECORDS,
  evaluateCompanionFocusRunRecords,
  initializeCompanionFocusRunRecords,
  type CompanionFocusRunRecordBaseline,
  type CompanionFocusRunRecordProgress,
} from "./companionFocusRunMilestones";
import { isTauriRuntime, showNativeCompanionMilestone } from "./watcherBridge";
import type { Translate } from "../localization/translate";

export function useCompanionFocusRunMilestones({
  ready,
  day,
  startOfDayMinutes,
  currentRunSeconds,
  classificationOptions,
  announcementsEnabled,
  translate,
  onRecordRun,
}: {
  readonly ready: boolean;
  readonly day: string;
  readonly startOfDayMinutes: number;
  readonly currentRunSeconds: number;
  readonly classificationOptions?: ClassificationOptions;
  readonly announcementsEnabled: boolean;
  readonly translate?: Translate;
  /** Called on each tick while the run in progress holds a record (Friends news). */
  readonly onRecordRun?: (run: { readonly day: string; readonly runSeconds: number; readonly recordDays: 7 | 14 | 30 }) => void;
}) {
  const progressRef = useRef<CompanionFocusRunRecordProgress | null>(null);
  const baselineRef = useRef<CompanionFocusRunRecordBaseline | null>(null);
  const currentRunRef = useRef(currentRunSeconds);
  currentRunRef.current = currentRunSeconds;
  const translateRef = useRef(translate);
  translateRef.current = translate;
  const onRecordRunRef = useRef(onRecordRun);
  onRecordRunRef.current = onRecordRun;

  useEffect(() => {
    if (!ready) {
      progressRef.current = null;
      baselineRef.current = null;
      return undefined;
    }

    let cancelled = false;
    progressRef.current = null;
    baselineRef.current = null;
    const range = getLogicalDayRange(shiftIsoDate(day, -29), day, startOfDayMinutes);
    void trackerClient.getTimeline(range).then((segments) => {
      if (cancelled) return;
      const baseline = buildCompanionFocusRunRecordBaseline({
        segments,
        day,
        startOfDayMinutes,
        classificationOptions,
      });
      baselineRef.current = baseline;
      progressRef.current = initializeCompanionFocusRunRecords(
        day,
        currentRunRef.current,
        baseline,
      );
    }).catch((error: unknown) => {
      console.warn("Failed to load Companion focus records", error);
    });

    return () => { cancelled = true; };
  }, [classificationOptions, day, ready, startOfDayMinutes]);

  useEffect(() => {
    const progress = progressRef.current;
    const baseline = baselineRef.current;
    if (!ready || !progress || !baseline) return;

    const result = evaluateCompanionFocusRunRecords({
      progress,
      day,
      currentRunSeconds,
      trackedDays: baseline.trackedDays,
      announce: announcementsEnabled && isTauriRuntime(),
      translate: translateRef.current,
    });
    progressRef.current = result.progress;
    const held = COMPANION_FOCUS_RECORDS.filter((record) => result.progress.announcedForRun.includes(record.id));
    const longest = held[held.length - 1];
    if (longest && currentRunSeconds > 0) {
      onRecordRunRef.current?.({ day, runSeconds: currentRunSeconds, recordDays: longest.days });
    }
    for (const event of result.events) {
      void showNativeCompanionMilestone(event).catch((error: unknown) => {
        console.warn("Failed to show a Companion focus record", error);
      });
    }
  }, [announcementsEnabled, currentRunSeconds, day, ready]);
}
