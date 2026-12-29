import { useState } from "react";

import { formatLocalizedCompactDurationFromSeconds, localeForDisplayLanguage } from "../../lib/formatting";
import { useLocalization } from "../localization/LocalizationContext";
import { TeamAvatar, TeamCard, TeamHeadline, TeamMixBar, TeamTrendChart, teamDayLabel } from "./TeamFocusParts";
import { displayRoleLabel, TeamProjectRankPanel } from "./TeamMembersSections";
import type { TeamWeekSubmission } from "./teamConfirmedTime";
import { listWindowDays, type TeamFocusDataset, type TeamProjectShare, type TeamWindow } from "./teamFocusModel";
import type { TeamPeriod, TeamProject } from "./teamTypes";
import { teamWeekStart } from "./teamWeekDraft";
import { ProjectDot } from "./TeamWeekParts";
import "./team-week.css";

type ProjectDay = { readonly organization_project_id: string | null; readonly activity_date: string; readonly seconds: number };
const total = (rows: readonly ProjectDay[]) => rows.reduce((sum, row) => sum + row.seconds, 0);

/** The Overview of a confirm-first team: only the time its people sent, and who has not yet. */
export function TeamConfirmedOverview({ dataset, projects, window: range, period, submissions, ownUnsent, previousSeconds, people, onOpenMember, onOpenDay, onOpenWeek }: {
  readonly dataset: TeamFocusDataset;
  readonly projects: readonly TeamProject[];
  readonly window: TeamWindow;
  readonly period: TeamPeriod;
  /** Who sent the week in view (a month's last finished one); null for a seat that does not see it, or while it loads. */
  readonly submissions: readonly TeamWeekSubmission[] | null;
  /** The viewer has not sent the week in view. */
  readonly ownUnsent: boolean;
  /** The week before, once everyone has sent both; null when comparing would mislead. */
  readonly previousSeconds: number | null;
  /** Everyone's cards, only the viewer's own, or none. */
  readonly people: "all" | "self" | "none";
  readonly onOpenMember: (memberKey: string) => void;
  readonly onOpenDay: (day: string) => void;
  readonly onOpenWeek: (day: string) => void;
}): JSX.Element {
  const { effectiveLanguage: language, t } = useLocalization();
  const locale = localeForDisplayLanguage(language);
  const windowKey = period + "/" + range.start_date;
  const [picked, setPicked] = useState<{ readonly key: string; readonly project: string } | null>(null);
  const [query, setQuery] = useState("");
  const time = (seconds: number) => formatLocalizedCompactDurationFromSeconds(seconds, language);

  const inWindow = <Row extends ProjectDay>(rows: readonly Row[]) => rows.filter((row) => row.organization_project_id !== null && row.activity_date >= range.start_date && row.activity_date <= range.end_date);
  const memberRows = inWindow(dataset.projectDays);
  const all: readonly ProjectDay[] = dataset.teamTotals ? inWindow(dataset.teamTotals.projectDays) : memberRows;
  const shares = (rows: readonly ProjectDay[]): TeamProjectShare[] => projects
    .map((project) => ({ projectId: project.id, name: project.name, color: project.color, seconds: total(rows.filter((row) => row.organization_project_id === project.id)) }))
    .filter((share) => share.seconds > 0)
    .sort((left, right) => right.seconds - left.seconds);
  const project = picked?.key === windowKey ? projects.find((one) => one.id === picked.project) ?? null : null;
  const ofProject = <Row extends ProjectDay>(rows: readonly Row[]) => (project ? rows.filter((row) => row.organization_project_id === project.id) : rows);
  const shown = ofProject(all);
  const pick = (id: string | null) => setPicked(id === null || id === project?.id ? null : { key: windowKey, project: id });

  const sentCount = submissions?.filter((person) => person.submitted_at !== null).length ?? 0;
  const sentLine = submissions && submissions.length > 0
    ? sentCount === submissions.length ? t("team.confirmed.overview.sentAll", { total: sentCount }) : t("team.confirmed.peopleSent", { sent: sentCount, total: submissions.length })
    : null;
  const change = previousSeconds === null || project ? null : total(all) - previousSeconds;
  const compared = change === null ? null
    : Math.abs(change) < 30 * 60 ? t("team.confirmed.overview.same")
      : t(change > 0 ? "team.confirmed.overview.more" : "team.confirmed.overview.less", { time: time(Math.abs(change)) });
  const sub = [sentLine && period === "monthly" ? t("team.confirmed.overview.lastWeek", { status: sentLine }) : sentLine, compared].filter(Boolean).join(" · ");

  const waiting = new Set(period === "monthly" ? [] : submissions?.filter((person) => person.submitted_at === null).map((person) => person.member_key));
  const cards = people === "none" ? [] : dataset.members
    .filter((member) => (people === "all" || member.is_self) && member.display_name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((left, right) => left.display_name.localeCompare(right.display_name));
  const figure = time(total(shown));
  const days = listWindowDays(range);
  const dayNumber = new Intl.DateTimeFormat(locale, { day: "numeric" });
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
  const chartTitle = t(period === "daily" ? "team.confirmed.overview.byProject" : period === "monthly" ? "team.confirmed.overview.byWeek" : "team.confirmed.overview.byDay");
  const ranked = shares(all);
  const noneSent = submissions !== null && submissions.length > 0 && period !== "monthly" && sentCount === 0;

  return (
    <section className="team-focus team-sent">
      <header className="team-focus__head">
        <div className="team-sent__headline">
          <TeamHeadline text={t("team.confirmed.overview.headline", { time: figure })} value={figure} />
          {project ? (
            <button type="button" className="team-sent__chip" onClick={() => pick(null)} aria-label={t("team.confirmed.overview.clear", { name: project.name })}>
              <ProjectDot project={project} /><span>{project.name}</span>
              <svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><path d="m4.5 4.5 7 7m0-7-7 7" /></svg>
            </button>
          ) : null}
        </div>
        {sub ? <p className="team-focus__sub">{sub}</p> : null}
      </header>
      {all.length === 0 ? (
        // The line under the figure and each person's card already say that no one has sent.
        noneSent && people === "all" ? null : <p className="team-week__blank">{t(noneSent ? "team.confirmed.overview.noneSent" : "team.confirmed.overview.noTime")}</p>
      ) : (
        <div className="team-focus__panels">
          <TeamCard id="team-sent-chart" title={chartTitle} className="team-card--chart">
            {period === "daily" ? (
              <div className={"team-sent__rows" + (project ? " has-selection" : "")}>
                {ranked.map((share) => (
                  <button type="button" key={share.projectId} className={"team-sent__row" + (project?.id === share.projectId ? " is-selected" : "")} aria-pressed={project?.id === share.projectId} onClick={() => pick(share.projectId)}>
                    <span className="team-sent__name" title={share.name ?? undefined}>{share.name}</span>
                    <span className="team-sent__track"><span style={{ width: (share.seconds / ranked[0]!.seconds) * 100 + "%", background: share.color ?? undefined }} /></span>
                    <span className="team-sent__time">{time(share.seconds)}</span>
                  </button>
                ))}
              </div>
            ) : (
              <TeamTrendChart days={columns} order={shares(shown)} language={language} ariaLabel={chartTitle} unassignedLabel={t("team.focus.unassigned")} columnLabels={new Map(columns.map((column) => [column.day, column.label]))} columnButtons onSelectColumn={period === "monthly" ? onOpenWeek : onOpenDay} />
            )}
          </TeamCard>
          <TeamProjectRankPanel title={t("team.focus.col.topProjects")} shares={ranked} language={language} selectedProjectId={project?.id} onProjectSelect={pick} />
        </div>
      )}
      {people === "none" || dataset.members.length === 0 ? null : (
        <div className="team-focus__people">
          <div className="team-focus__tools">
            <h3 className="team-focus__section-title label-mono"><span>{t(people === "self" ? "team.tab.self" : "team.focus.members")}</span>{people === "all" ? <span className="team-focus__count">{cards.length}</span> : null}</h3>
            {people === "all" && dataset.members.length > 12 ? <div className="team-focus__tool-group"><span className="projects-search team-focus__search"><input className="settings-input" type="text" value={query} placeholder={t("team.focus.searchMembers")} aria-label={t("team.focus.searchMembers")} onChange={(event) => setQuery(event.target.value)} /></span></div> : null}
          </div>
          <div className="team-tiles">
            {cards.map((member) => {
              const own = ofProject(memberRows).filter((row) => row.member_key === member.member_key);
              return (
                <button type="button" key={member.member_key} className="team-tile" onClick={() => onOpenMember(member.member_key)}>
                  <span className="team-tile__head">
                    <TeamAvatar name={member.display_name} size="md" />
                    <span className="team-person__who">
                      <strong><span className="team-person__name">{member.display_name}</span>{member.is_self ? <span className="team-you-chip">{t("team.dashboard.you")}</span> : null}</strong>
                      {member.role_label ? <span className="team-person__meta">{displayRoleLabel(member.role_label, t)}</span> : null}
                    </span>
                  </span>
                  {(waiting.has(member.member_key) || (member.is_self && ownUnsent && period !== "monthly")) && own.length === 0 ? <span className="team-sent__waiting">{t("team.confirmed.notSentYet")}</span> : (
                    <span className="team-tile__figure"><strong className={own.length === 0 ? "is-none" : undefined}>{own.length === 0 ? "–" : time(total(own))}</strong>{project ? null : <TeamMixBar shares={shares(own)} size="md" />}</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
