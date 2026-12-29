import { useEffect, useRef, useState } from "react";

import { shiftIsoDate } from "@drifty/domain";
import { subscribeTeamTimeShared } from "../../lib/teamProjectMirrorEvents";
import type { TeamWeekSubmission } from "./teamConfirmedTime";
import type { TeamWindow } from "./teamFocusModel";
import type { TeamPeriod } from "./teamTypes";
import { teamWeekStart } from "./teamWeekDraft";
import type { TeamWeekSource } from "./teamWeekSource";

export type TeamSentWeekStatus = {
  /** Who sent the week in view; for a month, its last finished week. Null when the seat does not see it or it is not known yet. */
  readonly submissions: readonly TeamWeekSubmission[] | null;
  /** The person has not sent the week in view themselves; false until that is known. */
  readonly ownUnsent: boolean;
  /** The week before's time, only when everyone sent both: otherwise "less" would only mean "not in yet". */
  readonly previousSeconds: number | null;
};

const NONE: TeamSentWeekStatus = { submissions: null, ownUnsent: false, previousSeconds: null };
const allSent = (people: readonly TeamWeekSubmission[]) => people.length > 0 && people.every((person) => person.submitted_at !== null);

export function sentWeekInView(period: TeamPeriod, window: TeamWindow, today: string): string | null {
  if (period !== "monthly") return teamWeekStart(window.start_date);
  const last = shiftIsoDate(teamWeekStart(today), -7);
  return last >= window.start_date && last <= window.end_date ? last : null;
}

export function useTeamSentWeek({ source, organizationId, period, window, today, refreshToken, readSeconds }: {
  readonly source: TeamWeekSource | null;
  readonly organizationId: string | null;
  readonly period: TeamPeriod;
  readonly window: TeamWindow;
  readonly today: string;
  /** Changes whenever the team's totals were read again. */
  readonly refreshToken: unknown;
  readonly readSeconds: (window: TeamWindow) => Promise<number | null>;
}): TeamSentWeekStatus {
  const submissionsOf = source?.submissions ?? null;
  const ownSentAt = source?.ownSentAt ?? null;
  const week = source ? sentWeekInView(period, window, today) : null;
  const compares = period === "weekly" && window.end_date < today;
  const scope = [source?.key, week, compares].join("|");
  const [state, setState] = useState<{ readonly scope: string; readonly value: TeamSentWeekStatus } | null>(null);
  const [version, setVersion] = useState(0);
  const latest = useRef({ submissionsOf, ownSentAt, readSeconds });
  latest.current = { submissionsOf, ownSentAt, readSeconds };

  useEffect(() => subscribeTeamTimeShared((shared) => { if (shared === organizationId) setVersion((count) => count + 1); }), [organizationId]);
  useEffect(() => {
    const read = latest.current.submissionsOf;
    const readOwn = latest.current.ownSentAt;
    if (!readOwn || week === null) return;
    let current = true;
    const put = (value: TeamSentWeekStatus) => { if (current) setState({ scope, value }); };
    void (async () => {
      if (!read) {
        // A seat that sees no one else still knows its own week.
        put({ ...NONE, ownUnsent: (await readOwn(week)) === null });
        return;
      }
      const submissions = await read(week);
      let previousSeconds: number | null = null;
      if (compares && allSent(submissions)) {
        const before = shiftIsoDate(week, -7);
        // The comparison is extra: without it, who has sent still shows.
        previousSeconds = await read(before)
          .then((people) => (allSent(people) ? latest.current.readSeconds({ start_date: before, end_date: shiftIsoDate(before, 6) }) : null))
          .catch(() => null);
      }
      put({ submissions, ownUnsent: submissions.some((person) => person.is_self && person.submitted_at === null), previousSeconds: previousSeconds !== null && previousSeconds > 0 ? previousSeconds : null });
    })().catch(() => undefined);
    return () => { current = false; };
  }, [compares, refreshToken, scope, version, week]);

  return state?.scope === scope && week !== null ? state.value : NONE;
}
