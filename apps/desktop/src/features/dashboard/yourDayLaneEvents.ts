import type { ActivitySegment, ClassificationOptions } from "@drifty/domain";
import type { ActivityLabelsController } from "../activity-labels/useActivityBlockLabels";
import { arrangeWeekCardBlocks, LONE_BLOCK_SHARE, type WeekCardBlockName } from "./weekCardBlocks";
import type { WeekCalendarEvent } from "./weekCalendar";
import { buildWeekDashboardDayModel } from "./weekDashboardModel";

/**
 * The blocks Your Day's activity lane draws for one day: the Week model's blocks arranged by
 * timeline card (weekCardBlocks.ts), a short block that touches nothing kept from 40% of the short
 * bar. Shared by the lane and by the Breakdown's activity count so both count the same cards.
 */
export function buildYourDayLaneEvents({ day, segments, classificationOptions, startOfDayMinutes, activityLabels, revealSegmentId = null, computer = false }: {
  readonly day: string;
  readonly segments: readonly ActivitySegment[];
  readonly classificationOptions: ClassificationOptions;
  readonly startOfDayMinutes: number;
  readonly activityLabels: ActivityLabelsController | null;
  readonly revealSegmentId?: string | null;
  /** The segments are one computer's, for a column of its own. */
  readonly computer?: boolean;
}): { readonly events: readonly WeekCalendarEvent[]; readonly names: ReadonlyMap<string, WeekCardBlockName> | null } {
  const own = computer ? activityLabels?.forComputer?.(day, segments) : undefined;
  const events = (own ? own.events : computer ? undefined : activityLabels?.weekCalendarEvents)?.get(day)
    ?? buildWeekDashboardDayModel({ day, segments: [...segments], classificationOptions, startOfDayMinutes }).calendarEvents;
  if (!activityLabels) return { events, names: null };
  const arranged = arrangeWeekCardBlocks(
    new Map([[day, events]]),
    own?.index ?? activityLabels.index,
    { startOfDayMinutes, keepSegmentId: revealSegmentId, loneBlockShare: LONE_BLOCK_SHARE, mergedTitles: computer ? undefined : activityLabels.mergedTitles },
  );
  return { events: arranged.eventsByDay.get(day) ?? [], names: arranged.names };
}

