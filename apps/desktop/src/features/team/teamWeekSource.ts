/**
 * Where a week being confirmed comes from: this computer's records and the
 * team's server, or the Dev preview's fixture. The page itself reads neither.
 */
import { logicalDayIsoDateForDate, shiftIsoDate, type TeamProjectAssignmentUndo } from "@drifty/domain";

import { trackerClient } from "../../lib/api/trackerClient";
import { getLogicalDayRange, logicalTodayIsoDate } from "../../lib/formatting";
import { notifyTeamTimeShared } from "../../lib/teamProjectMirrorEvents";
import { readTeamExcludedRanges, subtractTeamExcludedRanges } from "./teamBlockExclusions";
import { teamActivitySince, teamActivityWithinSpans } from "./teamActivitySince";
import { fetchOwnTeamWeek, fetchTeamWeekSubmissions, submitTeamWeek, withdrawTeamWeek, type TeamSentWeek, type TeamWeekSubmission } from "./teamConfirmedTime";
import { fetchTeamMembershipStart } from "./teamSharingService";
import { recordedCells, teamWeekActivities, unassignedByDay, type TeamWeekActivity } from "./teamWeekActivities";
import { teamWeekDays, teamWeekOpenDays, teamWeekStart, toMinute, type TeamWeekCells } from "./teamWeekDraft";
import type { TeamFocusDataset } from "./teamFocusModel";
import type { TeamProjectTotalsEntry } from "./teamTypes";

export type TeamWeekData = {
  readonly openDays: readonly string[];
  /** What the hours are made of. Read on this computer, shown to the person only and never sent. */
  readonly activities: readonly TeamWeekActivity[];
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
  /** Puts recorded activity in a team project, or in none, on this computer; the result takes it back. */
  readonly assign: (segmentIds: readonly string[], projectId: string | null) => Promise<TeamProjectAssignmentUndo>;
  readonly undoAssign: (undo: TeamProjectAssignmentUndo) => Promise<void>;
  /** When the person sent this week themselves; null when they have not. */
  readonly ownSentAt: (weekStart: string) => Promise<string | null>;
  /** Null for a seat that does not see people. */
  readonly submissions: ((weekStart: string) => Promise<readonly TeamWeekSubmission[]>) | null;
};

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
      if (openDays.length === 0) return { openDays, activities: [], recorded: {}, unassigned: {}, sent: sent.data };
      const range = getLogicalDayRange(openDays[0]!, openDays[openDays.length - 1]!, startOfDayMinutes);
      const [timeline, assignments, windowAssignments] = await Promise.all([
        trackerClient.getTimeline(range),
        trackerClient.getTeamProjectAssignments(range),
        trackerClient.getProjectWindowAssignments(range),
      ]);
      // Blocks the person keeps from teams stay out of the draft as well.
      const spans = subtractTeamExcludedRanges([{ start: new Date(range.start).getTime(), end: new Date(range.end).getTime() }], readTeamExcludedRanges());
      const activity = teamActivityWithinSpans(teamActivitySince(timeline, membership.data), spans);
      const activities = teamWeekActivities({ activity, assignments, windowAssignments, startOfDayMinutes, projectIds: new Set(projectIds), openDays });
      return { openDays, activities, recorded: recordedCells(activities), unassigned: unassignedByDay(activities), sent: sent.data };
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
    assign: async (segmentIds, projectId) => {
      const result = await trackerClient.editTeamProjectAssignments({ action: "apply", segmentIds: [...segmentIds], teamProjectId: projectId });
      if (!result.undo) throw new Error("The project could not be saved.");
      return result.undo;
    },
    undoAssign: async (undo) => {
      const result = await trackerClient.editTeamProjectAssignments({ action: "undo", undo });
      if (result.saved !== undo.previous.length) throw new Error("The project could not be restored.");
    },
    ownSentAt: async (weekStart) => {
      const result = await fetchOwnTeamWeek({ organization_id: organizationId, week_start: weekStart });
      if (!result.success) throw new Error(result.error);
      return result.data?.submitted_at ?? null;
    },
    submissions: seesPeople ? async (weekStart) => {
      const result = await fetchTeamWeekSubmissions({ organization_id: organizationId, week_start: weekStart });
      if (!result.success) throw new Error(result.error);
      return result.data;
    } : null,
  };
}

/** Weeks sent in the Dev preview, kept until the page reloads; nothing leaves the device. */
const previewSent = new Map<string, TeamSentWeek | null>();
/** Projects chosen in the Dev preview, kept as long. */
const previewAssigned = new Map<string, string | null>();

const PREVIEW_WORK = [["Figma", null, "Banner drafts"], ["Google Chrome", "docs.example.com", "Campaign brief"], ["Slack", null, "#client-updates"], ["Google Chrome", "sheets.example.com", "Monthly figures"], ["Keynote", null, "Proposal deck"]] as const;

/** Made-up activity that adds up to the preview person's days. */
function previewWeekActivities(rows: TeamFocusDataset["projectDays"]): TeamWeekActivity[] {
  return rows.flatMap((row, rowIndex) => {
    const seconds = toMinute(row.seconds);
    const first = toMinute(seconds * 0.6);
    return [first, seconds - first].flatMap((part, index) => {
      if (part <= 0) return [];
      const [appName, domain, title] = PREVIEW_WORK[(rowIndex * 2 + index + Number(row.activity_date.slice(-1))) % PREVIEW_WORK.length]!;
      const id = [row.activity_date, row.organization_project_id ?? "none", index].join(":");
      return [{ id, segmentId: id, day: row.activity_date, seconds: part, title, source: { key: domain ?? appName.toLowerCase(), label: domain ?? appName, appName, bundleId: null, domain }, projectId: row.organization_project_id }];
    });
  });
}

const previewKey = (organizationId: string) => "preview/" + organizationId;
const fridayOf = (weekStart: string) => new Date(teamWeekDays(weekStart)[4]! + "T17:40:00").toISOString();

/** When a preview person sent a week: no one the current one, most of them last week's, everyone the earlier ones. */
function previewSentAt(dataset: TeamFocusDataset, organizationId: string, memberKey: string, weekStart: string, today: string): string | null {
  const last = shiftIsoDate(teamWeekStart(today), -7);
  const index = dataset.members.findIndex((member) => member.member_key === memberKey);
  const own = dataset.members[index]?.is_self ? previewSent.get(previewKey(organizationId) + "/" + weekStart) : undefined;
  if (own !== undefined) return own?.submitted_at ?? null;
  if (!dataset.projectDays.some((row) => row.organization_project_id !== null)) return null;
  return weekStart < last || (weekStart === last && !dataset.members[index]?.is_self && index % 3 !== 0) ? fridayOf(weekStart) : null;
}

/** The preview team's data as a confirm-first server would hold it: only what was sent. */
export function previewSentDataset(dataset: TeamFocusDataset, organizationId: string, today: string): TeamFocusDataset {
  const self = dataset.members.find((member) => member.is_self)?.member_key;
  const own = [...previewSent].filter(([key, week]) => week !== null && key.startsWith(previewKey(organizationId) + "/")).flatMap(([, week]) => week?.entries ?? []);
  const kept = dataset.projectDays.filter((row) => {
    const week = teamWeekStart(row.activity_date);
    if (row.member_key === self && previewSent.has(previewKey(organizationId) + "/" + week)) return false;
    return previewSentAt(dataset, organizationId, row.member_key, week, today) !== null;
  });
  return { ...dataset, projectDays: self ? [...kept, ...own.map((entry) => ({ member_key: self, organization_project_id: entry.project_id, activity_date: entry.activity_date, seconds: entry.seconds }))] : kept };
}

export function previewTeamWeekSource(input: { readonly organizationId: string; readonly dataset: TeamFocusDataset; readonly today: string; readonly seesPeople: boolean }): TeamWeekSource {
  const { organizationId, dataset, today, seesPeople } = input;
  const key = previewKey(organizationId);
  const self = dataset.members.find((member) => member.is_self)?.member_key ?? null;
  return {
    key,
    load: async (weekStart) => {
      const openDays = teamWeekOpenDays(weekStart, { today, joinedDay: "2000-01-01", sharedFrom: null });
      const activities = previewWeekActivities(dataset.projectDays.filter((row) => row.member_key === self && openDays.includes(row.activity_date)))
        .map((item) => ({ ...item, projectId: previewAssigned.has(item.id) ? previewAssigned.get(item.id)! : item.projectId }));
      const recorded = recordedCells(activities);
      const kept = previewSent.get(key + "/" + weekStart);
      const sentAt = self && kept === undefined ? previewSentAt(dataset, organizationId, self, weekStart, today) : null;
      const sent = kept ?? (sentAt ? { submitted_at: sentAt, entries: Object.entries(recorded).map(([cell, seconds]) => ({ project_id: cell.slice(0, cell.lastIndexOf("/")), activity_date: cell.slice(cell.lastIndexOf("/") + 1), seconds })) } : null);
      return { openDays, activities, recorded, unassigned: unassignedByDay(activities), sent };
    },
    send: async (weekStart, entries) => {
      const submitted_at = new Date().toISOString();
      previewSent.set(key + "/" + weekStart, { submitted_at, entries });
      notifyTeamTimeShared(organizationId);
      return submitted_at;
    },
    withdraw: async (weekStart) => { previewSent.set(key + "/" + weekStart, null); notifyTeamTimeShared(organizationId); },
    assign: async (segmentIds, projectId) => {
      const previous = segmentIds.map((segmentId) => ({ segmentId, assignment: previewAssigned.has(segmentId) ? { segmentId, teamProjectId: previewAssigned.get(segmentId)!, source: "manual" as const } : null }));
      for (const id of segmentIds) previewAssigned.set(id, projectId);
      return { assignedAt: new Date().toISOString(), previous };
    },
    undoAssign: async (undo) => {
      for (const { segmentId, assignment } of undo.previous) if (assignment) previewAssigned.set(segmentId, assignment.teamProjectId); else previewAssigned.delete(segmentId);
    },
    ownSentAt: async (weekStart) => (self ? previewSentAt(dataset, organizationId, self, weekStart, today) : null),
    submissions: seesPeople ? async (weekStart) => dataset.members.map((member) => ({
      member_key: member.member_key,
      display_name: member.display_name,
      is_self: member.is_self === true,
      submitted_at: previewSentAt(dataset, organizationId, member.member_key, weekStart, today),
    })) : null,
  };
}
