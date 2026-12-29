import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { logicalDayIsoDateForDate, shiftIsoDate, type ProjectAnchor, type TeamProjectInput } from "@drifty/domain";

import { trackerClient } from "../../lib/api/trackerClient";
import { getLogicalDayRange, logicalTodayIsoDate } from "../../lib/formatting";
import { notifyTeamProjectMirrorChanged, subscribeTeamTimeShared } from "../../lib/teamProjectMirrorEvents";
import { readCategoryProductivityPreferences, readDeletedCategoryCutoffs } from "../settings/categoryCustomizationStore";
import { getTeamFocusWindow } from "./teamAggregate";
import { teamActivitySince } from "./teamActivitySince";
import { fetchBillableTeamProjects, setTeamProjectBillable } from "./teamConfirmedTime";
import { teamFocusDayTotals, type TeamFocusClassification } from "./teamFocusPublish";
import { aggregateTeamProjectDayTotals } from "./teamProjectTime";
import { calendarTeamWindow } from "./teamPeriods";
import { sharedFocusNote, sharedProjectTimeNote } from "./teamPublishNote";
import { fetchTeamMembershipStart, fetchTeamTotals, fetchTeamWorkBlocks, publishTeamFocusDays, type TeamTotalsRow, type TeamWorkBlockRow } from "./teamSharingService";
import {
  archiveTeamProject,
  createTeamProject,
  fetchTeamProjectMemberBreakdown,
  fetchTeamProjectMix,
  fetchTeamProjects,
  isTeamErrorMessage,
  messageFromTeamError,
  publishTeamProjectTotals,
  stopTeamProjectSharing,
  updateTeamProject,
} from "./teamService";
import type {
  CreateTeamProjectInput,
  TeamPeriod,
  TeamProject,
  TeamProjectMemberRow,
  TeamProjectMixRow,
  UpdateTeamProjectInput,
} from "./teamTypes";

export type TeamProjectsSubView = "dashboards" | "projects";

export type TeamProjectsWindow = { readonly start_date: string; readonly end_date: string };

export type UseTeamProjectsInput = {
  readonly enabled: boolean;
  readonly organizationId: string | null;
  readonly memberDisplayName: string | null;
  readonly userEmail?: string | null;
  readonly startOfDayMinutes: number;
  readonly currentDay?: string | null;
  /** Dashboard range granularity; defaults to the weekly focus window. */
  readonly period?: TeamPeriod;
  /** How many whole windows back from the latest one (0 = latest). */
  readonly windowOffset?: number;
  /** Monday-to-Sunday weeks and calendar months, as a confirm-first team sends and bills, instead of the last 7 or 30 days. */
  readonly calendarWindows?: boolean;
  /**
   * What the team's stored sharing lets a member send: project time only while
   * the team shares it, focus only while it shares focus. Absent on a server
   * that predates stored sharing, where project time is sent as before.
   */
  readonly sharing?: { readonly projects: boolean; readonly focus: boolean; readonly work?: boolean } | null;
  /** How the member's own charts classify activity; focus is sent only with it. */
  readonly focusClassification?: TeamFocusClassification | null;
};

export type CreateTeamProjectFields = Omit<CreateTeamProjectInput, "organization_id">;

export type UseTeamProjectsResult = {
  readonly projects: readonly TeamProject[];
  readonly mix: readonly TeamProjectMixRow[];
  readonly members: readonly TeamProjectMemberRow[];
  /** Per-day figures the seat may see, on a server that stores sharing; null where it does not. */
  readonly totals: readonly TeamTotalsRow[] | null;
  /** Work blocks the seat may read where the team shares work titles or time of day; empty otherwise. */
  readonly workBlocks: readonly TeamWorkBlockRow[];
  readonly window: TeamProjectsWindow;
  readonly loading: boolean;
  /** The current team and window have a successful result, including an empty one. */
  readonly hasLoaded: boolean;
  readonly error: string | null;
  readonly actionError: string | null;
  readonly actionLoading: boolean;
  readonly publishing: boolean;
  readonly publishNote: string | null;
  readonly refresh: () => Promise<void>;
  readonly createProject: (fields: CreateTeamProjectFields) => Promise<boolean>;
  readonly updateProject: (input: UpdateTeamProjectInput) => Promise<boolean>;
  readonly archiveProject: (projectId: string, archived: boolean) => Promise<boolean>;
  /** Marks whether a project's time is billed to a client. */
  readonly setProjectBillable?: (projectId: string, billable: boolean) => Promise<boolean>;
  readonly publishMyTime: () => Promise<void>;
  readonly stopSharing: () => Promise<void>;
};

function fallbackMemberDisplayName(email: string | null | undefined): string {
  const [localPart] = (email ?? "").split("@");
  return localPart?.trim() || "Drifty member";
}

// Mirror the cloud shared-project definitions into the local tracker so the on-device
// AI pass can classify the member's own activity against them (union pass).
export function toLocalTeamProjectInputs(projects: readonly TeamProject[]): TeamProjectInput[] {
  return projects.map((project) => ({
    id: project.id,
    name: project.name,
    description: project.description,
    color: project.color,
    status: project.status,
    anchors: project.anchors.map((anchor): ProjectAnchor => ({ kind: anchor.kind, value: anchor.value, source: "manual" })),
  }));
}

const EMPTY_PROJECTS: readonly TeamProject[] = [];
const EMPTY_MIX: readonly TeamProjectMixRow[] = [];
const EMPTY_MEMBERS: readonly TeamProjectMemberRow[] = [];
const EMPTY_WORK_BLOCKS: readonly TeamWorkBlockRow[] = [];

export function useTeamProjects(input: UseTeamProjectsInput): UseTeamProjectsResult {
  const { enabled, organizationId, memberDisplayName, userEmail, startOfDayMinutes, currentDay, period = "weekly", windowOffset = 0, calendarWindows = false } = input;
  const sharesProjects = input.sharing?.projects ?? true;
  const focusClassification = input.sharing?.focus ? input.focusClassification ?? null : null;
  const readsTotals = Boolean(input.sharing);
  const readsWork = input.sharing?.work === true;

  const [projects, setProjects] = useState<readonly TeamProject[]>(EMPTY_PROJECTS);
  const [mix, setMix] = useState<readonly TeamProjectMixRow[]>(EMPTY_MIX);
  const [members, setMembers] = useState<readonly TeamProjectMemberRow[]>(EMPTY_MEMBERS);
  const [totals, setTotals] = useState<readonly TeamTotalsRow[] | null>(null);
  const [workBlocks, setWorkBlocks] = useState<readonly TeamWorkBlockRow[]>(EMPTY_WORK_BLOCKS);
  const [loading, setLoading] = useState(enabled && Boolean(organizationId));
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishNote, setPublishNote] = useState<string | null>(null);
  const requestRef = useRef(0);

  const window = useMemo<TeamProjectsWindow>(() => {
    const latestEndDay = currentDay ?? logicalTodayIsoDate(startOfDayMinutes);
    if (calendarWindows) return calendarTeamWindow(period, Math.max(0, Math.floor(windowOffset)), latestEndDay);
    const windowDays = period === "daily" ? 1 : period === "monthly" ? 30 : 7;
    const offset = Math.max(0, Math.floor(windowOffset));
    const endDay = shiftIsoDate(latestEndDay, -offset * windowDays);
    const focusWindow = getTeamFocusWindow(period, endDay);
    if (focusWindow) {
      return { start_date: focusWindow.window_start_date, end_date: focusWindow.window_end_date };
    }
    return { start_date: endDay, end_date: endDay };
  }, [calendarWindows, currentDay, period, startOfDayMinutes, windowOffset]);

  const active = enabled && Boolean(organizationId);
  const scopeKey = JSON.stringify([active, organizationId, userEmail ?? null, readsTotals,
    window.start_date, window.end_date, startOfDayMinutes]);
  const scopeRef = useRef({ key: scopeKey });
  if (scopeRef.current.key !== scopeKey) {
    scopeRef.current = { key: scopeKey };
    requestRef.current += 1;
  }
  const scope = scopeRef.current;
  const [stateScope, setStateScope] = useState(scope);
  const hasCurrentState = stateScope === scope;
  const isCurrentScope = useCallback(() => active && scopeRef.current === scope, [active, scope]);
  // Mask old data during render, then clear it before the new request settles.
  // A failed request must never leave another team's totals under this header.
  useEffect(() => {
    if (stateScope === scope) return;
    setStateScope(scope);
    setProjects(EMPTY_PROJECTS);
    setMix(EMPTY_MIX);
    setMembers(EMPTY_MEMBERS);
    setTotals(null);
    setWorkBlocks(EMPTY_WORK_BLOCKS);
    setLoading(active);
    setHasLoaded(false);
    setError(null);
    setActionError(null);
    setActionLoading(false);
    setPublishing(false);
    setPublishNote(null);
  }, [active, scope, stateScope]);


  const refresh = useCallback(async () => {
    if (!isCurrentScope() || !organizationId) return;
    const requestId = ++requestRef.current;
    setLoading(true);
    setError(null);
    try {
      const [projectsResult, mixResult, membersResult, totalsResult, workResult, billableResult] = await Promise.all([
        fetchTeamProjects({ organization_id: organizationId }),
        fetchTeamProjectMix({ organization_id: organizationId, start_date: window.start_date, end_date: window.end_date }),
        fetchTeamProjectMemberBreakdown({ organization_id: organizationId, start_date: window.start_date, end_date: window.end_date }),
        // The server cuts these to the seat; they carry days and focus, which the breakdown does not.
        readsTotals ? fetchTeamTotals({ organization_id: organizationId, start_date: window.start_date, end_date: window.end_date }) : null,
        // Names and times of day; a server without them yet leaves the page as it was.
        readsWork ? fetchTeamWorkBlocks({ organization_id: organizationId, start_date: window.start_date, end_date: window.end_date }).catch(() => null) : null,
        // Which projects are billed; a server that does not keep it leaves projects without the mark.
        readsTotals ? fetchBillableTeamProjects({ organization_id: organizationId }).catch(() => null) : null,
      ]);
      if (!isCurrentScope() || requestRef.current !== requestId) return;

      if (!projectsResult.success) {
        setError(projectsResult.error ?? "Unable to load team projects.");
        return;
      }
      const billable = billableResult?.success ? new Set(billableResult.data) : null;
      const loadedProjects = (projectsResult.data ?? []).map((project) => (billable ? { ...project, billable: billable.has(project.id) } : project));
      setProjects(loadedProjects);
      // A partial read failure must not erase this scope's last known totals.
      // A changed scope has already reset/masked its previous owner's data.
      if (mixResult.success) setMix([...(mixResult.data ?? [])]);
      if (membersResult.success) setMembers([...(membersResult.data ?? [])]);
      if (totalsResult?.success) setTotals([...totalsResult.data]);
      setWorkBlocks(workResult?.success ? [...workResult.data] : EMPTY_WORK_BLOCKS);
      const refreshError = !mixResult.success
        ? (mixResult.error ?? "Unable to load team project totals.")
        : !membersResult.success
          ? (membersResult.error ?? "Unable to load team project members.")
          : totalsResult && !totalsResult.success
            ? (totalsResult.error ?? "Unable to load team totals.")
            : null;
      setError(refreshError);
      if (!refreshError) setHasLoaded(true);
      // Keep the local mirror in sync so the next AI pass sees current team defs.
      // Only mirror a non-empty set — a bulk upsert of [] would wipe every local
      // team project + its stored assignments, so we never let a (possibly transient)
      // empty result destroy on-device data.
      if (loadedProjects.length > 0) {
        void trackerClient.upsertTeamProjects(organizationId, toLocalTeamProjectInputs(loadedProjects))
          .then(() => notifyTeamProjectMirrorChanged())
          .catch(() => undefined);
      }
    } catch (caught) {
      if (!isCurrentScope() || requestRef.current !== requestId) return;
      if (caught instanceof Error || isTeamErrorMessage(caught)) {
        setError(messageFromTeamError(caught, "Unable to load team projects."));
        return;
      }
      throw caught;
    } finally {
      if (isCurrentScope() && requestRef.current === requestId) setLoading(false);
    }
  }, [isCurrentScope, organizationId, readsTotals, readsWork, window.start_date, window.end_date]);

  useEffect(() => {
    void refresh();
  }, [isCurrentScope, refresh]);

  // Automatic sharing runs app-wide; read this team's totals again once it has sent this person's time.
  useEffect(() => subscribeTeamTimeShared((sharedOrganizationId) => {
    if (sharedOrganizationId === organizationId && isCurrentScope()) void refresh();
  }), [isCurrentScope, organizationId, refresh]);

  const createProject = useCallback(async (fields: CreateTeamProjectFields): Promise<boolean> => {
    if (!isCurrentScope() || !organizationId) return false;
    setActionLoading(true);
    setActionError(null);
    try {
      const result = await createTeamProject({ organization_id: organizationId, ...fields });
      if (!isCurrentScope()) return false;
      if (!result.success) {
        setActionError(result.error ?? "Unable to create the project.");
        return false;
      }
      await refresh();
      return true;
    } finally {
      if (isCurrentScope()) setActionLoading(false);
    }
  }, [isCurrentScope, organizationId, refresh]);

  const updateProject = useCallback(async (updateInput: UpdateTeamProjectInput): Promise<boolean> => {
    if (!isCurrentScope()) return false;
    setActionLoading(true);
    setActionError(null);
    try {
      const result = await updateTeamProject(updateInput);
      if (!isCurrentScope()) return false;
      if (!result.success) {
        setActionError(result.error ?? "Unable to update the project.");
        return false;
      }
      await refresh();
      return true;
    } finally {
      if (isCurrentScope()) setActionLoading(false);
    }
  }, [isCurrentScope, refresh]);

  const archiveProject = useCallback(async (projectId: string, archived: boolean): Promise<boolean> => {
    if (!isCurrentScope()) return false;
    setActionLoading(true);
    setActionError(null);
    try {
      const result = await archiveTeamProject({ project_id: projectId, archived });
      if (!isCurrentScope()) return false;
      if (!result.success) {
        setActionError(result.error ?? "Unable to archive the project.");
        return false;
      }
      await refresh();
      return true;
    } finally {
      if (isCurrentScope()) setActionLoading(false);
    }
  }, [isCurrentScope, refresh]);

  const setProjectBillable = useCallback(async (projectId: string, billable: boolean): Promise<boolean> => {
    if (!isCurrentScope()) return false;
    setActionLoading(true);
    setActionError(null);
    try {
      const result = await setTeamProjectBillable({ project_id: projectId, billable });
      if (!isCurrentScope()) return false;
      if (!result.success) {
        setActionError(result.error ?? "Unable to update the project.");
        return false;
      }
      await refresh();
      return true;
    } finally {
      if (isCurrentScope()) setActionLoading(false);
    }
  }, [isCurrentScope, refresh]);

  const publishMyTime = useCallback(async () => {
    if (!isCurrentScope() || !organizationId) return;
    setPublishing(true);
    setActionError(null);
    setPublishNote(null);
    try {
      const membership = await fetchTeamMembershipStart(organizationId);
      if (!isCurrentScope()) return;
      if (!membership.success) { setActionError(membership.error); return; }
      const range = getLogicalDayRange(window.start_date, window.end_date, startOfDayMinutes);
      const joinedDay = logicalDayIsoDateForDate(new Date(membership.data), startOfDayMinutes);
      const sharedWindowStart = window.start_date < joinedDay ? joinedDay : window.start_date;
      const [timeline, assignments, windowAssignments] = await Promise.all([
        trackerClient.getTimeline(range),
        trackerClient.getTeamProjectAssignments(range),
        trackerClient.getProjectWindowAssignments(range),
      ]);
      if (!isCurrentScope()) return;
      const localActivity = teamActivitySince(timeline, membership.data);
      const entries = sharesProjects ? aggregateTeamProjectDayTotals(assignments, localActivity, startOfDayMinutes, windowAssignments) : [];
      const focusEntries = focusClassification
        ? teamFocusDayTotals(localActivity, window, focusClassification, startOfDayMinutes, {
          categoryProductivity: readCategoryProductivityPreferences(),
          deletedCategories: readDeletedCategoryCutoffs(),
        })
        : null;
      if (entries.length === 0 && !focusEntries?.length) {
        // Never publish an empty set — the RPC replaces the whole window, so an empty
        // publish would wipe a previously-shared week. Guide the user to Analyze first.
        setPublishNote("No classified team-project time yet — run Analyze on the Projects tab, then share.");
        return;
      }
      const displayName = memberDisplayName?.trim() || fallbackMemberDisplayName(userEmail);
      if (focusEntries) {
        // Focus goes with the window as a whole, so a day without focus clears what was sent for it.
        const focusResult = await publishTeamFocusDays({
          organization_id: organizationId,
          display_name: displayName,
          window_start_date: sharedWindowStart,
          window_end_date: window.end_date,
          entries: focusEntries,
        });
        if (!isCurrentScope()) return;
        if (!focusResult.success) {
          setActionError(focusResult.error ?? "Unable to share your focus.");
          return;
        }
      }
      if (entries.length > 0) {
        const result = await publishTeamProjectTotals({
          organization_id: organizationId,
          display_name: displayName,
          window_start_date: sharedWindowStart,
          window_end_date: window.end_date,
          entries,
        });
        if (!isCurrentScope()) return;
        if (!result.success) {
          setActionError(result.error ?? "Unable to share your project time.");
          return;
        }
      }
      setPublishNote(entries.length > 0 ? sharedProjectTimeNote(entries) : sharedFocusNote(focusEntries ?? []));
      await refresh();
    } catch (caught) {
      if (!isCurrentScope()) return;
      if (caught instanceof Error || isTeamErrorMessage(caught)) {
        setActionError(messageFromTeamError(caught, "Unable to share your project time."));
        return;
      }
      throw caught;
    } finally {
      if (isCurrentScope()) setPublishing(false);
    }
  }, [isCurrentScope, organizationId, window, startOfDayMinutes, memberDisplayName, userEmail, refresh, sharesProjects, focusClassification]);

  const stopSharing = useCallback(async () => {
    if (!isCurrentScope() || !organizationId) return;
    setActionLoading(true);
    setActionError(null);
    setPublishNote(null);
    try {
      const result = await stopTeamProjectSharing({ organization_id: organizationId });
      if (!isCurrentScope()) return;
      if (!result.success) {
        setActionError(result.error ?? "Unable to stop sharing.");
        return;
      }
      setPublishNote("Stopped sharing your project time.");
      await refresh();
    } finally {
      if (isCurrentScope()) setActionLoading(false);
    }
  }, [isCurrentScope, organizationId, refresh]);

  return {
    projects: hasCurrentState ? projects : EMPTY_PROJECTS,
    mix: hasCurrentState ? mix : EMPTY_MIX,
    members: hasCurrentState ? members : EMPTY_MEMBERS,
    totals: hasCurrentState ? totals : null,
    workBlocks: hasCurrentState ? workBlocks : EMPTY_WORK_BLOCKS,
    window,
    loading: hasCurrentState ? loading : active,
    hasLoaded: hasCurrentState && hasLoaded,
    error: hasCurrentState ? error : null,
    actionError: hasCurrentState ? actionError : null,
    actionLoading: hasCurrentState ? actionLoading : false,
    publishing: hasCurrentState ? publishing : false,
    publishNote: hasCurrentState ? publishNote : null,
    refresh,
    createProject,
    updateProject,
    archiveProject,
    setProjectBillable,
    publishMyTime,
    stopSharing,
  };
}
