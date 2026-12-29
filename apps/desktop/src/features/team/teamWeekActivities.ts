/**
 * What a week's hours are made of: this computer's activity with the team
 * project each piece counts for. It stays on the device; only the hours a
 * person sends leave it. The hours in the table are added up from these same
 * pieces, so a cell and its list never disagree.
 */
import {
  buildTeamProjectSliceProjection,
  logicalDayIsoDateForDate,
  type ActivitySegment,
  type ProjectWindowAssignmentRecord,
  type TeamProjectAssignmentRecord,
} from "@drifty/domain";

import { sourceRefOf, titleOf, type DetailSourceRef } from "../projects/projectDetailModel";
import { isTeamTimeSegment } from "./teamProjectTime";
import type { TeamProject } from "./teamTypes";
import { teamWeekCellKey, toMinute, type TeamWeekCells } from "./teamWeekDraft";

export type TeamWeekActivity = {
  readonly id: string;
  /** The stored record a project choice is saved on; null for a piece no choice can reach. */
  readonly segmentId: string | null;
  readonly day: string;
  readonly seconds: number;
  readonly title: string | null;
  readonly source: DetailSourceRef;
  readonly projectId: string | null;
};

export type TeamWeekActivityGroup = {
  readonly key: string;
  readonly source: DetailSourceRef;
  readonly title: string | null;
  /** How many differently named short activities this row stands for; 0 for a row of its own. */
  readonly folded: number;
  readonly seconds: number;
  readonly items: readonly TeamWeekActivity[];
};

/** Names seen for less than this share their app's or site's row, so a real week stays a readable list. */
const SHORT_SECONDS = 5 * 60;

export function teamWeekActivities(input: {
  readonly activity: readonly ActivitySegment[];
  readonly assignments: readonly TeamProjectAssignmentRecord[];
  readonly windowAssignments: readonly ProjectWindowAssignmentRecord[];
  readonly startOfDayMinutes: number;
  /** The team's own projects; time in another team's projects stays out altogether. */
  readonly projectIds: ReadonlySet<string>;
  readonly openDays: readonly string[];
}): TeamWeekActivity[] {
  const open = new Set(input.openDays);
  const projection = buildTeamProjectSliceProjection(input.activity.filter(isTeamTimeSegment), input.windowAssignments, input.assignments);
  return projection.segments.flatMap((slice) => {
    const seconds = slice.durationSeconds ?? 0;
    const day = logicalDayIsoDateForDate(new Date(slice.startedAt), input.startOfDayMinutes);
    const projectId = projection.projectBySegmentId.get(slice.id) ?? null;
    if (seconds <= 0 || !open.has(day) || (projectId !== null && !input.projectIds.has(projectId))) return [];
    const recordId = projection.sourceSegmentIdBySliceId.get(slice.id) ?? "";
    return [{ id: slice.id, segmentId: /^\d+$/.test(recordId) ? recordId : null, day, seconds, title: titleOf(slice), source: sourceRefOf(slice), projectId }];
  });
}

export function recordedCells(activities: readonly TeamWeekActivity[]): TeamWeekCells {
  const cells: Record<string, number> = {};
  for (const item of activities) {
    if (item.projectId === null) continue;
    const key = teamWeekCellKey(item.projectId, item.day);
    cells[key] = (cells[key] ?? 0) + item.seconds;
  }
  return Object.fromEntries(Object.entries(cells).map(([key, seconds]) => [key, toMinute(seconds)] as const).filter(([, seconds]) => seconds > 0));
}

export function unassignedByDay(activities: readonly TeamWeekActivity[]): Readonly<Record<string, number>> {
  const days: Record<string, number> = {};
  for (const item of activities) if (item.projectId === null) days[item.day] = (days[item.day] ?? 0) + item.seconds;
  return days;
}

/** The record a choice is saved on moves as a whole, as the tracker applies it. */
export function withActivityProject(activities: readonly TeamWeekActivity[], segmentIds: ReadonlySet<string>, projectId: string | null): TeamWeekActivity[] {
  return activities.map((item) => (item.segmentId !== null && segmentIds.has(item.segmentId) ? { ...item, projectId } : item));
}

export function activitySeconds(items: readonly TeamWeekActivity[]): number {
  return items.reduce((sum, item) => sum + item.seconds, 0);
}

/** One row per name and app or site, longest first; short ones share a row. */
export function groupTeamWeekActivities(items: readonly TeamWeekActivity[]): TeamWeekActivityGroup[] {
  const named = new Map<string, TeamWeekActivity[]>();
  for (const item of items) {
    const key = item.source.key + "\n" + (item.title ?? "");
    const rows = named.get(key);
    if (rows) rows.push(item); else named.set(key, [item]);
  }
  const groups: TeamWeekActivityGroup[] = [];
  const short = new Map<string, TeamWeekActivity[][]>();
  for (const [key, rows] of named) {
    const first = rows[0]!;
    const seconds = activitySeconds(rows);
    if (first.title !== null && seconds < SHORT_SECONDS) short.set(first.source.key, [...(short.get(first.source.key) ?? []), rows]);
    else groups.push({ key, source: first.source, title: first.title, folded: 0, seconds, items: rows });
  }
  for (const [sourceKey, sets] of short) {
    const rows = sets.flat();
    const first = rows[0]!;
    groups.push({ key: sourceKey + "\nshort", source: first.source, title: sets.length === 1 ? first.title : null, folded: sets.length === 1 ? 0 : sets.length, seconds: activitySeconds(rows), items: rows });
  }
  return groups.sort((left, right) => right.seconds - left.seconds || left.key.localeCompare(right.key));
}

/** The project a row most likely belongs to: the team's own rule for it, else where the same name already is this week. */
export function suggestTeamProject(group: TeamWeekActivityGroup, projects: readonly TeamProject[], activities: readonly TeamWeekActivity[]): TeamProject | null {
  const title = group.title?.toLowerCase() ?? "";
  const matches = projects.filter((project) => project.anchors.some((anchor) => {
    const value = anchor.value.trim().toLowerCase();
    if (!value) return false;
    if (anchor.kind === "app") return group.source.appName.trim().toLowerCase() === value;
    if (anchor.kind === "domain") return group.source.domain?.toLowerCase() === value;
    return title.includes(value);
  }));
  // Two projects claiming the same row is no answer.
  if (matches.length === 1) return matches[0]!;
  if (matches.length > 1 || group.title === null) return null;
  const elsewhere = new Map<string, number>();
  for (const item of activities) {
    if (item.projectId !== null && item.title === group.title && item.source.key === group.source.key) elsewhere.set(item.projectId, (elsewhere.get(item.projectId) ?? 0) + item.seconds);
  }
  const best = [...elsewhere].sort((left, right) => right[1] - left[1])[0]?.[0];
  return projects.find((project) => project.id === best) ?? null;
}
