import type { AiClassificationSummary } from "../features/classification/aiClassificationService";
import type { ScheduledProjectPassOutcome } from "../features/classification/useProjectClassification";
import type { DashboardPeriod } from "../features/dashboard/dashboardPeriods";
import type { DashboardLayout } from "../features/dashboard/dashboardLayout";
import {
  capturePostHogDailyEvent,
  toAnalyticsErrorKind,
  toCountBucket,
  toDailyDedupKey,
  type PostHogEventPropertiesByName,
} from "../lib/analytics/posthogClient";
import { toAiRoute } from "../lib/analytics/eventHelpers";
import type { TabId } from "./navigation";

type AppSurfaceAnalyticsValue = PostHogEventPropertiesByName["app_surface_opened"]["surface"];
type DashboardPeriodAnalyticsValue = NonNullable<PostHogEventPropertiesByName["app_surface_opened"]["dashboard_period"]>;
type DashboardLayoutAnalyticsValue = NonNullable<PostHogEventPropertiesByName["app_surface_opened"]["dashboard_layout"]>;
type TrackerModeAnalyticsValue = NonNullable<PostHogEventPropertiesByName["tracker_action"]["tracker_mode"]>;
type AiProviderAnalyticsValue = PostHogEventPropertiesByName["ai_classification_run"]["provider_kind"];
/** provider_kind, plus the exact connection when a non-Cloud provider ran. */
export type AiProviderAnalytics = Pick<PostHogEventPropertiesByName["ai_classification_run"], "provider_kind" | "ai_route">;
type AiClassificationResultAnalyticsValue = PostHogEventPropertiesByName["ai_classification_run"]["result"];
type AiClassificationRangeAnalyticsValue = NonNullable<PostHogEventPropertiesByName["ai_classification_run"]["range"]>;
type AiClassificationTriggerAnalyticsValue = PostHogEventPropertiesByName["ai_classification_run"]["trigger"];

export function toDashboardPeriodAnalytics(period: DashboardPeriod): DashboardPeriodAnalyticsValue {
  switch (period) {
    case "Today":
      return "day";
    case "Week":
      return "week";
    case "Month":
      return "month";
    default:
      return assertNever(period);
  }
}

export function toDashboardLayoutAnalytics(layout: DashboardLayout): DashboardLayoutAnalyticsValue {
  switch (layout) {
    case "hoursDown":
      return "hours_down";
    case "previous":
      return "previous";
    default:
      return assertNever(layout);
  }
}

export function toAppSurfaceAnalytics(tabId: TabId): AppSurfaceAnalyticsValue {
  switch (tabId) {
    case "dashboard":
    case "agents":
    case "classification":
    case "projects":
    case "history":
    case "trends":
    case "leaderboard":
    case "profile":
    case "friends":
    case "team":
    case "settings":
      return tabId;
    default:
      return assertNever(tabId);
  }
}

export function toTrackerModeAnalytics(trackerMode: string | null | undefined): TrackerModeAnalyticsValue {
  switch (trackerMode) {
    case "tracking":
    case "idle":
    case "degraded":
    case "unavailable":
    case "preview":
    case "demo":
      return trackerMode;
    default:
      return "unknown";
  }
}

export function toAiProviderAnalytics(
  localProvider: string | null | undefined,
  canUseCloudProvider: boolean,
): AiProviderAnalytics {
  if (localProvider) {
    const providerKind: AiProviderAnalyticsValue = localProvider === "codex_cli" || localProvider === "claude_cli" ? localProvider : "local";
    const aiRoute = toAiRoute(localProvider);
    return aiRoute ? { provider_kind: providerKind, ai_route: aiRoute } : { provider_kind: providerKind };
  }
  if (canUseCloudProvider) return { provider_kind: "cloud" };
  return { provider_kind: "none" };
}

function toAiClassificationResultAnalytics(summary: AiClassificationSummary): AiClassificationResultAnalyticsValue {
  switch (summary.status) {
    case "saved":
      return "success";
    case "empty":
    case "idle":
    case "running":
      return "skipped";
    case "disabled":
      return "disabled";
    case "error":
      return "error";
    default:
      return assertNever(summary.status);
  }
}

export function captureAiClassificationRun(
  trigger: AiClassificationTriggerAnalyticsValue,
  provider: AiProviderAnalytics,
  range: AiClassificationRangeAnalyticsValue,
  summary: AiClassificationSummary,
) {
  const properties: PostHogEventPropertiesByName["ai_classification_run"] = {
    trigger,
    ...provider,
    result: toAiClassificationResultAnalytics(summary),
    selected_count_bucket: toCountBucket(summary.selectedSegments),
    saved_count_bucket: toCountBucket(summary.savedRecords),
    range,
    ...(summary.status === "error" ? { error_kind: toAnalyticsErrorKind(summary.message) } : {}),
    ...(summary.failureKind ? { failure_kind: summary.failureKind } : {}),
    ...(summary.issueKind ? { ai_issue_kind: summary.issueKind } : {}),
  };
  captureAiClassificationRunOncePerDay(properties);
}

/**
 * The single entry point for `ai_classification_run`.
 *
 * The live drift-alarm path classifies one segment at a time and used to send an
 * event per segment, which made this the one classification trigger whose volume
 * tracked how much the person drifted rather than whether the feature worked.
 */
export function captureAiClassificationRunOncePerDay(
  properties: PostHogEventPropertiesByName["ai_classification_run"],
): void {
  capturePostHogDailyEvent("ai_classification_run", toDailyDedupKey(properties), properties);
}

/**
 * A skipped pass is the hourly tick reporting that it had nothing to do. That is
 * the scheduler's own heartbeat, not a measurement of the feature, so it is not
 * sent at all. Real outcomes collapse to one event per distinct result per day.
 */
export function captureScheduledProjectPass(
  trigger: PostHogEventPropertiesByName["project_classification_run"]["trigger"],
  outcome: ScheduledProjectPassOutcome,
  provider: AiProviderAnalytics,
): void {
  if (outcome.status === "skipped") return;
  const properties = { ...toScheduledProjectPassAnalytics(trigger, outcome), ...provider };
  capturePostHogDailyEvent(
    "project_classification_run",
    toDailyDedupKey(properties),
    properties,
  );
}

export function toScheduledProjectPassAnalytics(
  trigger: PostHogEventPropertiesByName["project_classification_run"]["trigger"],
  outcome: ScheduledProjectPassOutcome,
): PostHogEventPropertiesByName["project_classification_run"] {
  switch (outcome.status) {
    case "completed":
      return {
        trigger,
        result: "success",
        assignment_count_bucket: toCountBucket(outcome.summary.assignments),
        correction_count_bucket: toCountBucket(outcome.summary.corrections),
      };
    case "skipped":
      return {
        trigger,
        result: "skipped",
        skip_reason: outcome.reason,
        assignment_count_bucket: "none",
        correction_count_bucket: "none",
      };
    case "failed":
      return {
        trigger,
        result: "error",
        assignment_count_bucket: "none",
        correction_count_bucket: "none",
        error_kind: outcome.category,
        ...(outcome.failureKind ? { failure_kind: outcome.failureKind } : {}),
      };
    default:
      return assertNever(outcome);
  }
}

function assertNever(value: never): never {
  throw new Error(`Unhandled analytics value: ${String(value)}`);
}
