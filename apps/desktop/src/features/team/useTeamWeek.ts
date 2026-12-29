import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { TeamProjectAssignmentUndo } from "@drifty/domain";
import { activitySeconds, recordedCells, unassignedByDay, withActivityProject, type TeamWeekActivity } from "./teamWeekActivities";
import { sameTeamWeek, teamWeekCells, teamWeekEntries, withTeamWeekEdits, type TeamWeekCells } from "./teamWeekDraft";
import type { TeamWeekData, TeamWeekSource } from "./teamWeekSource";
import type { TeamProjectTotalsEntry } from "./teamTypes";

const STORAGE_KEY = "drifty.team.weekEdits.v1";
const MAX_WEEKS = 40;

/** Hours changed but not sent yet, on this computer only, so leaving the page loses nothing. */
function readEdits(key: string): TeamWeekCells {
  try {
    const all: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}");
    const cells = typeof all === "object" && all !== null ? (all as Record<string, unknown>)[key] : null;
    if (typeof cells !== "object" || cells === null) return {};
    return Object.fromEntries(Object.entries(cells).filter((entry): entry is [string, number] => typeof entry[1] === "number" && Number.isFinite(entry[1]) && entry[1] >= 0));
  } catch {
    return {};
  }
}

function writeEdits(key: string, edits: TeamWeekCells): void {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}");
    const all = typeof parsed === "object" && parsed !== null ? { ...(parsed as Record<string, unknown>) } : {};
    delete all[key];
    if (Object.keys(edits).length > 0) all[key] = edits;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(Object.entries(all).slice(-MAX_WEEKS))));
  } catch {
    // The edits then last as long as the page.
  }
}

export type TeamWeekError = "load" | "send" | "withdraw" | "assign";

/** Everything one project choice changed, to put back exactly. */
export type TeamWeekMove = {
  readonly scope: string;
  readonly undo: TeamProjectAssignmentUndo;
  readonly projects: ReadonlyMap<string, string | null>;
  readonly edits: Readonly<Record<string, number | undefined>>;
  /** How much time changed project. */
  readonly seconds: number;
  /** Cells that hold more time now. */
  readonly filled: readonly string[];
};

/** The week with its activity changed, and the recorded hours that follow from it. */
function withActivities(data: TeamWeekData, activities: readonly TeamWeekActivity[]): TeamWeekData {
  return { ...data, activities, recorded: recordedCells(activities), unassigned: unassignedByDay(activities) };
}

export type UseTeamWeekResult = {
  readonly data: TeamWeekData | null;
  /** What the table shows: the sent week, or what was recorded, with the person's changes over it. */
  readonly cells: TeamWeekCells;
  readonly entries: readonly TeamProjectTotalsEntry[];
  /** The table differs from what the team holds. */
  readonly changed: boolean;
  /** This computer recorded more than the sent week holds. */
  readonly hasNewer: boolean;
  readonly error: TeamWeekError | null;
  readonly busy: boolean;
  readonly setCell: (key: string, seconds: number) => void;
  /** Moves recorded activity to a project on this computer; null when it could not be saved. */
  readonly assign: (segmentIds: readonly string[], projectId: string | null) => Promise<TeamWeekMove | null>;
  readonly undoAssign: (move: TeamWeekMove) => Promise<void>;
  readonly takeNewer: () => void;
  readonly send: () => Promise<void>;
  readonly withdraw: () => Promise<void>;
  readonly reload: () => void;
};

export function useTeamWeek(source: TeamWeekSource, weekStart: string, projectIds: readonly string[]): UseTeamWeekResult {
  const storageKey = source.key + "/" + weekStart;
  const idsKey = projectIds.join(",");
  const scope = storageKey + "|" + idsKey;
  const [state, setState] = useState<{ readonly scope: string; readonly data: TeamWeekData } | null>(null);
  const [draft, setDraft] = useState<{ readonly key: string; readonly edits: TeamWeekCells }>(() => ({ key: storageKey, edits: readEdits(storageKey) }));
  const [error, setError] = useState<{ readonly scope: string; readonly kind: TeamWeekError } | null>(null);
  const [busy, setBusy] = useState(false);
  const [reloads, setReloads] = useState(0);
  const sourceRef = useRef(source);
  sourceRef.current = source;
  const scopeRef = useRef(scope);
  scopeRef.current = scope;

  const edits = useMemo(() => (draft.key === storageKey ? draft.edits : readEdits(storageKey)), [draft, storageKey]);
  const applyEdits = useCallback((next: TeamWeekCells) => {
    writeEdits(storageKey, next);
    setDraft({ key: storageKey, edits: next });
  }, [storageKey]);

  useEffect(() => {
    let current = true;
    setError(null);
    const ids = idsKey ? idsKey.split(",") : [];
    sourceRef.current.load(weekStart, ids).then(
      (data) => { if (current) setState({ scope, data }); },
      () => { if (current) setError({ scope, kind: "load" }); },
    );
    return () => { current = false; };
  }, [idsKey, reloads, scope, weekStart]);

  const data = state?.scope === scope ? state.data : null;
  // Choices can follow each other faster than they are saved, so each works from what the one before left.
  const live = useRef({ data, edits });
  live.current = { data, edits };
  const settle = (nextData: TeamWeekData, nextEdits: TeamWeekCells) => {
    live.current = { data: nextData, edits: nextEdits };
    setState({ scope, data: nextData });
    applyEdits(nextEdits);
  };
  const ids = useMemo(() => (idsKey ? idsKey.split(",") : []), [idsKey]);
  // A sent week is the base, so a second computer starts from what the team holds and never sends less by accident.
  const base = useMemo(() => (data ? (data.sent ? teamWeekCells(data.sent.entries) : data.recorded) : {}), [data]);
  const cells = useMemo(() => withTeamWeekEdits(base, edits), [base, edits]);
  const entries = useMemo(() => teamWeekEntries(cells, ids, data?.openDays ?? []), [cells, data, ids]);
  const newer = useMemo(() => (data?.sent ? Object.entries(data.recorded).filter(([key, seconds]) => seconds > (cells[key] ?? 0)) : []), [cells, data]);

  const act = async (kind: "send" | "withdraw", run: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const started = scope;
    try {
      await run();
    } catch {
      if (scopeRef.current === started) setError({ scope: started, kind });
    } finally {
      setBusy(false);
    }
  };

  return {
    data,
    cells,
    entries,
    changed: data !== null && (data.sent === null || !sameTeamWeek(entries, data.sent.entries)),
    hasNewer: newer.length > 0,
    error: error?.scope === scope ? error.kind : null,
    busy,
    setCell: (key, seconds) => {
      const next = { ...edits };
      if ((base[key] ?? 0) === seconds) delete next[key];
      else next[key] = seconds;
      applyEdits(next);
    },
    assign: async (segmentIds, projectId) => {
      setError(null);
      try {
        const undo = await source.assign(segmentIds, projectId);
        const { data: before, edits: earlier } = live.current;
        if (scopeRef.current !== scope || !before) return null;
        const moving = new Set(segmentIds);
        const after = withActivities(before, withActivityProject(before.activities, moving, projectId));
        const shown = before.sent ? teamWeekCells(before.sent.entries) : before.recorded;
        const nextBase = before.sent ? shown : after.recorded;
        const nextEdits: Record<string, number> = { ...earlier };
        const kept: Record<string, number | undefined> = {};
        const filled: string[] = [];
        // A cell the person typed, or a week already sent, changes by the same amount as the records under it.
        for (const key of new Set([...Object.keys(before.recorded), ...Object.keys(after.recorded)])) {
          const delta = (after.recorded[key] ?? 0) - (before.recorded[key] ?? 0);
          if (delta === 0) continue;
          if (delta > 0) filled.push(key);
          if (!before.sent && !(key in earlier)) continue;
          kept[key] = earlier[key];
          const next = Math.max(0, (earlier[key] ?? shown[key] ?? 0) + delta);
          if (next === (nextBase[key] ?? 0)) delete nextEdits[key]; else nextEdits[key] = next;
        }
        const touched = before.activities.filter((item) => item.segmentId !== null && moving.has(item.segmentId));
        const projects = new Map(touched.map((item) => [item.id, item.projectId] as const));
        settle(after, nextEdits);
        return { scope, undo, projects, edits: kept, filled, seconds: activitySeconds(touched.filter((item) => item.projectId !== projectId)) };
      } catch {
        if (scopeRef.current === scope) setError({ scope, kind: "assign" });
        return null;
      }
    },
    undoAssign: async (move) => {
      try {
        await source.undoAssign(move.undo);
        const { data: before, edits: earlier } = live.current;
        if (scopeRef.current !== move.scope || !before) return;
        const nextEdits: Record<string, number> = { ...earlier };
        for (const [key, seconds] of Object.entries(move.edits)) if (seconds === undefined) delete nextEdits[key]; else nextEdits[key] = seconds;
        settle(withActivities(before, before.activities.map((item) => (move.projects.has(item.id) ? { ...item, projectId: move.projects.get(item.id) ?? null } : item))), nextEdits);
      } catch {
        if (scopeRef.current === scope) setError({ scope, kind: "assign" });
      }
    },
    takeNewer: () => applyEdits({ ...edits, ...Object.fromEntries(newer) }),
    send: () => act("send", async () => {
      if (!data) return;
      const sentEntries = entries;
      const submittedAt = await source.send(weekStart, sentEntries);
      applyEdits({});
      setState({ scope, data: { ...data, sent: { submitted_at: submittedAt, entries: sentEntries } } });
      setReloads((count) => count + 1);
    }),
    withdraw: () => act("withdraw", async () => {
      if (!data) return;
      await source.withdraw(weekStart);
      // The table keeps the hours that were sent, now as the person's own unsent changes.
      const kept: Record<string, number> = { ...cells };
      for (const key of Object.keys(data.recorded)) if (!(key in kept)) kept[key] = 0;
      applyEdits(Object.fromEntries(Object.entries(kept).filter(([key, seconds]) => seconds !== (data.recorded[key] ?? 0))));
      setState({ scope, data: { ...data, sent: null } });
      setReloads((count) => count + 1);
    }),
    reload: () => setReloads((count) => count + 1),
  };
}
