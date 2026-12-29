import { useState } from "react";

import { formatLocalizedCompactDurationFromSeconds } from "../../lib/formatting";
import { useLocalization } from "../localization/LocalizationContext";
import { TeamAvatar, TeamMixBar } from "./TeamFocusParts";
import { displayRoleLabel } from "./TeamMembersSections";
import { TeamOverviewCharts, useTeamOverviewSplit } from "./TeamOverviewCharts";
import type { TeamWeekSubmission } from "./teamConfirmedTime";
import type { TeamFocusDataset, TeamWindow } from "./teamFocusModel";
import type { TeamPeriod, TeamProject } from "./teamTypes";
import { overviewLegend, totalSeconds } from "./teamOverviewSplit";
import "./team-week.css";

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
  const [query, setQuery] = useState("");
  const state = useTeamOverviewSplit({ dataset, projects, window: range, groupId: null, acrossTeams: false, comparesPeople: people === "all" });
  const time = (seconds: number) => formatLocalizedCompactDurationFromSeconds(seconds, language);

  const sentCount = submissions?.filter((person) => person.submitted_at !== null).length ?? 0;
  const sentLine = submissions && submissions.length > 0
    ? sentCount === submissions.length ? t("team.confirmed.overview.sentAll", { total: sentCount }) : t("team.confirmed.peopleSent", { sent: sentCount, total: submissions.length })
    : null;
  const change = previousSeconds === null ? null : totalSeconds(state.rows) - previousSeconds;
  const compared = change === null ? null
    : Math.abs(change) < 30 * 60 ? t("team.confirmed.overview.same")
      : t(change > 0 ? "team.confirmed.overview.more" : "team.confirmed.overview.less", { time: time(Math.abs(change)) });
  const sub = [sentLine && period === "monthly" ? t("team.confirmed.overview.lastWeek", { status: sentLine }) : sentLine, compared].filter(Boolean).join(" · ");
  const noneSent = submissions !== null && submissions.length > 0 && period !== "monthly" && sentCount === 0;

  const waiting = new Set(period === "monthly" ? [] : submissions?.filter((person) => person.submitted_at === null).map((person) => person.member_key));
  const cards = people === "none" ? [] : dataset.members
    .filter((member) => (people === "all" || member.is_self) && !state.hides("person", member.member_key) && member.display_name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((left, right) => left.display_name.localeCompare(right.display_name));
  // A person's bar is always their projects: by person it would be one solid color.
  const mix = overviewLegend(state.split, state.by === "billing" ? "billing" : "project", state.rows, () => "");

  return (
    <section className="team-focus team-sent">
      <TeamOverviewCharts state={state} window={range} period={period} sub={sub} emptyNote={t(noneSent ? "team.confirmed.overview.noneSent" : "team.confirmed.overview.noTime")} onOpenDay={onOpenDay} onOpenWeek={onOpenWeek} />
      {people === "none" || dataset.members.length === 0 ? null : (
        <div className="team-focus__people">
          <div className="team-focus__tools">
            <h3 className="team-focus__section-title label-mono"><span>{t(people === "self" ? "team.tab.self" : "team.focus.members")}</span>{people === "all" ? <span className="team-focus__count">{cards.length}</span> : null}</h3>
            {people === "all" && dataset.members.length > 12 ? <div className="team-focus__tool-group"><span className="projects-search team-focus__search"><input className="settings-input" type="text" value={query} placeholder={t("team.focus.searchMembers")} aria-label={t("team.focus.searchMembers")} onChange={(event) => setQuery(event.target.value)} /></span></div> : null}
          </div>
          <div className="team-tiles">
            {cards.map((member) => {
              const own = state.shownOf(new Set([member.member_key]));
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
                    <span className="team-tile__figure"><strong className={own.length === 0 ? "is-none" : undefined}>{own.length === 0 ? "–" : time(totalSeconds(own))}</strong><TeamMixBar shares={mix(own)} size="md" /></span>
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
