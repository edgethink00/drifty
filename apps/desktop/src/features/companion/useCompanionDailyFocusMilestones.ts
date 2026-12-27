import { useEffect, useRef } from "react";
import { shiftIsoDate, type ClassificationOptions } from "@drifty/domain";
import { trackerClient } from "../../lib/api/trackerClient";
import { getLogicalDayRange } from "../../lib/formatting";
import { COMPANION_DAY_HISTORY_DAYS, buildCompanionDayHistory } from "./companionDayHistory";
import {
  describeCompanionDailyFocusEvent,
  evaluateCompanionDailyFocusMilestones,
  initializeCompanionDailyFocusMilestones,
  persistCompanionDailyFocusMilestones,
  type CompanionDailyFocusMilestoneProgress,
} from "./companionDailyFocusMilestones";
import { isTauriRuntime, showNativeCompanionMilestone } from "./watcherBridge";
import type { DisplayLanguage } from "../localization/languagePreference";
import type { Translate } from "../localization/translate";

export function useCompanionDailyFocusMilestones({
  ready,
  day,
  focusSecondsToday,
  startOfDayMinutes,
  classificationOptions,
  announcementsEnabled,
  language = "en",
  translate,
}: {
  readonly ready: boolean;
  readonly day: string;
  readonly focusSecondsToday: number;
  readonly startOfDayMinutes: number;
  readonly classificationOptions?: ClassificationOptions;
  readonly announcementsEnabled: boolean;
  readonly language?: DisplayLanguage;
  readonly translate?: Translate;
}) {
  const progressRef = useRef<CompanionDailyFocusMilestoneProgress | null>(null);
  const contextRef = useRef({ startOfDayMinutes, classificationOptions, language, translate });
  contextRef.current = { startOfDayMinutes, classificationOptions, language, translate };

  useEffect(() => {
    /* Losing readiness means the caller can no longer vouch for the figure (the
       loaded day drifted away from the evaluated day, or tracker access closed).
       Dropping the baseline forces the next ready render to re-establish it from
       whatever is true then, so the gap is absorbed instead of being replayed as
       a fresh crossing the moment the numbers come back. */
    if (!ready) {
      progressRef.current = null;
      return;
    }

    if (progressRef.current === null) {
      const initial = initializeCompanionDailyFocusMilestones(day, focusSecondsToday);
      progressRef.current = initial;
      persistCompanionDailyFocusMilestones(initial);
      return;
    }

    const result = evaluateCompanionDailyFocusMilestones({
      progress: progressRef.current,
      day,
      focusSecondsToday,
      announce: announcementsEnabled && isTauriRuntime(),
      language: contextRef.current.language,
      translate: contextRef.current.translate,
    });
    progressRef.current = result.progress;
    persistCompanionDailyFocusMilestones(result.progress);

    if (result.events.length === 0) return;
    const context = contextRef.current;
    /* The chart and the comparison come from the stored record. A failed read
       costs the picture, never the card. */
    const history = trackerClient
      .getTimeline(getLogicalDayRange(shiftIsoDate(day, -COMPANION_DAY_HISTORY_DAYS), day, context.startOfDayMinutes))
      .then((segments) => buildCompanionDayHistory({ segments, day, now: Date.now(), ...context }))
      .catch((error: unknown) => {
        console.warn("Failed to read the day behind a Companion focus milestone", error);
        return null;
      });
    for (const event of result.events) {
      void history.then((record) => showNativeCompanionMilestone(record
        ? describeCompanionDailyFocusEvent(event, record, context.language, context.translate)
        : event)).catch((error: unknown) => {
        console.warn("Failed to show a Companion focus milestone", error);
      });
    }
  }, [announcementsEnabled, day, focusSecondsToday, ready]);
}
