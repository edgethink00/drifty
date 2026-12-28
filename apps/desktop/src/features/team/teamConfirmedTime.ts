/**
 * Teams whose people confirm their time before it is sent (2026-12-28): one
 * Monday-to-Sunday week at a time, seconds per project and day, only when the
 * person sends it. The server refuses anything else for such a team, so an
 * earlier app cannot share into it automatically.
 */
import { callFirstRow, callRows, fail, ok, requireAuthenticatedClient } from "./teamServiceClient";
import { requiredText } from "./teamServiceValidation";
import type { TeamClient, TeamProjectTotalsEntry, TeamResult } from "./teamTypes";

export const TEAM_SHARE_MODES = ["automatic", "confirmed"] as const;
export type TeamShareMode = (typeof TEAM_SHARE_MODES)[number];

/** Who reads the time people send: each person's, or the team's totals only. */
export type TeamConfirmedReach = "team" | "member_daily";

export type TeamTimeSharing = {
  readonly share_mode: TeamShareMode;
  /** The first day a team takes time for; null while nothing is set. */
  readonly shared_from: string | null;
  /** False on a server that predates the choice. */
  readonly supported: boolean;
};

export type TeamSentWeek = {
  readonly submitted_at: string;
  readonly entries: readonly TeamProjectTotalsEntry[];
};

export type TeamWeekSubmission = {
  readonly member_key: string;
  readonly display_name: string;
  readonly is_self: boolean;
  /** Null when this person has not sent the week. */
  readonly submitted_at: string | null;
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function record(row: unknown): Record<string, unknown> {
  return typeof row === "object" && row !== null ? row as Record<string, unknown> : {};
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function wholeSeconds(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, Math.round(parsed)) : 0;
}

function normalizeTimeSharing(row: unknown): TeamTimeSharing {
  const source = record(row);
  return {
    share_mode: source.share_mode === "confirmed" ? "confirmed" : "automatic",
    shared_from: text(source.shared_from).slice(0, 10) || null,
    supported: true,
  };
}

/**
 * How a team receives time. A server that predates the choice has only
 * automatic teams; any other failure stays a failure, so a caller about to
 * send something can hold back instead of guessing.
 */
export async function fetchTeamTimeSharing(
  input: { readonly organization_id: string },
  client?: TeamClient | null,
): Promise<TeamResult<TeamTimeSharing>> {
  const auth = await requireAuthenticatedClient(client);
  if (!auth.success) return auth;
  const result = await callFirstRow(auth.data.client, "get_organization_time_sharing", { input_organization_id: input.organization_id }, normalizeTimeSharing);
  if (!result.success) return result.reason === "unsupported" ? ok({ share_mode: "automatic", shared_from: null, supported: false }) : result;
  return result.data ? ok(result.data) : fail("remote_error", "Unable to read how this team receives time.");
}

/** Makes a team confirm-first, or changes who sees what its people send. It cannot be turned back to automatic. */
export async function saveTeamConfirmedSharing(
  input: { readonly organization_id: string; readonly reach: TeamConfirmedReach; readonly member_summary: boolean; readonly timezone: string },
  client?: TeamClient | null,
): Promise<TeamResult<TeamTimeSharing | null>> {
  const auth = await requireAuthenticatedClient(client);
  if (!auth.success) return auth;
  return callFirstRow(auth.data.client, "set_organization_confirmed_sharing", {
    input_organization_id: input.organization_id,
    input_projects_level: input.reach,
    input_member_summary: input.member_summary,
    input_timezone: input.timezone,
  }, normalizeTimeSharing);
}

/** Sends one week, replacing what this person sent for it before. */
export async function submitTeamWeek(
  input: {
    readonly organization_id: string;
    readonly display_name: string;
    readonly week_start: string;
    readonly entries: readonly TeamProjectTotalsEntry[];
  },
  client?: TeamClient | null,
): Promise<TeamResult<{ readonly submitted_at: string } | null>> {
  const auth = await requireAuthenticatedClient(client);
  if (!auth.success) return auth;
  const displayName = requiredText(input.display_name, "Display name is required.", 80);
  if (!displayName.ok) return fail("invalid_input", displayName.error);
  if (!DATE.test(input.week_start)) return fail("invalid_input", "The week is invalid.");
  return callFirstRow(auth.data.client, "submit_organization_week", {
    input_organization_id: input.organization_id,
    input_display_name: displayName.value,
    input_week_start: input.week_start,
    // Named one by one, so nothing else an entry might carry goes up with it.
    input_entries: input.entries.map((entry) => ({ project_id: entry.project_id, activity_date: entry.activity_date, seconds: entry.seconds })),
  }, (row) => ({ submitted_at: text(record(row).submitted_at) }));
}

/** Takes a sent week back; the team keeps none of it. */
export async function withdrawTeamWeek(
  input: { readonly organization_id: string; readonly week_start: string },
  client?: TeamClient | null,
): Promise<TeamResult<{ readonly week_start: string } | null>> {
  const auth = await requireAuthenticatedClient(client);
  if (!auth.success) return auth;
  return callFirstRow(auth.data.client, "withdraw_organization_week", {
    input_organization_id: input.organization_id,
    input_week_start: input.week_start,
  }, (row) => ({ week_start: text(record(row).week_start).slice(0, 10) }));
}

/** This person's own week as the team holds it; null when it was not sent. */
export async function fetchOwnTeamWeek(
  input: { readonly organization_id: string; readonly week_start: string },
  client?: TeamClient | null,
): Promise<TeamResult<TeamSentWeek | null>> {
  const auth = await requireAuthenticatedClient(client);
  if (!auth.success) return auth;
  return callFirstRow(auth.data.client, "get_own_organization_week", {
    input_organization_id: input.organization_id,
    input_week_start: input.week_start,
  }, (row) => {
    const source = record(row);
    return {
      submitted_at: text(source.submitted_at),
      entries: (Array.isArray(source.entries) ? source.entries : []).map((item) => {
        const entry = record(item);
        return { project_id: text(entry.project_id), activity_date: text(entry.activity_date).slice(0, 10), seconds: wholeSeconds(entry.seconds) };
      }).filter((entry) => entry.project_id !== "" && entry.seconds > 0),
    };
  });
}

/** Who has sent a week; empty for a seat that does not see people. */
export async function fetchTeamWeekSubmissions(
  input: { readonly organization_id: string; readonly week_start: string },
  client?: TeamClient | null,
): Promise<TeamResult<readonly TeamWeekSubmission[]>> {
  const auth = await requireAuthenticatedClient(client);
  if (!auth.success) return auth;
  return callRows(auth.data.client, "get_organization_week_submissions", {
    input_organization_id: input.organization_id,
    input_week_start: input.week_start,
  }, (row) => {
    const source = record(row);
    return { member_key: text(source.member_key), display_name: text(source.display_name), is_self: source.is_self === true, submitted_at: text(source.submitted_at) || null };
  });
}

/** The team's billable projects, by id. */
export async function fetchBillableTeamProjects(
  input: { readonly organization_id: string },
  client?: TeamClient | null,
): Promise<TeamResult<readonly string[]>> {
  const auth = await requireAuthenticatedClient(client);
  if (!auth.success) return auth;
  return callRows(auth.data.client, "get_organization_billable_projects", { input_organization_id: input.organization_id }, (row) => text(record(row).organization_project_id));
}

export async function setTeamProjectBillable(
  input: { readonly project_id: string; readonly billable: boolean },
  client?: TeamClient | null,
): Promise<TeamResult<{ readonly billable: boolean } | null>> {
  const auth = await requireAuthenticatedClient(client);
  if (!auth.success) return auth;
  return callFirstRow(auth.data.client, "set_organization_project_billable", { input_project_id: input.project_id, input_billable: input.billable }, (row) => ({ billable: record(row).billable === true }));
}
