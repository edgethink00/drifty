import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { TeamWeekSubmission } from "./teamConfirmedTime";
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

export type UseTeamWeekResult = {
  readonly data: TeamWeekData | null;
  /** What the table shows: the sent week, or what was recorded, with the person's changes over it. */
  readonly cells: TeamWeekCells;
  readonly entries: readonly TeamProjectTotalsEntry[];
  /** The table differs from what the team holds. */
  readonly changed: boolean;
  /** This computer recorded more than the sent week holds. */
  readonly hasNewer: boolean;
  readonly submissions: readonly TeamWeekSubmission[] | null;
  readonly error: "load" | "send" | "withdraw" | null;
  readonly busy: boolean;
  readonly setCell: (key: string, seconds: number) => void;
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
  const [people, setPeople] = useState<{ readonly scope: string; readonly rows: readonly TeamWeekSubmission[] } | null>(null);
  const [draft, setDraft] = useState<{ readonly key: string; readonly edits: TeamWeekCells }>(() => ({ key: storageKey, edits: readEdits(storageKey) }));
  const [error, setError] = useState<{ readonly scope: string; readonly kind: "load" | "send" | "withdraw" } | null>(null);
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
    // Who has sent is extra: without it the person's own week still works.
    void sourceRef.current.submissions?.(weekStart).then((rows) => { if (current) setPeople({ scope, rows }); }, () => undefined);
    return () => { current = false; };
  }, [idsKey, reloads, scope, weekStart]);

  const data = state?.scope === scope ? state.data : null;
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
    submissions: people?.scope === scope ? people.rows : null,
    error: error?.scope === scope ? error.kind : null,
    busy,
    setCell: (key, seconds) => {
      const next = { ...edits };
      if ((base[key] ?? 0) === seconds) delete next[key];
      else next[key] = seconds;
      applyEdits(next);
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
