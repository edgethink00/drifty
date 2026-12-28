import { useEffect, useMemo, useRef, useState } from "react";

import { shiftIsoDate } from "@drifty/domain";
import { ActionLabel } from "../../components/ActionLabel";
import { DateNavigator } from "../../components/DateNavigator";
import { formatLocalizedCompactDurationFromSeconds, formatLocalizedDateRangeLabel, formatLocalizedDayLabel, formatRelativeTime, localeForDisplayLanguage } from "../../lib/formatting";
import { useLocalization } from "../localization/LocalizationContext";
import type { TeamProject } from "./teamTypes";
import { formatTeamWeekHours, parseTeamWeekHours, teamWeekCellKey, teamWeekDayTotal, teamWeekDays, teamWeekOverfullDay, teamWeekStart } from "./teamWeekDraft";
import type { TeamWeekSource } from "./teamWeekSource";
import { useTeamWeek } from "./useTeamWeek";
import "./team-week.css";

/**
 * One cell: shows 1:30, takes 1:30, 1.5, 90m or nothing. Each valid keystroke counts at once, so Send
 * never sends less than the field shows; a wrong value left behind gives way to the one before it.
 */
function HoursCell({ seconds, label, disabled, onChange, onEditing }: {
  readonly seconds: number;
  readonly label: string;
  readonly disabled: boolean;
  readonly onChange: (seconds: number) => void;
  /** Null once the person leaves the field. */
  readonly onEditing: (state: "valid" | "invalid" | null) => void;
}): JSX.Element {
  const { t } = useLocalization();
  const shown = seconds > 0 ? formatTeamWeekHours(seconds) : "";
  const [typed, setTyped] = useState<string | null>(null);
  const invalid = typed !== null && parseTeamWeekHours(typed) === null;
  const before = useRef(seconds);
  const cancelled = useRef(false);
  const type = (value: string) => {
    if (typed === null) before.current = seconds;
    const parsed = parseTeamWeekHours(value);
    setTyped(value);
    onEditing(parsed === null ? "invalid" : "valid");
    if (parsed !== null && parsed !== seconds) onChange(parsed);
  };
  const leave = () => {
    if (typed !== null && (invalid || cancelled.current) && before.current !== seconds) onChange(before.current);
    cancelled.current = false;
    setTyped(null);
    onEditing(null);
  };
  // A field turned off while in use (the week is being sent) may never report that the person left it.
  useEffect(() => {
    if (!disabled || typed === null) return;
    setTyped(null);
    onEditing(null);
  }, [disabled, onEditing, typed]);
  return (
    <input
      className="team-week__input"
      inputMode="text"
      value={typed ?? shown}
      placeholder="–"
      disabled={disabled}
      aria-label={label}
      aria-invalid={invalid || undefined}
      title={invalid ? t("team.confirmed.invalidHours") : undefined}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => type(event.target.value)}
      onBlur={leave}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape" && typed !== null) {
          event.stopPropagation();
          cancelled.current = true;
          event.currentTarget.blur();
        }
      }}
    />
  );
}

/**
 * My time: the person's own week for a team that receives time only after they
 * confirm it. The table is exactly what Send sends; time outside the team's
 * projects is shown under it, to them only.
 */
export function TeamWeekView({ source, projects, projectsLoading = false, today, onAddProject }: {
  readonly source: TeamWeekSource;
  readonly projects: readonly TeamProject[];
  /** The team's projects are still on their way, so none yet does not mean none. */
  readonly projectsLoading?: boolean;
  readonly today: string;
  readonly onAddProject: () => void;
}): JSX.Element {
  const { effectiveLanguage: language, t } = useLocalization();
  const thisWeek = teamWeekStart(today);
  const [weekStart, setWeekStart] = useState(thisWeek);
  useEffect(() => setWeekStart(thisWeek), [source.key, thisWeek]);
  // Archived projects stay in the ids, so time sent for one is never dropped by sending the week again.
  const projectIds = useMemo(() => projects.map((project) => project.id), [projects]);
  const week = useTeamWeek(source, weekStart, projectIds);
  const { data, cells } = week;
  const [editing, setEditing] = useState<"valid" | "invalid" | null>(null);
  useEffect(() => setEditing(null), [source.key, weekStart]);
  const days = teamWeekDays(weekStart);
  const openDays = new Set(data?.openDays ?? []);
  const rows = projects.filter((project) => project.status === "active" || days.some((day) => (cells[teamWeekCellKey(project.id, day)] ?? 0) > 0));
  const rowIds = rows.map((project) => project.id);
  const billableIds = rows.filter((project) => project.billable).map((project) => project.id);
  const total = days.reduce((sum, day) => sum + teamWeekDayTotal(cells, rowIds, day), 0);
  const unassigned = Object.values(data?.unassigned ?? {}).reduce((sum, seconds) => sum + seconds, 0);
  const overfull = teamWeekOverfullDay(cells, rowIds, days);
  const weekday = new Intl.DateTimeFormat(localeForDisplayLanguage(language), { weekday: "short", day: "numeric" });
  const hours = (seconds: number) => (seconds > 0 ? formatTeamWeekHours(seconds) : "–");
  const sent = data?.sent ?? null;
  const sentPeople = week.submissions?.filter((person) => person.submitted_at !== null).length ?? 0;
  const relative = (at: string) => formatRelativeTime(at, localeForDisplayLanguage(language));

  return (
    <div className="team-week">
      <section className="team-week__card" aria-label={t("team.confirmed.title")}>
        <header className="team-week__head">
          <div className="team-week__copy">
            <h3>{t("team.confirmed.title")}</h3>
            <p>{t("team.confirmed.sendHint")}</p>
          </div>
          <DateNavigator
            ariaLabel={t("team.confirmed.title")}
            label={formatLocalizedDateRangeLabel(days[0]!, days[6]!, language)}
            todayLabel={t("team.confirmed.thisWeek")}
            isTodayDisabled={weekStart === thisWeek}
            isNextDisabled={weekStart >= thisWeek}
            onPrevious={() => setWeekStart(shiftIsoDate(weekStart, -7))}
            onNext={() => setWeekStart(shiftIsoDate(weekStart, 7))}
            onToday={() => setWeekStart(thisWeek)}
            previousLabel={t("team.confirmed.prevWeek")}
            nextLabel={t("team.confirmed.nextWeek")}
          />
        </header>

        {week.error === "load" ? (
          <div className="team-empty team-load-error">
            <span role="alert">{t("team.confirmed.error.load")}</span>
            <button type="button" className="app-btn app-btn--secondary app-btn--compact" onClick={week.reload}>{t("common.retry")}</button>
          </div>
        ) : projects.length === 0 && projectsLoading ? (
          <div className="team-empty" role="status">{t("team.projects.loading")}</div>
        ) : projects.length === 0 ? (
          <div className="team-week__empty">
            <p>{t("team.confirmed.noProjects")}</p>
            <button type="button" className="app-btn app-btn--secondary app-btn--compact" onClick={onAddProject}>{t("team.projects.new")}</button>
          </div>
        ) : (
          <>
            <div className="team-week__scroll">
              <table className="team-week__table" aria-busy={data === null || undefined}>
                <thead>
                  <tr>
                    <th scope="col">{t("team.confirmed.project")}</th>
                    {days.map((day) => <th key={day} scope="col" className={day === today ? "is-today" : undefined}>{weekday.format(new Date(day + "T12:00:00"))}</th>)}
                    <th scope="col">{t("team.confirmed.total")}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((project) => (
                    <tr key={project.id}>
                      <th scope="row">
                        <span className="team-week__project">
                          <span className="pt-swatch" style={{ background: project.color }} />
                          <span className="team-week__name" title={project.name}>{project.name}</span>
                          {project.billable ? <span className="chip gray" title={t("team.confirmed.billableHint")}>{t("team.confirmed.billable")}</span> : null}
                        </span>
                      </th>
                      {days.map((day) => {
                        const key = teamWeekCellKey(project.id, day);
                        return (
                          <td key={day}>
                            <HoursCell
                              key={weekStart + key}
                              seconds={cells[key] ?? 0}
                              label={t("team.confirmed.cellAria", { project: project.name, day: formatLocalizedDayLabel(day, language) })}
                              disabled={!openDays.has(day) || week.busy}
                              onChange={(seconds) => week.setCell(key, seconds)}
                              onEditing={setEditing}
                            />
                          </td>
                        );
                      })}
                      <td className="team-week__sum">{hours(teamWeekDaySum(cells, project.id, days))}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  {billableIds.length > 0 ? (
                    <tr className="team-week__billable">
                      <th scope="row">{t("team.confirmed.billable")}</th>
                      {days.map((day) => <td key={day}>{hours(teamWeekDayTotal(cells, billableIds, day))}</td>)}
                      <td className="team-week__sum">{hours(days.reduce((sum, day) => sum + teamWeekDayTotal(cells, billableIds, day), 0))}</td>
                    </tr>
                  ) : null}
                  <tr>
                    <th scope="row">{t("team.confirmed.total")}</th>
                    {days.map((day) => <td key={day} className={day === overfull ? "is-over" : undefined}>{hours(teamWeekDayTotal(cells, rowIds, day))}</td>)}
                    <td className="team-week__sum">{hours(total)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {data && data.openDays.length === 0 ? <p className="team-week__note">{t("team.confirmed.noOpenDays")}</p>
              : data && total === 0 && !sent ? <p className="team-week__note">{t("team.confirmed.empty")}</p> : null}
            {unassigned >= 60 ? (
              <p className="team-week__private">
                <span>{t("team.confirmed.unassigned")}</span>
                <strong>{formatLocalizedCompactDurationFromSeconds(unassigned, language)}</strong>
                <span>{t("team.confirmed.unassignedHint")}</span>
              </p>
            ) : null}
            {week.hasNewer && editing === null ? (
              <p className="team-week__newer">
                <span>{t("team.confirmed.newer")}</span>
                <button type="button" className="app-btn app-btn--quiet app-btn--compact" disabled={week.busy} onClick={week.takeNewer}>{t("team.confirmed.takeNewer")}</button>
              </p>
            ) : null}

            <footer className="team-week__foot">
              <span className={"team-week__status" + (week.error || overfull ? " is-error" : "")} role={week.error || overfull ? "alert" : "status"}>
                {overfull ? t("team.confirmed.overDay", { day: formatLocalizedDayLabel(overfull, language) })
                  : week.error === "send" ? t("team.confirmed.error.send")
                    : week.error === "withdraw" ? t("team.confirmed.error.withdraw")
                      : sent ? t("team.confirmed.sentAt", { time: relative(sent.submitted_at) }) + (week.changed ? " · " + t("team.confirmed.changed") : "")
                        : data ? t("team.confirmed.notSent") : ""}
              </span>
              {sent ? <button type="button" className="app-btn app-btn--quiet" disabled={week.busy} onClick={() => void week.withdraw()}>{t("team.confirmed.takeBack")}</button> : null}
              <button
                type="button"
                className="app-btn app-btn--primary"
                disabled={!data || data.openDays.length === 0 || week.busy || !week.changed || overfull !== null || editing === "invalid" || (!sent && week.entries.length === 0)}
                aria-busy={week.busy || undefined}
                onClick={() => void week.send()}
              >
                <ActionLabel busy={week.busy}>{sent ? t("team.confirmed.sendAgain") : t("team.confirmed.send")}</ActionLabel>
              </button>
            </footer>
          </>
        )}
      </section>

      {week.submissions && week.submissions.length > 1 ? (
        <section className="team-week__card" aria-labelledby="team-week-people">
          <header className="team-week__people-head">
            <h3 id="team-week-people">{t("team.confirmed.people")}</h3>
            <span>{t("team.confirmed.peopleSent", { sent: sentPeople, total: week.submissions.length })}</span>
          </header>
          <ul className="team-week__people">
            {week.submissions.map((person) => (
              <li key={person.member_key}>
                <span className="team-week__name" title={person.display_name}>{person.display_name}</span>
                <span className={person.submitted_at ? undefined : "is-waiting"}>{person.submitted_at ? t("team.confirmed.sentAt", { time: relative(person.submitted_at) }) : t("team.confirmed.notSentYet")}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function teamWeekDaySum(cells: Readonly<Record<string, number>>, projectId: string, days: readonly string[]): number {
  return days.reduce((sum, day) => sum + (cells[teamWeekCellKey(projectId, day)] ?? 0), 0);
}
