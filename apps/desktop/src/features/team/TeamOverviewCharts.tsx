import { useMemo, useState } from "react";

import { formatLocalizedCompactDurationFromSeconds, localeForDisplayLanguage } from "../../lib/formatting";
import { useLocalization } from "../localization/LocalizationContext";
import { TeamCard, TeamTrendChart, teamDayLabel } from "./TeamFocusParts";
import { TeamProjectRankPanel } from "./TeamMembersSections";
import { TeamOverviewSelects } from "./TeamOverviewSelects";
import { childGroups, groupSubtreeIds, listWindowDays, membersInContainer, type TeamFocusDataset, type TeamProjectShare, type TeamWindow } from "./teamFocusModel";
import { filterRows, overviewLegend, overviewSplit, totalSeconds, usableFilter, type OverviewFilter, type OverviewGroup, type OverviewRow } from "./teamOverviewSplit";
import type { TeamPeriod, TeamProject } from "./teamTypes";
import { teamWeekStart } from "./teamWeekDraft";
import "./team-overview.css";

const SHARE_KEYS = { project: "team.focus.col.topProjects", person: "team.confirmed.overview.share.person", team: "team.confirmed.overview.share.team", billing: "team.confirmed.overview.share.billing" } as const;
const DAY_KEYS = { project: "team.confirmed.overview.byProject", person: "team.confirmed.overview.byPerson", team: "team.confirmed.overview.byTeam", billing: "team.confirmed.overview.byBilling" } as const;

export type TeamOverviewSplitState = ReturnType<typeof useTeamOverviewSplit>;

/** A confirm-first team's sent time in view, as the two select boxes leave it. */
export function useTeamOverviewSplit({ dataset, projects, window: range, groupId, acrossTeams, comparesPeople }: {
  readonly dataset: TeamFocusDataset;
  readonly projects: readonly TeamProject[];
  readonly window: TeamWindow;
  readonly groupId: string | null;
  readonly acrossTeams: boolean;
  /** Whether this seat sees each person's hours beside the others'. */
  readonly comparesPeople: boolean;
}) {
  const { t } = useLocalization();
  const [by, setBy] = useState<OverviewGroup>("project");
  const [chosen, setFilter] = useState<OverviewFilter>({});
  return useMemo(() => {
    const members = membersInContainer(dataset.members, dataset.groups, groupId);
    const keys = new Set(members.map((member) => member.member_key));
    const inWindow = <Row extends OverviewRow>(rows: readonly Row[]) => rows.filter((row) => row.organization_project_id !== null && row.activity_date >= range.start_date && row.activity_date <= range.end_date);
    const memberRows = inWindow(dataset.projectDays).filter((row) => keys.has(row.member_key));
    // A seat shown the team but not each person reads the server's totals, which name no one.
    const rows: readonly OverviewRow[] = groupId === null && dataset.teamTotals ? inWindow(dataset.teamTotals.projectDays) : memberRows;
    const namesPeople = rows === memberRows;
    const list = acrossTeams && namesPeople ? childGroups(dataset.groups, groupId) : [];
    const of = new Map<string, string>();
    for (const team of list) {
      const ids = groupSubtreeIds(dataset.groups, team.id);
      for (const member of members) if (member.group_id !== null && ids.has(member.group_id)) of.set(member.member_key, team.id);
    }
    const split = overviewSplit({
      projects,
      people: acrossTeams || !comparesPeople || !namesPeople ? null : members,
      teams: list.length > 0 ? { list, of } : null,
      billingNames: { yes: t("team.confirmed.billable"), no: t("team.confirmed.overview.unbillable") },
    });
    const filter = usableFilter(split, chosen);
    return {
      split, filter, setBy, setFilter,
      by: split.groups.includes(by) ? by : "project" as OverviewGroup,
      rows,
      shown: filterRows(split, filter, rows),
      shownOf: (memberKeys: ReadonlySet<string>) => filterRows(split, filter, memberRows.filter((row) => memberKeys.has(row.member_key))),
      /** A person or a team the filter leaves out. */
      hides: (group: "person" | "team", id: string) => Boolean(filter?.[group] && !filter[group]!.includes(id)),
    };
  }, [acrossTeams, by, chosen, comparesPeople, dataset, groupId, projects, range.end_date, range.start_date, t]);
}

/** The select boxes and the two charts they change. The charts keep their place and height whatever is chosen. */
export function TeamOverviewCharts({ state, window: range, period, sub, name, emptyNote, onOpenDay, onOpenWeek }: {
  readonly state: TeamOverviewSplitState;
  readonly window: TeamWindow;
  readonly period: TeamPeriod;
  /** Who has sent and how it compares; said of the whole team, so a filter takes it away. */
  readonly sub: string;
  readonly name?: string | null;
  readonly emptyNote: string;
  readonly onOpenDay: (day: string) => void;
  readonly onOpenWeek: (day: string) => void;
}): JSX.Element {
  const { effectiveLanguage: language, t } = useLocalization();
  const { split, by, filter, rows, shown } = state;
  const time = (seconds: number) => formatLocalizedCompactDurationFromSeconds(seconds, language);
  const shares = overviewLegend(split, by, shown, (count) => count === 0 ? t("team.confirmed.overview.noTeam") : t("team.confirmed.overview.others", { count }));
  const ranked = shares(shown);
  const days = listWindowDays(range);
  const dayNumber = new Intl.DateTimeFormat(localeForDisplayLanguage(language), { day: "numeric" });
  const at = (day: string) => new Date(day + "T12:00:00");
  // A month is read by the weeks people send, each cut to the month.
  const spans = period === "monthly" ? [...new Set(days.map(teamWeekStart))].map((start) => days.filter((day) => teamWeekStart(day) === start)) : days.map((day) => [day]);
  const columns = spans.map((span) => {
    const first = span[0]!;
    const last = span[span.length - 1]!;
    return {
      day: first,
      label: period !== "monthly" ? teamDayLabel(first, language) : first === last ? dayNumber.format(at(first)) : dayNumber.format(at(first)) + "–" + dayNumber.format(at(last)),
      shares: shares(shown.filter((row) => row.activity_date >= first && row.activity_date <= last)),
    };
  });
  const chartTitle = t(period === "daily" ? DAY_KEYS[by] : period === "monthly" ? "team.confirmed.overview.byWeek" : "team.confirmed.overview.byDay");
  const narrow = (id: string | null) => {
    if (id === null || !split.valuesOf(by).some((value) => value.id === id)) return;
    const chosen = filter?.[by];
    state.setFilter({ ...filter, [by]: chosen?.length === 1 && chosen[0] === id ? [] : [id] });
  };
  const noteOf = (group: OverviewGroup) => {
    const seconds = new Map<string | null, number>();
    for (const row of filterRows(split, filter, rows, group)) { const id = split.idOf(row, group); seconds.set(id, (seconds.get(id) ?? 0) + row.seconds); }
    return (id: string) => time(seconds.get(id) ?? 0);
  };
  const notes = new Map(split.groups.map((group) => [group, noteOf(group)]));
  return (
    <>
      <TeamOverviewSelects groups={split.groups} by={by} onBy={state.setBy} filter={filter ?? {}} onFilter={state.setFilter} valuesOf={split.valuesOf} noteOf={(group, id) => notes.get(group)!(id)} name={name} figure={time(totalSeconds(shown))} sub={filter ? "" : sub} />
      <div className="team-focus__panels team-sent__panels">
        <TeamCard id="team-sent-chart" title={chartTitle} className="team-card--chart">
          {ranked.length === 0 ? <div className="team-empty">{filter ? t("team.confirmed.overview.noTime") : emptyNote}</div> : period === "daily" ? (
            <div className="team-sent__rows">
              {ranked.slice(0, 6).map((share: TeamProjectShare) => (
                <button type="button" key={share.projectId ?? "others"} className="team-sent__row" disabled={share.projectId === null} onClick={() => narrow(share.projectId)}>
                  <span className="team-sent__name" title={share.name ?? undefined}>{share.name}</span>
                  <span className="team-sent__track"><span style={{ width: (share.seconds / Math.max(...ranked.map((one) => one.seconds))) * 100 + "%", background: share.color ?? undefined }} /></span>
                  <span className="team-sent__time">{time(share.seconds)}</span>
                </button>
              ))}
            </div>
          ) : (
            <TeamTrendChart days={columns} order={ranked} language={language} ariaLabel={chartTitle} unassignedLabel={ranked.find((share) => share.projectId === null)?.name ?? ""} columnLabels={new Map(columns.map((column) => [column.day, column.label]))} columnButtons onSelectColumn={period === "monthly" ? onOpenWeek : onOpenDay} />
          )}
        </TeamCard>
        <TeamProjectRankPanel key={by} title={t(SHARE_KEYS[by])} shares={ranked} language={language} onProjectSelect={narrow} />
      </div>
    </>
  );
}
