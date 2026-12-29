import { useEffect, useRef } from "react";
import { fetchOwnLeaderboardCheckpoint } from "../leaderboard/leaderboardService";
import type { StartOfWeek } from "../settings/settingsStorage";
import {
  evaluateCompanionWeeklyLeaderboardMilestone,
  getCompanionWeeklyResultWindowEndDay,
  initializeCompanionLeaderboardMilestones,
  persistCompanionLeaderboardMilestones,
  WEEKLY_LEADERBOARD_RESULT_MINUTE,
  type CompanionLeaderboardMilestoneProgress,
  type LeaderboardCelebration,
} from "./companionLeaderboardMilestones";
import { isTauriRuntime, showNativeCompanionMilestone } from "./watcherBridge";
import type { DisplayLanguage } from "../localization/languagePreference";
import type { Translate } from "../localization/translate";

const COMPANION_WEEKLY_RESULT_REFRESH_COOLDOWN_MS = 5 * 60 * 1000;

export function useCompanionLeaderboardMilestones({
  ready,
  recoveryPending = false,
  userScopeKey,
  calendarDay,
  startOfDayMinutes,
  startOfWeek,
  announcementsEnabled,
  publishCheckpoint,
  onAnnounce,
  language,
  translate,
}: {
  readonly ready: boolean;
  readonly recoveryPending?: boolean;
  readonly userScopeKey: string | null;
  readonly calendarDay: string;
  readonly startOfDayMinutes: number;
  readonly startOfWeek: StartOfWeek;
  readonly announcementsEnabled: boolean;
  readonly publishCheckpoint: (period: "weekly", windowEndDay: string) => Promise<boolean>;
  /** Called with the result a card is about to announce. */
  readonly onAnnounce?: (result: LeaderboardCelebration) => void;
  readonly language?: DisplayLanguage;
  readonly translate?: Translate;
}) {
  const progressRef = useRef<CompanionLeaderboardMilestoneProgress | null>(null);
  const lastRefreshAtRef = useRef(0);
  const suppressRecoveredResultRef = useRef(false);
  const deliveryRef = useRef<{ id: string; promise: Promise<boolean> } | null>(null);
  const announcementsEnabledRef = useRef(announcementsEnabled);
  announcementsEnabledRef.current = announcementsEnabled;
  const onAnnounceRef = useRef(onAnnounce);
  onAnnounceRef.current = onAnnounce;
  const copyRef = useRef({ language, translate });
  copyRef.current = { language, translate };

  useEffect(() => {
    if (recoveryPending) suppressRecoveredResultRef.current = true;
  }, [recoveryPending]);

  useEffect(() => {
    if (!ready || !userScopeKey) {
      progressRef.current = null;
      return undefined;
    }

    let cancelled = false;
    let inFlight = false;
    let nextMorningTimer = 0;
    let deliveryRetryTimer = 0;
    progressRef.current = initializeCompanionLeaderboardMilestones(userScopeKey);

    const refresh = async (respectCooldown = false) => {
      if (cancelled || inFlight || !progressRef.current) return;
      if (
        respectCooldown
        && Date.now() - lastRefreshAtRef.current < COMPANION_WEEKLY_RESULT_REFRESH_COOLDOWN_MS
      ) return;

      const now = new Date();
      const currentMinuteOfDay = now.getHours() * 60 + now.getMinutes();
      const windowEndDay = getCompanionWeeklyResultWindowEndDay(
        calendarDay,
        currentMinuteOfDay,
        startOfWeek,
        startOfDayMinutes,
      );
      // Before the weekly result minute there is no finalized window yet.
      // Keep a recovery suppression armed so that same recovered result is
      // stored, but not announced, when the morning timer reaches it.
      if (!windowEndDay) return;
      if (
        progressRef.current.lastWeeklyWindowEndDay
        && progressRef.current.lastWeeklyWindowEndDay >= windowEndDay
      ) {
        suppressRecoveredResultRef.current = false;
        return;
      }

      inFlight = true;
      try {
        const published = await publishCheckpoint("weekly", windowEndDay);
        if (cancelled || !published) return;
        const result = await fetchOwnLeaderboardCheckpoint("weekly", windowEndDay);
        if (cancelled || !progressRef.current || !result.success) return;
        const evaluation = evaluateCompanionWeeklyLeaderboardMilestone({
          progress: progressRef.current,
          windowEndDay,
          entry: result.data ?? null,
          announce: !suppressRecoveredResultRef.current
            && announcementsEnabledRef.current
            && isTauriRuntime(),
          ...copyRef.current,
        });
        if (evaluation.event) {
          const event = evaluation.event;
          if (evaluation.celebration) onAnnounceRef.current?.(evaluation.celebration);
          const deliveryId = `${userScopeKey}:${event.id}`;
          const delivery = deliveryRef.current?.id === deliveryId
            ? deliveryRef.current.promise
            : showNativeCompanionMilestone(event);
          deliveryRef.current = { id: deliveryId, promise: delivery };
          try {
            const delivered = await delivery;
            if (!delivered) throw new Error("Companion surface is unavailable");
          } catch (error: unknown) {
            console.warn("Failed to show a finalized Companion weekly leaderboard result", error);
            if (!cancelled) {
              lastRefreshAtRef.current = Date.now();
              window.clearTimeout(deliveryRetryTimer);
              deliveryRetryTimer = window.setTimeout(() => void refresh(), COMPANION_WEEKLY_RESULT_REFRESH_COOLDOWN_MS);
            }
            return;
          } finally {
            if (deliveryRef.current?.promise === delivery) deliveryRef.current = null;
          }
        }
        if (cancelled || !progressRef.current) return;
        window.clearTimeout(deliveryRetryTimer);
        lastRefreshAtRef.current = Date.now();
        suppressRecoveredResultRef.current = false;
        progressRef.current = evaluation.progress;
        persistCompanionLeaderboardMilestones(evaluation.progress);
      } finally {
        inFlight = false;
      }
    };

    const scheduleNextMorning = () => {
      if (cancelled) return;
      const now = new Date();
      const next = new Date(now);
      const resultMinute = Math.max(WEEKLY_LEADERBOARD_RESULT_MINUTE, startOfDayMinutes);
      next.setHours(
        Math.floor(resultMinute / 60),
        resultMinute % 60,
        30,
        0,
      );
      if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 1);
      nextMorningTimer = window.setTimeout(() => {
        void refresh();
        scheduleNextMorning();
      }, next.getTime() - now.getTime());
    };
    const refreshAfterAttention = () => void refresh(true);
    const refreshAfterVisibility = () => {
      if (document.visibilityState === "visible") void refresh(true);
    };

    void refresh();
    scheduleNextMorning();
    window.addEventListener("focus", refreshAfterAttention);
    document.addEventListener("visibilitychange", refreshAfterVisibility);

    return () => {
      cancelled = true;
      window.clearTimeout(nextMorningTimer);
      window.clearTimeout(deliveryRetryTimer);
      window.removeEventListener("focus", refreshAfterAttention);
      document.removeEventListener("visibilitychange", refreshAfterVisibility);
    };
  }, [calendarDay, publishCheckpoint, ready, startOfDayMinutes, startOfWeek, userScopeKey]);
}
