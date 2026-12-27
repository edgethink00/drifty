import type { CompanionPillMilestoneEvent } from "./CompanionPillMoment";
import type { ExtremeNudgeToastEvent } from "./extremeNudgeData";
import { buildBreakReturnAlarmEvent, buildDriftAlarmEvent, type DriftAlarmEvent } from "./driftAlarmEvent";
import { buildEndOfDayReviewSummary, type EndOfDayReviewEvent } from "./endOfDayReviewModel";
import { buildMockEndOfDayReviewSegments } from "./endOfDayReviewData";
import { formatLocalizedCompactDurationFromSeconds, localeForDisplayLanguage, logicalTodayIsoDate } from "../../lib/formatting";
import type { DriftAlarmCopySettingsValue } from "./driftAlarmCopy";
import { buildExtremeNudgeToastCopy } from "./driftAlarmCopy";
import type { DisplayLanguage } from "../localization/languagePreference";
import { translateFor, type Translate } from "../localization/translate";

/** Previews render the user's own wording and language so what they review is what ships. */
export type CompanionPreviewCopyOptions = {
  readonly copySettings?: DriftAlarmCopySettingsValue;
  readonly language?: DisplayLanguage;
};

export const COMPANION_MILESTONE_PREVIEW_OPTIONS = [
  { id: "focus-3h", label: "3h focus" },
  { id: "focus-8h", label: "8h focus" },
  { id: "daily-top-10", label: "Top 10%" },
  { id: "record-30d", label: "30-day record" },
  { id: "weekly-final-rank-3", label: "Weekly final #3" },
  { id: "weekly-final-rank-2", label: "Weekly final #2" },
  { id: "weekly-final-rank-1", label: "Weekly final #1" },
] as const;

export type CompanionMilestonePreviewId =
  (typeof COMPANION_MILESTONE_PREVIEW_OPTIONS)[number]["id"];

/* Decision cards need to be reviewable without waiting for real drift. These
   previews fire the same events the tracker does. */
export const COMPANION_MOMENT_PREVIEW_OPTIONS = [
  { id: "drift-alarm", label: "Drift alert" },
  { id: "break-return", label: "Break over" },
  { id: "extreme-nudge", label: "Automatic close" },
] as const;

export type CompanionMomentPreviewId =
  (typeof COMPANION_MOMENT_PREVIEW_OPTIONS)[number]["id"];

const previewHours = (hours: readonly (readonly [number, number])[]) => hours.map(([focus, drift]) => ({ focus, drift }));
/** 3h 12m of focus by one in the afternoon, and 8h 4m by six. */
const PREVIEW_DAY = previewHours([[0, 0], [.55, .1], [.9, 0], [.75, .15], [.2, .1], [.8, .05], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0]]);
const PREVIEW_LONG_DAY = previewHours([[.5, 0], [.95, 0], [.9, .05], [1, 0], [.25, .2], [.75, .1], [.95, 0], [.9, 0], [.85, .1], [.7, .1], [.32, .2], [0, 0]]);
const PREVIEW_LONGEST_RUNS = [28, 34, 0, 22, 41, 38, 30, 26, 0, 0, 44, 36, 31, 52, 29, 0, 24, 40, 47, 33, 58, 27, 0, 35, 42, 38, 30, 49, 36];

const PREVIEW_FOCUS_TARGETS = [
  {
    targetId: "com.microsoft.VSCode",
    label: "VS Code",
    detail: "Back to where you were",
    appName: "VS Code",
    bundleId: "com.microsoft.VSCode",
    siteDomain: null,
    siteTitle: null,
    iconSrc: null,
  },
];

export function buildCompanionDriftAlarmPreview(
  previewId: Extract<CompanionMomentPreviewId, "drift-alarm" | "break-return">,
  now = Date.now(),
  petIntercepted = false,
  copy: CompanionPreviewCopyOptions = {},
): DriftAlarmEvent {
  const shared = {
    id: `companion-preview-${previewId}-${now}`,
    contextLabel: "YouTube",
    driftDurationSeconds: 8 * 60,
    preservedFocusStrikeSeconds: 42 * 60,
    generatedAt: new Date(now).toISOString(),
    focusTargets: PREVIEW_FOCUS_TARGETS,
    sourceSiteDomain: "youtube.com",
    sourceAppName: "Safari",
    copySettings: copy.copySettings,
    language: copy.language,
  };

  if (previewId === "break-return") {
    return buildBreakReturnAlarmEvent({
      ...shared,
      breakDurationMinutes: 5,
      pausedFromLabel: "YouTube",
      nextFocusLabel: "VS Code",
    });
  }
  return buildDriftAlarmEvent({ ...shared, petIntercepted });
}

export function buildCompanionExtremeNudgePreview(
  now = Date.now(),
  copy: CompanionPreviewCopyOptions = {},
): ExtremeNudgeToastEvent {
  return {
    kind: "extremeNudgeToast",
    placement: "top-right",
    id: `companion-preview-extreme-nudge-${now}`,
    generatedAt: new Date(now).toISOString(),
    title: copy.copySettings
      ? buildExtremeNudgeToastCopy(copy.copySettings, { closedLabel: "YouTube" }).title
      : "Closed YouTube for you.",
    closedLabel: "YouTube",
    focusLabel: "VS Code",
    breakOptions: [5, 15, 30, 60],
    breakLabel: copy.copySettings?.takeBreakLabel,
    correctionLabel: copy.copySettings?.manualCorrectionLabel,
  };
}

/* The day review is the one moment whose headline had to be re-read against
   real thin days, so it gets the same on-demand treatment as the decision
   cards: the same mock segments the Dev settings preview uses, laid out the
   way the pill renders the automatic evening slot. */
export function buildCompanionDayReviewPreview(now = Date.now()): EndOfDayReviewEvent {
  const day = logicalTodayIsoDate();
  return {
    ...buildEndOfDayReviewSummary({
      day,
      generatedAt: new Date(now).toISOString(),
      segments: buildMockEndOfDayReviewSegments(day),
      isMock: true,
    }),
    layout: "minimal",
  };
}

export function buildCompanionMilestonePreview(
  previewId: CompanionMilestonePreviewId,
  now = Date.now(),
  language: DisplayLanguage = "en",
  translate: Translate = translateFor(language),
): CompanionPillMilestoneEvent {
  const duration = (minutes: number) => formatLocalizedCompactDurationFromSeconds(minutes * 60, language);
  const base = { kind: "milestone" as const, id: `companion-preview-${previewId}-${now}` };

  switch (previewId) {
    case "focus-3h":
    case "focus-8h": {
      const eight = previewId === "focus-8h";
      const total = duration(eight ? 484 : 192);
      return {
        ...base,
        milestoneKind: "total",
        tier: eight ? 2 : 1,
        title: translate(eight ? "companion.milestone.day8hTitle" : "companion.milestone.day3hTitle"),
        subtitle: eight
          ? translate("companion.milestone.dayTimesAverage", { total, times: new Intl.NumberFormat(localeForDisplayLanguage(language)).format(1.6) })
          : translate("companion.milestone.dayMoreThanYesterday", { total, more: duration(62) }),
        destination: "dashboard",
        frame: "card",
        art: { kind: "hours", startHour: 8, slices: eight ? PREVIEW_LONG_DAY : PREVIEW_DAY },
        /* A preview states the figure it was drawn against, so the headline and
           the number never contradict each other the way live demo data would. */
        statSeconds: eight ? 484 * 60 : 192 * 60,
      };
    }
    case "daily-top-10":
      return {
        ...base,
        milestoneKind: "rank",
        tier: 2,
        title: translate("companion.milestone.communityTitle", { percent: 10 }),
        subtitle: translate("companion.milestone.communitySubtitle", { sampleSize: 318 }),
        destination: "dashboard",
        frame: "card",
        art: { kind: "standing", topPercent: 9 },
        statSeconds: 6 * 3600,
      };
    case "record-30d":
      return {
        ...base,
        milestoneKind: "record",
        tier: 3,
        title: translate("companion.milestone.recordTitle", { days: 30 }),
        subtitle: translate("companion.milestone.recordSubtitle", { run: duration(81), previousBest: duration(58) }),
        destination: "insights",
        frame: "card",
        art: { kind: "record", days: PREVIEW_LONGEST_RUNS.map((minutes) => minutes * 60), previousBest: 58 * 60, current: 81 * 60 },
        statSeconds: 81 * 60,
      };
    case "weekly-final-rank-1":
    case "weekly-final-rank-2":
    case "weekly-final-rank-3": {
      const rank = Number(previewId.slice(-1));
      return {
        ...base,
        milestoneKind: "rank",
        tier: 3,
        title: translate("companion.milestone.leaderboardTitle", { rank }),
        subtitle: translate("companion.milestone.leaderboardSubtitle", { participants: 14 }),
        destination: "leaderboard",
        statSeconds: (16 - rank) * 3600 + 12 * 60,
        statLabel: translate("companion.milestone.statLastWeek"),
        ...(rank === 1 ? {
          subtitle: translate("companion.milestone.firstPlaceSubtitle", { total: duration(15 * 60 + 12), participants: 14 }),
          frame: "card" as const,
          art: { kind: "first" as const },
          choices: [{ id: "shareWeeklyResult" as const, label: translate("leaderboard.share") }],
        } : {}),
      };
    }
  }
}
