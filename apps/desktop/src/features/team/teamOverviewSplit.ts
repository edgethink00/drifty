/** What a confirm-first team's Overview is split by and narrowed to: the two select boxes above its charts. */
import type { TeamProjectShare } from "./teamFocusModel";
import type { TeamProject } from "./teamTypes";

export type OverviewGroup = "project" | "person" | "team" | "billing";
export type OverviewFilter = Partial<Readonly<Record<OverviewGroup, readonly string[]>>>;
/** One day's sent time on one project; without a person where the server pooled the team. */
export type OverviewRow = { readonly organization_project_id: string | null; readonly activity_date: string; readonly seconds: number; readonly member_key?: string };
export type OverviewValue = { readonly id: string; readonly name: string; readonly color: string | null };

/** People and teams have no color of their own. No two shown at once share one. */
const PALETTE = ["#55679e", "#b8873b", "#5b7a3d", "#a8573f", "#4f8a8b", "#8a5a83", "#7d7a4a", "#6f7c86"] as const;
const BILLING_COLORS = { yes: "#5b7a3d", no: "#b9b7ae" } as const;
const OTHERS_COLOR = "var(--line-strong)";
/** The share card's five; the rest of a long list folds into one. */
const NAMED = 5;

export const totalSeconds = (rows: readonly { readonly seconds: number }[]) => rows.reduce((sum, row) => sum + row.seconds, 0);

export type OverviewSplit = {
  /** The boxes' choices that mean something for this team and seat. */
  readonly groups: readonly OverviewGroup[];
  readonly valuesOf: (group: OverviewGroup) => readonly OverviewValue[];
  readonly idOf: (row: OverviewRow, group: OverviewGroup) => string | null;
};

export function overviewSplit({ projects, people, teams, billingNames }: {
  readonly projects: readonly TeamProject[];
  /** Null where this seat, or a view across teams, compares no people. */
  readonly people: readonly { readonly member_key: string; readonly display_name: string }[] | null;
  /** The teams in view and which one each person is in; null inside one team. */
  readonly teams: { readonly list: readonly { readonly id: string; readonly name: string }[]; readonly of: ReadonlyMap<string, string> } | null;
  readonly billingNames: { readonly yes: string; readonly no: string };
}): OverviewSplit {
  const billable = new Set(projects.filter((project) => project.billable).map((project) => project.id));
  const byName = <Item extends { readonly name: string }>(items: readonly Item[]) => [...items].sort((left, right) => left.name.localeCompare(right.name));
  const values: Record<OverviewGroup, readonly OverviewValue[]> = {
    project: projects.map((project) => ({ id: project.id, name: project.name, color: project.color })),
    person: byName((people ?? []).map((person) => ({ id: person.member_key, name: person.display_name, color: null }))),
    team: byName((teams?.list ?? []).map((team) => ({ id: team.id, name: team.name, color: null }))),
    billing: [{ id: "yes", name: billingNames.yes, color: BILLING_COLORS.yes }, { id: "no", name: billingNames.no, color: BILLING_COLORS.no }],
  };
  return {
    groups: ["project", ...(values.team.length > 1 ? ["team" as const] : []), ...(values.person.length > 1 ? ["person" as const] : []), ...(billable.size > 0 ? ["billing" as const] : [])],
    valuesOf: (group) => values[group],
    idOf: (row, group) => (group === "project" ? row.organization_project_id
      : group === "billing" ? (row.organization_project_id !== null && billable.has(row.organization_project_id) ? "yes" : "no")
        : group === "person" ? row.member_key ?? null
          : (row.member_key === undefined ? null : teams?.of.get(row.member_key) ?? null)),
  };
}

/** The filter with only choices this team still has, or null when nothing is narrowed. */
export function usableFilter(split: OverviewSplit, filter: OverviewFilter): OverviewFilter | null {
  const kept = split.groups.flatMap((group) => {
    const ids = (filter[group] ?? []).filter((id) => split.valuesOf(group).some((value) => value.id === id));
    return ids.length > 0 ? [[group, ids] as const] : [];
  });
  return kept.length > 0 ? Object.fromEntries(kept) : null;
}

export function filterRows<Row extends OverviewRow>(split: OverviewSplit, filter: OverviewFilter | null, rows: readonly Row[], except?: OverviewGroup): readonly Row[] {
  if (!filter) return rows;
  const checks = split.groups.filter((group) => group !== except && filter[group]);
  return rows.filter((row) => checks.every((group) => { const id = split.idOf(row, group); return id !== null && filter[group]!.includes(id); }));
}

/**
 * Names and colors for what the charts draw, from the whole period's rows, so
 * a day, a week and a person's card all read alike. `null` holds everyone past
 * the first five people or teams.
 */
export function overviewLegend(split: OverviewSplit, group: OverviewGroup, rows: readonly OverviewRow[], othersName: (count: number) => string): (rows: readonly OverviewRow[]) => TeamProjectShare[] {
  const values = split.valuesOf(group);
  const sums = (some: readonly OverviewRow[]) => {
    const seconds = new Map<string | null, number>();
    for (const row of some) { const id = split.idOf(row, group); seconds.set(id, (seconds.get(id) ?? 0) + row.seconds); }
    return seconds;
  };
  const whole = sums(rows);
  const ranked = values.filter((value) => (whole.get(value.id) ?? 0) > 0).sort((left, right) => whole.get(right.id)! - whole.get(left.id)!);
  const folds = group === "person" || group === "team";
  const shown = folds ? ranked.slice(0, NAMED) : ranked;
  const colors = new Map<string, string | null>();
  const taken = new Set<string>();
  // Each keeps the color of its place in the list; a second one there takes the next free.
  for (const value of [...shown].sort((left, right) => values.indexOf(left) - values.indexOf(right))) {
    if (!folds) { colors.set(value.id, value.color); continue; }
    let at = values.indexOf(value) % PALETTE.length;
    while (taken.has(PALETTE[at]!)) at = (at + 1) % PALETTE.length;
    taken.add(PALETTE[at]!);
    colors.set(value.id, PALETTE[at]!);
  }
  const others = ranked.length - shown.length;
  return (some) => {
    const seconds = sums(some);
    const named = shown.map((value) => ({ projectId: value.id, name: value.name, color: colors.get(value.id) ?? null, seconds: seconds.get(value.id) ?? 0 }));
    const rest = totalSeconds(some) - totalSeconds(named);
    return [...named.filter((share) => share.seconds > 0).sort((left, right) => right.seconds - left.seconds), ...(rest > 0 ? [{ projectId: null, name: othersName(others), color: OTHERS_COLOR, seconds: rest }] : [])];
  };
}
