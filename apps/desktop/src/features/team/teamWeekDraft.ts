/**
 * A person's week as they confirm it: what Drifty recorded per team project and
 * day on this computer, the hours they changed, and what would be sent. Pure,
 * so the page and its tests agree on exactly what leaves the device.
 */
import { shiftIsoDate, type ActivitySegment, type ProjectWindowAssignmentRecord, type TeamProjectAssignmentRecord } from "@drifty/domain";

import { aggregateTeamProjectDayTotals } from "./teamProjectTime";
import type { TeamProjectTotalsEntry } from "./teamTypes";

/** Time cells by project and day; a missing cell is zero. */
export type TeamWeekCells = Readonly<Record<string, number>>;

export const TEAM_WEEK_DAY_SECONDS = 24 * 60 * 60;

export function teamWeekCellKey(projectId: string, day: string): string {
  return projectId + "/" + day;
}

/** The Monday of the week a day is in; teams receive Monday-to-Sunday weeks whatever the person's calendar starts on. */
export function teamWeekStart(day: string): string {
  const weekday = new Date(day + "T12:00:00Z").getUTCDay();
  return shiftIsoDate(day, -((weekday + 6) % 7));
}

export function teamWeekDays(weekStart: string): readonly string[] {
  return Array.from({ length: 7 }, (_, index) => shiftIsoDate(weekStart, index));
}

/** The days of a week a person may send: from the team's first day and the day they joined, up to today. */
export function teamWeekOpenDays(weekStart: string, bounds: { readonly today: string; readonly joinedDay: string; readonly sharedFrom: string | null }): readonly string[] {
  const first = bounds.sharedFrom && bounds.sharedFrom > bounds.joinedDay ? bounds.sharedFrom : bounds.joinedDay;
  return teamWeekDays(weekStart).filter((day) => day >= first && day <= bounds.today);
}

/** To the minute, as the page shows it, so what is sent is what was read. */
function toMinute(seconds: number): number {
  return Math.round(seconds / 60) * 60;
}

export function teamWeekCells(entries: readonly TeamProjectTotalsEntry[]): TeamWeekCells {
  const cells: Record<string, number> = {};
  for (const entry of entries) {
    const key = teamWeekCellKey(entry.project_id, entry.activity_date);
    cells[key] = (cells[key] ?? 0) + entry.seconds;
  }
  return cells;
}

/** What this computer recorded for the team's projects on the open days. */
export function recordedTeamWeek(input: {
  readonly activity: readonly ActivitySegment[];
  readonly assignments: readonly TeamProjectAssignmentRecord[];
  readonly windowAssignments: readonly ProjectWindowAssignmentRecord[];
  readonly startOfDayMinutes: number;
  /** The team's own projects; assignments to another team's projects stay out. */
  readonly projectIds: ReadonlySet<string>;
  readonly openDays: readonly string[];
}): TeamWeekCells {
  const open = new Set(input.openDays);
  const cells = teamWeekCells(aggregateTeamProjectDayTotals(input.assignments, input.activity, input.startOfDayMinutes, input.windowAssignments)
    .filter((entry) => input.projectIds.has(entry.project_id) && open.has(entry.activity_date)));
  return Object.fromEntries(Object.entries(cells).map(([key, seconds]) => [key, toMinute(seconds)] as const).filter(([, seconds]) => seconds > 0));
}

/** The cells as the person sees them: recorded or sent time with their changes over it. */
export function withTeamWeekEdits(base: TeamWeekCells, edits: TeamWeekCells): TeamWeekCells {
  return { ...base, ...edits };
}

/** Exactly what is sent: every shown cell above zero on an open day, and nothing else. */
export function teamWeekEntries(cells: TeamWeekCells, projectIds: readonly string[], openDays: readonly string[]): TeamProjectTotalsEntry[] {
  return projectIds.flatMap((projectId) => openDays.flatMap((day) => {
    const seconds = Math.round(cells[teamWeekCellKey(projectId, day)] ?? 0);
    return seconds > 0 ? [{ project_id: projectId, activity_date: day, seconds }] : [];
  }));
}

export function teamWeekDayTotal(cells: TeamWeekCells, projectIds: readonly string[], day: string): number {
  return projectIds.reduce((sum, projectId) => sum + (cells[teamWeekCellKey(projectId, day)] ?? 0), 0);
}

/** The first day holding more than 24 hours, which the server would refuse. */
export function teamWeekOverfullDay(cells: TeamWeekCells, projectIds: readonly string[], days: readonly string[]): string | null {
  return days.find((day) => teamWeekDayTotal(cells, projectIds, day) > TEAM_WEEK_DAY_SECONDS) ?? null;
}

export function sameTeamWeek(left: readonly TeamProjectTotalsEntry[], right: readonly TeamProjectTotalsEntry[]): boolean {
  const a = teamWeekCells(left);
  const b = teamWeekCells(right);
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((key) => (a[key] ?? 0) === (b[key] ?? 0));
}

/** "1:30", "1.5", "1h 30m", "90m" and an empty field for zero; null for anything else or more than a day. */
export function parseTeamWeekHours(value: string): number | null {
  const input = value.trim().toLowerCase().replace(",", ".");
  if (input === "") return 0;
  let minutes: number | null = null;
  const clock = /^(\d{1,2}):([0-5]?\d)$/.exec(input);
  const units = /^(?:(\d+(?:\.\d+)?)\s*h)?\s*(?:(\d+)\s*m)?$/.exec(input);
  if (clock) minutes = Number(clock[1]) * 60 + Number(clock[2]);
  else if (/^\d+(?:\.\d+)?$/.test(input)) minutes = Number(input) * 60;
  else if (units && (units[1] !== undefined || units[2] !== undefined)) minutes = Number(units[1] ?? 0) * 60 + Number(units[2] ?? 0);
  if (minutes === null) return null;
  const seconds = Math.round(minutes) * 60;
  return seconds <= TEAM_WEEK_DAY_SECONDS ? seconds : null;
}

/** "1:30", the form a cell shows and takes back unchanged. */
export function formatTeamWeekHours(seconds: number): string {
  const minutes = Math.round(Math.max(0, seconds) / 60);
  return Math.floor(minutes / 60) + ":" + String(minutes % 60).padStart(2, "0");
}
