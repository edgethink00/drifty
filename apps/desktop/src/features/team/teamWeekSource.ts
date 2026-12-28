/**
 * Where a week being confirmed comes from: this computer's records and the
 * team's server, or the Dev preview's fixture. The page itself reads neither.
 */
import {
  isExcludedSegment,
  isFailedForegroundCaptureSegment,
  isPassiveSupportedSegment,
  isRemoteDeviceSegment,
  logicalDayIsoDateForDate,
  type ActivitySegment,
} from "@drifty/domain";

import { trackerClient } from "../../lib/api/trackerClient";
import { getLogicalDayRange, logicalTodayIsoDate } from "../../lib/formatting";
import { notifyTeamTimeShared } from "../../lib/teamProjectMirrorEvents";
import { readTeamExcludedRanges, subtractTeamExcludedRanges } from "./teamBlockExclusions";
import { teamActivitySince, teamActivityWithinSpans } from "./teamActivitySince";
import { fetchOwnTeamWeek, fetchTeamWeekSubmissions, submitTeamWeek, withdrawTeamWeek, type TeamSentWeek, type TeamWeekSubmission } from "./teamConfirmedTime";
import { fetchTeamMembershipStart } from "./teamSharingService";
import { recordedTeamWeek, teamWeekCells, teamWeekCellKey, teamWeekDays, teamWeekOpenDays, type TeamWeekCells } from "./teamWeekDraft";
import type { TeamFocusDataset } from "./teamFocusModel";
import type { TeamProjectTotalsEntry } from "./teamTypes";

export type TeamWeekData = {
  readonly openDays: readonly string[];
  /** What this computer recorded for the team's projects. */
  readonly recorded: TeamWeekCells;
  /** Recorded time in none of the team's projects, by day. Shown to the person only and never sent. */
  readonly unassigned: Readonly<Record<string, number>>;
  readonly sent: TeamSentWeek | null;
};

export type TeamWeekSource = {
  /** Separates one account and team from another in what this computer keeps. */
  readonly key: string;
  readonly load: (weekStart: string, projectIds: readonly string[]) => Promise<TeamWeekData>;
  readonly send: (weekStart: string, entries: readonly TeamProjectTotalsEntry[]) => Promise<string>;
  readonly withdraw: (weekStart: string) => Promise<void>;
  /** Null for a seat that does not see people. */
  readonly submissions: ((weekStart: string) => Promise<readonly TeamWeekSubmission[]>) | null;
};

/** Recorded seconds per day on this computer, whatever they were spent on. */
function recordedByDay(activity: readonly ActivitySegment[], startOfDayMinutes: number): Record<string, number> {
  const days: Record<string, number> = {};
  for (const segment of activity) {
    if (isRemoteDeviceSegment(segment) || isPassiveSupportedSegment(segment) || isExcludedSegment(segment) || isFailedForegroundCaptureSegment(segment)) continue;
    const day = logicalDayIsoDateForDate(new Date(segment.startedAt), startOfDayMinutes);
    days[day] = (days[day] ?? 0) + Math.max(0, segment.durationSeconds ?? 0);
  }
  return days;
}

export function liveTeamWeekSource(input: {
  readonly accountKey: string;
  readonly organizationId: string;
  readonly displayName: string;
  readonly sharedFrom: string | null;
  readonly startOfDayMinutes: number;
  readonly seesPeople: boolean;
}): TeamWeekSource {
  const { accountKey, organizationId, displayName, sharedFrom, startOfDayMinutes, seesPeople } = input;
  return {
    key: accountKey + "/" + organizationId,
    load: async (weekStart, projectIds) => {
      const [membership, sent] = await Promise.all([
        fetchTeamMembershipStart(organizationId),
        fetchOwnTeamWeek({ organization_id: organizationId, week_start: weekStart }),
      ]);
      if (!membership.success) throw new Error(membership.error);
      if (!sent.success) throw new Error(sent.error);
      const openDays = teamWeekOpenDays(weekStart, {
        today: logicalTodayIsoDate(startOfDayMinutes),
        joinedDay: logicalDayIsoDateForDate(new Date(membership.data), startOfDayMinutes),
        sharedFrom,
      });
      if (openDays.length === 0) return { openDays, recorded: {}, unassigned: {}, sent: sent.data };
      const range = getLogicalDayRange(openDays[0]!, openDays[openDays.length - 1]!, startOfDayMinutes);
      const [timeline, assignments, windowAssignments] = await Promise.all([
        trackerClient.getTimeline(range),
        trackerClient.getTeamProjectAssignments(range),
        trackerClient.getProjectWindowAssignments(range),
      ]);
      // Blocks the person keeps from teams stay out of the draft as well.
      const spans = subtractTeamExcludedRanges([{ start: new Date(range.start).getTime(), end: new Date(range.end).getTime() }], readTeamExcludedRanges());
      const activity = teamActivityWithinSpans(teamActivitySince(timeline, membership.data), spans);
      const recorded = recordedTeamWeek({ activity, assignments, windowAssignments, startOfDayMinutes, projectIds: new Set(projectIds), openDays });
      const byDay = recordedByDay(activity, startOfDayMinutes);
      const unassigned = Object.fromEntries(openDays.map((day) => [
        day,
        Math.max(0, (byDay[day] ?? 0) - projectIds.reduce((sum, id) => sum + (recorded[teamWeekCellKey(id, day)] ?? 0), 0)),
      ] as const));
      return { openDays, recorded, unassigned, sent: sent.data };
    },
    send: async (weekStart, entries) => {
      const result = await submitTeamWeek({ organization_id: organizationId, display_name: displayName, week_start: weekStart, entries });
      if (!result.success) throw new Error(result.error);
      notifyTeamTimeShared(organizationId);
      return result.data?.submitted_at || new Date().toISOString();
    },
    withdraw: async (weekStart) => {
      const result = await withdrawTeamWeek({ organization_id: organizationId, week_start: weekStart });
      if (!result.success) throw new Error(result.error);
      notifyTeamTimeShared(organizationId);
    },
    submissions: seesPeople ? async (weekStart) => {
      const result = await fetchTeamWeekSubmissions({ organization_id: organizationId, week_start: weekStart });
      if (!result.success) throw new Error(result.error);
      return result.data;
    } : null,
  };
}

/** Weeks sent in the Dev preview, kept until the page reloads; nothing leaves the device. */
const previewSent = new Map<string, TeamSentWeek>();

export function previewTeamWeekSource(input: { readonly organizationId: string; readonly dataset: TeamFocusDataset; readonly today: string; readonly seesPeople: boolean }): TeamWeekSource {
  const { organizationId, dataset, today, seesPeople } = input;
  const key = "preview/" + organizationId;
  const self = dataset.members.find((member) => member.is_self)?.member_key ?? null;
  return {
    key,
    load: async (weekStart) => {
      const openDays = teamWeekOpenDays(weekStart, { today, joinedDay: "2000-01-01", sharedFrom: null });
      const rows = dataset.projectDays.filter((row) => row.member_key === self && openDays.includes(row.activity_date));
      const recorded = teamWeekCells(rows.flatMap((row) => (row.organization_project_id ? [{ project_id: row.organization_project_id, activity_date: row.activity_date, seconds: Math.round(row.seconds / 60) * 60 }] : [])));
      const unassigned: Record<string, number> = {};
      for (const row of rows) if (row.organization_project_id === null) unassigned[row.activity_date] = (unassigned[row.activity_date] ?? 0) + row.seconds;
      return { openDays, recorded, unassigned, sent: previewSent.get(key + "/" + weekStart) ?? null };
    },
    send: async (weekStart, entries) => {
      const submitted_at = new Date().toISOString();
      previewSent.set(key + "/" + weekStart, { submitted_at, entries });
      return submitted_at;
    },
    withdraw: async (weekStart) => { previewSent.delete(key + "/" + weekStart); },
    submissions: seesPeople ? async (weekStart) => {
      const friday = teamWeekDays(weekStart)[4]! + "T17:40:00";
      return dataset.members.map((member, index) => ({
        member_key: member.member_key,
        display_name: member.display_name,
        is_self: member.is_self === true,
        submitted_at: member.is_self ? previewSent.get(key + "/" + weekStart)?.submitted_at ?? null : index % 3 === 0 || weekStart > today ? null : new Date(friday).toISOString(),
      }));
    } : null,
  };
}
