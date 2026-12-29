/** The calendar weeks and months a confirm-first team reads: the units its people send and bill in. */
import { shiftIsoDate } from "@drifty/domain";

import type { TeamPeriod } from "./teamTypes";
import { teamWeekStart } from "./teamWeekDraft";

type Window = { readonly start_date: string; readonly end_date: string };

function shiftMonth(day: string, by: number): string {
  const index = Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1 + by;
  return String(Math.floor(index / 12)).padStart(4, "0") + "-" + String((index % 12) + 1).padStart(2, "0") + "-01";
}

const daysBetween = (from: string, to: string) => Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86_400_000);

/** A day, Monday to Sunday, or a calendar month, this many back from today's. */
export function calendarTeamWindow(period: TeamPeriod, offset: number, today: string): Window {
  if (period === "daily") {
    const day = shiftIsoDate(today, -offset);
    return { start_date: day, end_date: day };
  }
  if (period === "monthly") {
    const start = shiftMonth(today, -offset);
    return { start_date: start, end_date: shiftIsoDate(shiftMonth(start, 1), -1) };
  }
  const start = shiftIsoDate(teamWeekStart(today), -7 * offset);
  return { start_date: start, end_date: shiftIsoDate(start, 6) };
}

/** How far back the window holding this day is. */
export function calendarTeamOffset(period: TeamPeriod, day: string, today: string): number {
  if (period === "daily") return Math.max(0, daysBetween(day, today));
  if (period === "weekly") return Math.max(0, daysBetween(teamWeekStart(day), teamWeekStart(today)) / 7);
  const months = (value: string) => Number(value.slice(0, 4)) * 12 + Number(value.slice(5, 7));
  return Math.max(0, months(today) - months(day));
}

/** The day another period opens around: inside the window in view, but never a week still being written when a finished one is there. */
export function calendarTeamAnchor(from: TeamPeriod, window: Window, today: string): string {
  if (from === "daily") return window.start_date;
  const friday = shiftIsoDate(window.start_date, 4);
  if (from === "weekly") return friday > today ? shiftIsoDate(teamWeekStart(today), -3) : friday;
  return window.end_date >= today ? shiftIsoDate(teamWeekStart(today), -3) : window.end_date;
}

/** A confirm-first team opens on last week, the newest one people can have finished, unless it began after it. */
export function firstTeamOffset(today: string, sharedFrom: string | null): number {
  return sharedFrom !== null && sharedFrom >= teamWeekStart(today) ? 0 : 1;
}
