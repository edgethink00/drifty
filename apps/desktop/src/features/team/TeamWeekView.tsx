import { createIconMap } from "../app-icons/appIconRequests";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { shiftIsoDate, type AppIconMap } from "@drifty/domain";
import { ActionLabel } from "../../components/ActionLabel";
import { DateNavigator } from "../../components/DateNavigator";
import { formatLocalizedDateRangeLabel, formatLocalizedDayLabel, formatRelativeTime, localeForDisplayLanguage } from "../../lib/formatting";
import { useLocalization } from "../localization/LocalizationContext";
import type { DetailSourceRef } from "../projects/projectDetailModel";
import type { TeamProject } from "./teamTypes";
import { activitySeconds, groupTeamWeekActivities, suggestTeamProject, type TeamWeekActivity, type TeamWeekActivityGroup } from "./teamWeekActivities";
import { formatTeamWeekHours, parseTeamWeekHours, teamWeekCellKey, teamWeekDayTotal, teamWeekDays, teamWeekOverfullDay, teamWeekStart } from "./teamWeekDraft";
import type { TeamWeekSource } from "./teamWeekSource";
import { teamDayLabel } from "./TeamFocusParts";
import { ActivityRow, CellActivities, CellCard, OnlyYou, ProjectDot, ProjectPicker, recordIds, useActivityGroupTitle } from "./TeamWeekParts";
import { useTeamWeek, type TeamWeekMove } from "./useTeamWeek";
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

const NO_ICONS: AppIconMap = createIconMap();
const hours = (seconds: number) => (seconds >= 60 ? formatTeamWeekHours(seconds) : "–");
/** The week each team's page was left on, so a trip to the Calendar and back keeps it. */
const shownWeeks = new Map<string, string>();

/**
 * My time: the person's own week for a team that receives time only after they
 * confirm it. The table is exactly what Send sends. What each hour is made of,
 * and time outside the team's projects, is read on this computer and shown to
 * them only.
 */
export function TeamWeekView({ source, rangeSlot, projects, projectsLoading = false, today, appIcons = NO_ICONS, onAddProject, onOpenDay, onShowSources }: {
  readonly source: TeamWeekSource;
  /** Where the page title keeps its dates; null until it is there. Without one, the week sits above the content. */
  readonly rangeSlot?: HTMLElement | null;
  readonly projects: readonly TeamProject[];
  /** The team's projects are still on their way, so none yet does not mean none. */
  readonly projectsLoading?: boolean;
  readonly today: string;
  readonly appIcons?: AppIconMap;
  readonly onAddProject: () => void;
  /** Opens one day of the person's own Calendar. */
  readonly onOpenDay?: (day: string) => void;
  /** The apps and sites the week names, for their icons. */
  readonly onShowSources?: (sources: readonly DetailSourceRef[]) => void;
}): JSX.Element {
  const { effectiveLanguage: language, t } = useLocalization();
  const locale = localeForDisplayLanguage(language);
  const thisWeek = teamWeekStart(today);
  const lastWeek = shiftIsoDate(thisWeek, -7);
  // The week that is over is the one to send.
  const [shown, setShown] = useState<{ readonly key: string; readonly week: string } | null>(null);
  const kept = shown?.key === source.key ? shown.week : shownWeeks.get(source.key) ?? null;
  const weekStart = kept ?? lastWeek;
  const setWeekStart = useCallback((week: string) => {
    shownWeeks.set(source.key, week);
    setShown({ key: source.key, week });
  }, [source.key]);
  // Archived projects stay in the ids, so time sent for one is never dropped by sending the week again.
  const projectIds = useMemo(() => projects.map((project) => project.id), [projects]);
  const week = useTeamWeek(source, weekStart, projectIds);
  const { data, cells } = week;
  // A team joined this week takes nothing for the last one.
  const nothingOpen = data !== null && data.openDays.length === 0;
  useEffect(() => {
    if (kept === null && nothingOpen) setWeekStart(thisWeek);
  }, [kept, nothingOpen, setWeekStart, thisWeek]);

  const [editing, setEditing] = useState<"valid" | "invalid" | null>(null);
  const [spot, setSpot] = useState<{ readonly projectId: string; readonly day: string } | null>(null);
  const [moved, setMoved] = useState<{ readonly text: string; readonly move: TeamWeekMove } | null>(null);
  // Cells time just landed in, lit for a moment so the eye finds them.
  const [fresh, setFresh] = useState<{ readonly id: number; readonly keys: readonly string[] }>({ id: 0, keys: [] });
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setEditing(null);
    setSpot(null);
    setMoved(null);
    setFresh({ id: 0, keys: [] });
  }, [source.key, weekStart]);
  useEffect(() => {
    if (!moved) return;
    const timer = window.setTimeout(() => setMoved(null), 8000);
    return () => window.clearTimeout(timer);
  }, [moved]);
  const activities = useMemo(() => data?.activities ?? [], [data]);
  const showSources = useRef(onShowSources);
  showSources.current = onShowSources;
  useEffect(() => {
    if (activities.length > 0) showSources.current?.([...new Map(activities.map((item) => [item.source.key, item.source])).values()]);
  }, [activities]);

  const days = teamWeekDays(weekStart);
  const openDays = new Set(data?.openDays ?? []);
  const active = projects.filter((project) => project.status === "active");
  const rows = projects.filter((project) => project.status === "active" || days.some((day) => (cells[teamWeekCellKey(project.id, day)] ?? 0) > 0));
  const rowIds = rows.map((project) => project.id);
  const billableIds = rows.filter((project) => project.billable).map((project) => project.id);
  const sumOf = (ids: readonly string[]) => days.reduce((sum, day) => sum + teamWeekDayTotal(cells, ids, day), 0);
  const total = sumOf(rowIds);
  const overfull = teamWeekOverfullDay(cells, rowIds, days);
  const dayLabel = (day: string) => teamDayLabel(day, language);
  const sent = data?.sent ?? null;
  const nothing = data !== null && !sent && data.openDays.length > 0 && total === 0 && activitySeconds(activities) < 60;
  const range = formatLocalizedDateRangeLabel(days[0]!, days[6]!, language);
  const sentRange = days[0]!.slice(0, 4) === days[6]!.slice(0, 4) ? range : [days[0]!, days[6]!].map((day) => new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(new Date(day + "T12:00:00"))).join(" – ");
  const ready = week.error !== "load" && projects.length > 0 && !nothingOpen;
  const locked = week.busy || saving;
  const suggest = (group: TeamWeekActivityGroup) => suggestTeamProject(group, active, activities);

  const move = async (segmentIds: readonly string[], projectId: string | null) => {
    if (saving) return;
    setSaving(true);
    const result = await week.assign(segmentIds, projectId);
    setSaving(false);
    if (!result) return;
    setFresh((last) => ({ id: last.id + 1, keys: result.filled }));
    setMoved({ move: result, text: t("team.confirmed.movedTo", { time: formatTeamWeekHours(result.seconds), project: projects.find((project) => project.id === projectId)?.name ?? t("team.confirmed.noProject") }) });
  };
  const undo = moved ? (
    <span className="team-week-undo" role="status">
      <span className="team-week-undo__text" title={moved.text}>{moved.text}</span>
      <button type="button" disabled={locked} onClick={() => {
        setSaving(true);
        void week.undoAssign(moved.move).finally(() => { setSaving(false); setMoved(null); });
      }}>{t("team.confirmed.undo")}</button>
    </span>
  ) : null;

  const recordedIn = (projectId: string, day: string) => activities.filter((item) => item.projectId === projectId && item.day === day);
  const typedOver = (projectId: string, day: string) => {
    const key = teamWeekCellKey(projectId, day);
    return data !== null && (cells[key] ?? 0) !== (data.recorded[key] ?? 0);
  };
  const spotProject = spot ? projects.find((project) => project.id === spot.projectId) ?? null : null;
  const closeSpot = useCallback(() => setSpot(null), []);

  const status = overfull ? t("team.confirmed.overDay", { day: formatLocalizedDayLabel(overfull, language) })
    : week.error === "send" ? t("team.confirmed.error.send")
      : week.error === "withdraw" ? t("team.confirmed.error.withdraw")
        : week.error === "assign" ? t("team.confirmed.error.assign")
          : null;

  const navigator = (
    <DateNavigator
      ariaLabel={t("team.confirmed.title")}
      label={range}
      todayLabel={t("common.today")}
      isTodayDisabled={weekStart === thisWeek}
      isNextDisabled={weekStart >= thisWeek}
      onPrevious={() => setWeekStart(shiftIsoDate(weekStart, -7))}
      onNext={() => setWeekStart(shiftIsoDate(weekStart, 7))}
      onToday={() => setWeekStart(thisWeek)}
      previousLabel={t("team.confirmed.prevWeek")}
      nextLabel={t("team.confirmed.nextWeek")}
    />
  );

  return (
    <div className="team-week">
      {rangeSlot === undefined ? navigator : rangeSlot ? createPortal(navigator, rangeSlot) : null}
      {ready ? <Unplaced key={source.key + weekStart} items={activities} projects={active} dayLabel={dayLabel} suggest={suggest} appIcons={appIcons} disabled={locked} onMove={(ids, id) => void move(ids, id)} /> : null}
      <section className="team-week__card" aria-label={t("team.confirmed.title")}>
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
        ) : nothingOpen ? (
          <p className="team-week__blank">{t("team.confirmed.noOpenDays")}</p>
        ) : (
          <>
            {nothing ? <p className="team-week__note">{t("team.confirmed.nothing")}</p> : null}
            <div className="team-week__scroll">
              <table className="team-week__table" aria-busy={data === null || undefined}>
                <thead>
                  <tr>
                    <th scope="col">{t("team.confirmed.project")}</th>
                    {days.map((day) => <th key={day} scope="col" className={day === today ? "is-today" : undefined}>{dayLabel(day)}</th>)}
                    <th scope="col">{t("team.confirmed.total")}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((project) => (
                    <tr key={project.id}>
                      <th scope="row">
                        <span className="team-week__project">
                          <ProjectDot project={project} />
                          <span className="team-week__name" title={project.name}>{project.name}</span>
                          {project.billable ? <span className="team-week__tag" title={t("team.confirmed.billableHint")}>{t("team.confirmed.billable")}</span> : null}
                        </span>
                      </th>
                      {days.map((day) => {
                        const key = teamWeekCellKey(project.id, day);
                        const picked = spot?.projectId === project.id && spot.day === day;
                        return (
                          <td key={day} data-team-week-cell={key} className={[picked ? "is-picked" : "", fresh.keys.includes(key) ? "is-fresh-" + (fresh.id % 2) : ""].filter(Boolean).join(" ") || undefined} onFocus={() => setSpot({ projectId: project.id, day })}>
                            <HoursCell
                              key={weekStart + key}
                              seconds={cells[key] ?? 0}
                              label={t("team.confirmed.cellAria", { project: project.name, day: formatLocalizedDayLabel(day, language) })}
                              disabled={!openDays.has(day) || locked}
                              onChange={(seconds) => week.setCell(key, seconds)}
                              onEditing={setEditing}
                            />
                            {typedOver(project.id, day) ? <span className="team-week__typed" aria-hidden="true" /> : null}
                          </td>
                        );
                      })}
                      <td className="team-week__sum">{hours(sumOf([project.id]))}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  {billableIds.length > 0 ? (
                    <tr className="team-week__billable">
                      <th scope="row">{t("team.confirmed.billable")}</th>
                      {days.map((day) => <td key={day}>{hours(teamWeekDayTotal(cells, billableIds, day))}</td>)}
                      <td className="team-week__sum">{hours(sumOf(billableIds))}</td>
                    </tr>
                  ) : null}
                  <tr>
                    <th scope="row">{t("team.confirmed.toSend")}</th>
                    {days.map((day) => <td key={day} className={day === overfull ? "is-over" : undefined}>{hours(teamWeekDayTotal(cells, rowIds, day))}</td>)}
                    <td className="team-week__sum">{hours(total)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {week.hasNewer && editing === null ? (
              <p className="team-week__newer">
                <span>{t("team.confirmed.newer")}</span>
                <button type="button" className="app-btn app-btn--quiet app-btn--compact" disabled={locked} onClick={week.takeNewer}>{t("team.confirmed.takeNewer")}</button>
              </p>
            ) : null}

            <footer className="team-week__foot">
              {status ? <span className="team-week__status is-error" role="alert">{status}</span>
                : undo && !spot ? <span className="team-week__status">{undo}</span>
                  : <span className="team-week__status" role="status">{sent ? t("team.confirmed.sentAt", { time: formatRelativeTime(sent.submitted_at, locale) }) + (week.changed ? " · " + t("team.confirmed.changed") : "") : data ? t("team.confirmed.notSent") : ""}</span>}
              {sent ? <button type="button" className="app-btn app-btn--quiet" disabled={locked} onClick={() => void week.withdraw()}>{t("team.confirmed.takeBack")}</button> : null}
              {sent && !week.changed ? null : (
                <button
                  type="button"
                  className="app-btn app-btn--primary"
                  disabled={!data || locked || !week.changed || overfull !== null || editing === "invalid" || (!sent && week.entries.length === 0)}
                  aria-busy={week.busy || undefined}
                  onClick={() => { setSpot(null); setMoved(null); void week.send(); }}
                >
                  <ActionLabel busy={week.busy}>{sent ? t("team.confirmed.sendAgain") : t("team.confirmed.sendRange", { range: sentRange })}</ActionLabel>
                </button>
              )}
            </footer>
          </>
        )}
      </section>

      {spot && spotProject && data ? (
        <CellCard cell={teamWeekCellKey(spot.projectId, spot.day)} onClose={closeSpot}>
          <header className="team-week-card__head">
            <ProjectDot project={spotProject} />
            <strong title={spotProject.name}>{spotProject.name}</strong>
            <span>{formatLocalizedDayLabel(spot.day, language)}</span>
            <OnlyYou />
          </header>
          {typedOver(spot.projectId, spot.day) ? (
            <p className="team-week-card__typed">
              {t("team.confirmed.typed", { recorded: hours(data.recorded[teamWeekCellKey(spot.projectId, spot.day)] ?? 0), entered: hours(cells[teamWeekCellKey(spot.projectId, spot.day)] ?? 0) })}
              <button type="button" disabled={locked} onClick={() => week.setCell(teamWeekCellKey(spot.projectId, spot.day), data.recorded[teamWeekCellKey(spot.projectId, spot.day)] ?? 0)}>{t("team.confirmed.useRecorded")}</button>
            </p>
          ) : null}
          <CellActivities key={teamWeekCellKey(spot.projectId, spot.day)} items={recordedIn(spot.projectId, spot.day)} projects={active} current={spotProject} suggest={suggest} appIcons={appIcons} disabled={locked} onMove={(ids, id) => void move(ids, id)} />
          {onOpenDay ? <button type="button" className="team-week-more" onClick={() => onOpenDay(spot.day)}>{t("team.confirmed.openCalendar")}</button> : null}
          {undo ? <div className="team-week-card__undo">{undo}</div> : null}
        </CellCard>
      ) : null}
    </div>
  );
}

const FIRST_ROWS = 4;
const MORE_ROWS = 20;

/** Time in no project, above the table. A row stays after it gets one, so the choice can be seen and changed. */
function Unplaced({ items, projects, dayLabel, suggest, appIcons, disabled, onMove }: {
  readonly items: readonly TeamWeekActivity[];
  readonly projects: readonly TeamProject[];
  readonly dayLabel: (day: string) => string;
  readonly suggest: (group: TeamWeekActivityGroup) => TeamProject | null;
  readonly appIcons: AppIconMap;
  readonly disabled: boolean;
  readonly onMove: (segmentIds: readonly string[], projectId: string | null) => void;
}): JSX.Element | null {
  const { t } = useLocalization();
  const titleFor = useActivityGroupTitle();
  const [limit, setLimit] = useState(FIRST_ROWS);
  const seen = useRef(new Set<string>());
  for (const item of items) if (item.projectId === null) seen.current.add(item.id);
  // Seconds of a stray window are not worth a decision.
  const groups = groupTeamWeekActivities(items.filter((item) => seen.current.has(item.id))).filter((group) => group.seconds >= 60);
  if (groups.length === 0) return null;
  return (
    <section className="team-week-unplaced" aria-label={t("team.confirmed.unassigned")}>
      <header>
        <strong>{t("team.confirmed.unassigned")}</strong>
        <span>{hours(activitySeconds(items.filter((item) => item.projectId === null)))}</span>
        <OnlyYou />
      </header>
      <ul className="team-week-list">
        {groups.slice(0, limit).map((group) => {
          const ids = recordIds(group.items);
          const first = group.items[0]!.projectId;
          const current = group.items.every((item) => item.projectId === first) ? projects.find((project) => project.id === first) ?? null : null;
          const days = [...new Set(group.items.map((item) => item.day))].sort().map(dayLabel).join(", ");
          return (
            <ActivityRow key={group.key} group={group} meta={(group.title === null && group.folded === 0 ? "" : group.source.label + " · ") + days} appIcons={appIcons}>
              {ids.length > 0 ? <ProjectPicker field projects={projects} current={current} suggested={suggest(group)} disabled={disabled} label={t("team.confirmed.rowAria", { title: titleFor(group), project: current?.name ?? t("team.confirmed.noProject") })} onChoose={(id) => onMove(ids, id)} /> : null}
            </ActivityRow>
          );
        })}
      </ul>
      {groups.length > limit ? <button type="button" className="team-week-more" onClick={() => setLimit(limit + MORE_ROWS)}>{t("team.confirmed.showMore", { count: groups.length - limit })}</button> : null}
    </section>
  );
}
