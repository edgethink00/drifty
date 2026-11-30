/**
 * Views of the Agents analysis page: the day's runs side by side, the week's
 * half-hour chart, the Breakdown sections and the empty state. They read the
 * agents' own logs only (agentsAnalysisModel.ts).
 */

import { useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";

import { CompactClassificationBar } from "../dashboard/CompactClassificationBar";
import { MetricTile } from "../../components/MetricTile";
import {
  formatLocalizedCalendarMinuteLabel,
  formatLocalizedCompactDurationFromSeconds,
  formatLocalizedCompactHourLabel,
  localeForDisplayLanguage,
} from "../../lib/formatting";
import type { DisplayLanguage, LocalizationController } from "../localization/LocalizationContext";
import { AgentToolLabel } from "./AgentToolLabel";
import { agentToolColor, agentToolName } from "./agentTools";
import { agentsRepoColor } from "./agentsPalette";
import {
  WEEK_SLOT_MINUTES,
  buildWeekSlots,
  runWorkMinutes,
  runsInSlot,
  visibleHours,
  type AgentRun,
  type AgentsSummary,
  type AgentsWeekSlot,
  type PlacedRun,
} from "./agentsAnalysisModel";

type T = LocalizationController["t"];

const DAY_MINUTES = 24 * 60;
const DAY_HOUR_PX = 64;
const WEEK_REPO_COLORS = 5;
const NEUTRAL_WORK_COLOR = "color-mix(in srgb, var(--text) 42%, var(--surface))";
const NEUTRAL_WAIT_COLOR = "color-mix(in srgb, var(--text) 14%, var(--surface))";
const OTHER_COLOR = "color-mix(in srgb, var(--text) 22%, var(--surface))";

export function formatAgentMinutes(minutes: number, language: DisplayLanguage): string {
  if (minutes > 0 && minutes < 1) return formatLocalizedCompactDurationFromSeconds(60, language);
  return formatLocalizedCompactDurationFromSeconds(Math.round(minutes) * 60, language);
}

function clockMinute(logicalMinute: number, startOfDayMinutes: number): number {
  return ((Math.round(logicalMinute) + startOfDayMinutes) % DAY_MINUTES + DAY_MINUTES) % DAY_MINUTES;
}

/** "9:50" — a time inside a block, read against the hour axis beside it. */
export function compactClock(logicalMinute: number, startOfDayMinutes: number): string {
  const minute = clockMinute(logicalMinute, startOfDayMinutes);
  const hour = Math.floor(minute / 60) % 12 || 12;
  return hour + ":" + String(minute % 60).padStart(2, "0");
}

export function clockRange(day: string, start: number, end: number, language: DisplayLanguage, startOfDayMinutes: number): string {
  return formatLocalizedCalendarMinuteLabel(day, Math.round(start), language, startOfDayMinutes)
    + "–" + formatLocalizedCalendarMinuteLabel(day, Math.round(end) % DAY_MINUTES, language, startOfDayMinutes);
}

function hourLabel(logicalHour: number, startOfDayMinutes: number, language: DisplayLanguage): string {
  return formatLocalizedCompactHourLabel(Math.floor(clockMinute(logicalHour * 60, startOfDayMinutes) / 60), language);
}

export function weekdayLabel(day: string, language: DisplayLanguage): string {
  return new Intl.DateTimeFormat(localeForDisplayLanguage(language), { weekday: "short" }).format(new Date(day + "T12:00:00"));
}

function repoName(repo: string, t: T): string {
  return repo || t("agentsView.noRepo");
}

type HoverAt = { readonly x: number; readonly y: number };

function hoverCardStyle(at: HoverAt): CSSProperties {
  const width = 300;
  const viewportWidth = typeof window === "undefined" ? 1200 : window.innerWidth;
  const viewportHeight = typeof window === "undefined" ? 800 : window.innerHeight;
  return {
    left: Math.max(12, Math.min(at.x + 16, viewportWidth - width - 12)),
    top: Math.max(12, Math.min(at.y + 16, viewportHeight - 260)),
    width,
  };
}

/* ── Day: runs side by side ────────────────────────────────────────────── */

export type AgentsDayGrouping = "concurrent" | "repo";

type DayColumn = {
  readonly key: string;
  readonly runs: readonly PlacedRun[];
  readonly lanes: number;
  readonly minutes: number;
  readonly commits: number;
};

/**
 * Brings `offset` (from the top of the day grid) near the top of whatever
 * scrolls it: the grid itself in a short window, the page when the day is
 * taller than the window.
 */
function scrollToDayMinute(grid: HTMLElement, offset: number) {
  let parent: HTMLElement | null = grid;
  while (parent) {
    const { overflowY } = getComputedStyle(parent);
    if (/(auto|scroll)/.test(overflowY) && parent.scrollHeight > parent.clientHeight + 1) break;
    parent = parent.parentElement;
  }
  const scroller = parent ?? (document.scrollingElement as HTMLElement | null);
  if (!scroller) return;
  const scrollerTop = scroller === document.scrollingElement ? 0 : scroller.getBoundingClientRect().top;
  const gridTop = scroller === grid ? scrollerTop - grid.scrollTop : grid.getBoundingClientRect().top;
  scroller.scrollTop = Math.max(0, scroller.scrollTop + gridTop - scrollerTop + offset);
}

export function AgentsDayColumns({ day, runs, commitsByRepo, grouping, onGroupingChange, selectedRunId, onSelectRun, scrollToMinute, startOfDayMinutes, language, t }: {
  readonly day: string;
  readonly runs: readonly PlacedRun[];
  readonly commitsByRepo: ReadonlyMap<string, number>;
  readonly grouping: AgentsDayGrouping;
  readonly onGroupingChange: (grouping: AgentsDayGrouping) => void;
  readonly selectedRunId: string | null;
  readonly onSelectRun: (runId: string | null) => void;
  /** Logical minute to bring into view once, when the day opens from the week. */
  readonly scrollToMinute?: number | null;
  readonly startOfDayMinutes: number;
  readonly language: DisplayLanguage;
  readonly t: T;
}) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [overflowing, setOverflowing] = useState(false);
  const scrolled = useRef(false);
  const { first, last } = visibleHours(runs);
  const hours = Array.from({ length: last - first }, (_, index) => first + index);
  const y = (minute: number) => ((minute - first * 60) / 60) * DAY_HOUR_PX;
  const h = (start: number, end: number) => ((end - start) / 60) * DAY_HOUR_PX;

  const columns = useMemo<DayColumn[]>(() => {
    if (grouping === "concurrent") {
      const lanes = Math.max(1, ...runs.map((run) => run.lane + 1));
      return Array.from({ length: lanes }, (_, lane) => ({
        key: String(lane),
        runs: runs.filter((run) => run.lane === lane).map((run) => ({ ...run, lane: 0, lanes: 1 })),
        lanes: 1,
        minutes: 0,
        commits: 0,
      }));
    }
    const repos = new Map<string, PlacedRun[]>();
    for (const run of runs) repos.set(run.repo, [...(repos.get(run.repo) ?? []), run]);
    return [...repos.entries()].map(([repo, repoRuns]) => {
      const placed = placeWithin(repoRuns);
      return {
        key: repo,
        runs: placed,
        lanes: Math.max(1, ...placed.map((run) => run.lanes)),
        minutes: repoRuns.reduce((sum, run) => sum + runWorkMinutes(run), 0),
        commits: commitsByRepo.get(repo) ?? 0,
      };
    }).sort((a, b) => b.minutes - a.minutes || a.key.localeCompare(b.key));
  }, [commitsByRepo, grouping, runs]);

  const highlighted = runs.find((run) => run.id === (hoveredId ?? selectedRunId)) ?? null;
  const tools = [...new Set(runs.map((run) => run.provider))];

  const measure = (element: HTMLDivElement | null) => {
    if (!element) return;
    setOverflowing(element.scrollWidth - element.clientWidth - element.scrollLeft > 4);
    if (!scrolled.current && scrollToMinute != null) {
      scrolled.current = true;
      scrollToDayMinute(element, y(scrollToMinute) - 48);
    }
  };

  return (
    <section className={"agents-view agents-view--" + grouping} aria-label={t("agentsView.dayAria")}
      onKeyDown={(event) => { if (event.key === "Escape") onSelectRun(null); }}>
      <div className="flow-chart-head">
        <div className="flow-chart-head__actions">
          <div className="flow-chart-head__controls">
            <div className="seg flow-color-mode-control" role="group" aria-label={t("agentsView.columnsAria")}>
              {(["concurrent", "repo"] as const).map((id) => (
                <button key={id} type="button" aria-pressed={grouping === id} className={grouping === id ? "on" : undefined}
                  onClick={() => onGroupingChange(id)}>
                  {t(id === "concurrent" ? "agentsView.columnsConcurrent" : "agentsView.columnsRepo")}
                </button>
              ))}
            </div>
          </div>
          <div className="flow-chart-legend" aria-label={t("agentsView.dayAria")}>
            {tools.map((provider) => (
              <span key={provider} className="flow-chart-legend__group">
                <span className="flow-chart-legend__parent">{agentToolName(provider)}</span>
                <span className="flow-chart-legend__categories"><span className="flow-chart-legend__dot" style={{ background: agentToolColor(provider) }} /></span>
              </span>
            ))}
            <span className="agents-view__key">
              <span className="agents-view__key-item"><span className="agents-view__key-rail" />{t("agentsView.legendWork")}</span>
              <span className="agents-view__key-item"><span className="agents-view__key-rail agents-view__key-rail--gap" />{t("agentsView.legendWait")}</span>
            </span>
          </div>
        </div>
      </div>
      <div className={"agents-view__frame" + (overflowing ? " agents-view__frame--more" : "")}>
        <div className="agents-view__scroller" ref={measure} onScroll={(event) => measure(event.currentTarget)}
          onClick={(event) => { if ((event.target as HTMLElement).classList.contains("agents-view__col")) onSelectRun(null); }}>
          <div className="agents-view__table" style={{ "--agents-hour-px": DAY_HOUR_PX + "px" } as CSSProperties}>
            {grouping === "repo" ? (
              <div className="agents-view__head-row">
                <div className="agents-view__corner" />
                {columns.map((column) => (
                  <div key={column.key} className="agents-view__col-head" style={columnStyle(column)}>
                    <span className="agents-view__col-name">
                      <span className="agents-view__dot" style={{ background: agentsRepoColor(column.key) }} />
                      <span className="agents-view__col-label" title={repoName(column.key, t)}>{repoName(column.key, t)}</span>
                    </span>
                    <span className="agents-view__col-meta">
                      {formatAgentMinutes(column.minutes, language)}
                      {column.commits ? " · " + t("agentsView.commits") + " " + column.commits : ""}
                    </span>
                  </div>
                ))}
              </div>
            ) : null}
            <div className="agents-view__body" style={{ height: hours.length * DAY_HOUR_PX }}>
              <div className="agents-view__axis" aria-hidden="true">
                {hours.map((hour, index) => (
                  <span key={hour} className="agents-view__hour" style={{ top: index * DAY_HOUR_PX }}>{hourLabel(hour, startOfDayMinutes, language)}</span>
                ))}
              </div>
              {columns.map((column) => (
                <div key={column.key} className="agents-view__col" style={columnStyle(column)}>
                  {column.runs.map((run) => (
                    <AgentsRunBlock key={run.id} run={run} day={day} grouping={grouping} top={y(run.start)} height={h(run.start, run.end)}
                      selected={selectedRunId === run.id} startOfDayMinutes={startOfDayMinutes} language={language} t={t}
                      onSelect={() => onSelectRun(selectedRunId === run.id ? null : run.id)}
                      onHover={(hovering) => setHoveredId((current) => hovering ? run.id : current === run.id ? null : current)} />
                  ))}
                </div>
              ))}
              {highlighted ? (
                <div className={"agents-view__band" + (highlighted.id === selectedRunId ? "" : " agents-view__band--hover")} aria-hidden="true"
                  style={{ top: y(highlighted.start), height: h(highlighted.start, highlighted.end) }} />
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function columnStyle(column: DayColumn): CSSProperties {
  return { flex: column.lanes + " 1 0", minWidth: Math.max(76, column.lanes * 52) };
}

function placeWithin(runs: readonly PlacedRun[]): PlacedRun[] {
  const sorted = runs.slice().sort((a, b) => a.start - b.start || b.end - a.end);
  const out: PlacedRun[] = [];
  const laneEnds: number[] = [];
  let clusterEnd = -Infinity;
  let cluster: { run: PlacedRun; lane: number }[] = [];
  const flush = () => {
    const lanes = Math.max(1, ...cluster.map((item) => item.lane + 1));
    for (const item of cluster) out.push({ ...item.run, lane: item.lane, lanes });
    cluster = [];
    laneEnds.length = 0;
  };
  for (const run of sorted) {
    if (run.start >= clusterEnd && cluster.length > 0) flush();
    let lane = laneEnds.findIndex((end) => end <= run.start);
    if (lane < 0) lane = laneEnds.length;
    laneEnds[lane] = run.end;
    clusterEnd = cluster.length === 0 ? run.end : Math.max(clusterEnd, run.end);
    cluster.push({ run, lane });
  }
  if (cluster.length > 0) flush();
  return out;
}

type RunStyle = CSSProperties & { "--agents-tone": string };

function AgentsRunBlock({ run, day, grouping, top, height, selected, startOfDayMinutes, language, t, onSelect, onHover }: {
  readonly run: PlacedRun;
  readonly day: string;
  readonly grouping: AgentsDayGrouping;
  readonly top: number;
  readonly height: number;
  readonly selected: boolean;
  readonly startOfDayMinutes: number;
  readonly language: DisplayLanguage;
  readonly t: T;
  readonly onSelect: () => void;
  readonly onHover: (hovering: boolean) => void;
}) {
  const size = height < 14 ? "sliver" : height < 40 ? "short" : height < 64 ? "medium" : "tall";
  const lane = 100 / run.lanes;
  const length = formatAgentMinutes(run.end - run.start, language);
  const start = compactClock(run.start, startOfDayMinutes);
  // A repository column already names the repository, so its blocks lead with the time.
  const name = grouping === "repo" ? start : repoName(run.repo, t);
  const style: RunStyle = {
    "--agents-tone": agentToolColor(run.provider),
    top: top + 1,
    height: Math.max(6, height - 2),
    left: "calc(" + lane * run.lane + "% + 4px)",
    width: "calc(" + lane + "% - 8px)",
  };
  return (
    <button type="button" className={"agents-view__run agents-view__run--" + size + (selected ? " is-selected" : "")} style={style}
      aria-pressed={selected}
      aria-label={t("agentsView.runAria", { tool: run.tool, repo: repoName(run.repo, t), range: clockRange(day, run.start, run.end, language, startOfDayMinutes), duration: length })
        + (run.runCount > 1 ? ", " + t("agentsView.runCount", { count: run.runCount }) : "")}
      onClick={onSelect} onPointerEnter={() => onHover(true)} onPointerLeave={() => onHover(false)} onFocus={() => onHover(true)} onBlur={() => onHover(false)}>
      <span className="agents-view__rail" aria-hidden="true">
        {run.work.map(([a, b]) => (
          <span key={a} style={{ top: ((a - run.start) / (run.end - run.start)) * 100 + "%", height: ((b - a) / (run.end - run.start)) * 100 + "%" }} />
        ))}
      </span>
      <span className="agents-view__run-title" aria-hidden="true">
        <span className="agents-view__wide">
          <span className="agents-view__tool"><AgentToolLabel label={run.tool} /></span>
          <span className="agents-view__run-name">{name}</span>
          {size === "short" ? <span className="agents-view__run-length">{length}</span> : null}
        </span>
        <span className="agents-view__narrow">
          {grouping === "concurrent" ? <span className="agents-view__dot" style={{ background: agentsRepoColor(run.repo) }} /> : null}
          {start}
        </span>
      </span>
      {size === "medium" || size === "tall" ? (
        <span className="agents-view__run-meta" aria-hidden="true">
          {grouping === "repo" ? length : compactClock(run.start, startOfDayMinutes) + "–" + compactClock(run.end, startOfDayMinutes)}
        </span>
      ) : null}
      {size === "tall" && grouping === "concurrent" ? <span className="agents-view__run-meta" aria-hidden="true">{length}</span> : null}
      {size === "tall" && run.runCount > 1 ? <span className="agents-view__run-meta agents-view__run-count" aria-hidden="true">{t("agentsView.runCount", { count: run.runCount })}</span> : null}
    </button>
  );
}

/* ── Week: half-hour chart ─────────────────────────────────────────────── */

export type AgentsWeekColor = "all" | "tool" | "repo";
export type AgentsWeekPin = { readonly day: string; readonly start: number };
export type AgentsWeekDay = { readonly day: string; readonly runs: readonly PlacedRun[] };

export function AgentsWeekChart({ days, color, onColorChange, pinned, onPin, onOpenDay, todayDay, startOfDayMinutes, language, t }: {
  readonly days: readonly AgentsWeekDay[];
  readonly color: AgentsWeekColor;
  readonly onColorChange: (color: AgentsWeekColor) => void;
  readonly pinned: AgentsWeekPin | null;
  readonly onPin: (pin: AgentsWeekPin | null) => void;
  readonly onOpenDay: (day: string) => void;
  readonly todayDay: string;
  readonly startOfDayMinutes: number;
  readonly language: DisplayLanguage;
  readonly t: T;
}) {
  const [hover, setHover] = useState<{ row: number; index: number; at: HoverAt } | null>(null);
  const allRuns = days.flatMap((entry) => entry.runs);
  const { first, last } = visibleHours(allRuns);
  const hours = Array.from({ length: last - first }, (_, index) => first + index);
  const firstSlot = (first * 60) / WEEK_SLOT_MINUTES;
  const lastSlot = (last * 60) / WEEK_SLOT_MINUTES;
  const slots = useMemo(() => days.map((entry) => buildWeekSlots(entry.runs).slice(firstSlot, lastSlot)), [days, firstSlot, lastSlot]);
  const maxAverage = Math.max(0.01, ...slots.flat().map((slot) => slot.average));
  const repoTotals = new Map<string, number>();
  for (const row of slots) for (const slot of row) for (const [repo, minutes] of slot.byRepo) repoTotals.set(repo, (repoTotals.get(repo) ?? 0) + minutes);
  const topRepos = [...repoTotals.entries()].sort((a, b) => b[1] - a[1]).slice(0, WEEK_REPO_COLORS).map(([repo]) => repo);
  const tools = [...new Set(allRuns.map((run) => run.provider))];
  const other = t("agentsView.other");

  const segments = (slot: AgentsWeekSlot): { key: string; minutes: number; fill: string }[] => {
    if (color === "tool") return [...slot.byTool.entries()].map(([provider, minutes]) => ({ key: provider, minutes, fill: "color-mix(in srgb, " + agentToolColor(provider) + " 70%, var(--surface))" }));
    if (color === "repo") {
      let rest = 0;
      const known: { key: string; minutes: number; fill: string }[] = [];
      for (const [repo, minutes] of slot.byRepo) {
        if (topRepos.includes(repo)) known.push({ key: repo, minutes, fill: "color-mix(in srgb, " + agentsRepoColor(repo) + " 70%, var(--surface))" });
        else rest += minutes;
      }
      known.sort((a, b) => topRepos.indexOf(a.key) - topRepos.indexOf(b.key));
      return rest > 0 ? [...known, { key: "\u0000other", minutes: rest, fill: OTHER_COLOR }] : known;
    }
    return [{ key: "all", minutes: slot.average * WEEK_SLOT_MINUTES, fill: NEUTRAL_WORK_COLOR }];
  };

  const hoveredEntry = hover ? days[hover.row] : undefined;
  const hoveredSlot = hover ? slots[hover.row]?.[hover.index] : undefined;
  const hovered = hoveredEntry && hoveredSlot
    ? { entry: hoveredEntry, slot: hoveredSlot, runs: runsInSlot(hoveredEntry.runs, hoveredSlot.start) }
    : null;

  return (
    <section className="agents-view agents-view--week" aria-label={t("agentsView.weekAria")}>
      <div className="flow-chart-head">
        <div className="flow-chart-head__actions">
          <div className="flow-chart-head__controls">
            <div className="seg flow-color-mode-control" role="group" aria-label={t("agentsView.colorAria")}>
              {(["all", "tool", "repo"] as const).map((id) => (
                <button key={id} type="button" aria-pressed={color === id} className={color === id ? "on" : undefined} onClick={() => onColorChange(id)}>
                  {t(id === "all" ? "agentsView.colorAll" : id === "tool" ? "agentsView.colorTool" : "agentsView.colorRepo")}
                </button>
              ))}
            </div>
          </div>
          <div className="flow-chart-legend agents-view__week-legend">
            {color === "all" ? (
              <span className="agents-view__key">{t("agentsView.heightNote", { value: String(Math.round(maxAverage * 10) / 10) })}</span>
            ) : color === "tool" ? tools.map((provider) => (
              <span key={provider} className="flow-chart-legend__group">
                <span className="flow-chart-legend__parent">{agentToolName(provider)}</span>
                <span className="flow-chart-legend__categories"><span className="flow-chart-legend__dot" style={{ background: agentToolColor(provider) }} /></span>
              </span>
            )) : [...topRepos, ...(repoTotals.size > topRepos.length ? ["\u0000other"] : [])].map((repo) => (
              <span key={repo} className="flow-chart-legend__group">
                <span className="flow-chart-legend__parent">{repo === "\u0000other" ? other : repoName(repo, t)}</span>
                <span className="flow-chart-legend__categories"><span className="flow-chart-legend__dot" style={{ background: repo === "\u0000other" ? OTHER_COLOR : agentsRepoColor(repo) }} /></span>
              </span>
            ))}
          </div>
        </div>
      </div>
      <div className="agents-view__frame">
        <div className="agents-view__scroller agents-week">
          <div className="agents-week__grid" style={{ "--agents-week-hours": hours.length, "--agents-week-slots": lastSlot - firstSlot } as CSSProperties}>
            <span />
            <div className="agents-week__hours" aria-hidden="true">
              {hours.map((hour) => <span key={hour}>{Math.floor(clockMinute(hour * 60, startOfDayMinutes) / 60)}</span>)}
            </div>
            {days.map((entry, row) => {
              const empty = entry.runs.length === 0;
              const working = slots[row]!.reduce((sum, slot) => sum + slot.average * WEEK_SLOT_MINUTES, 0);
              const peak = Math.max(0, ...slots[row]!.map((slot) => slot.peak));
              const date = weekdayLabel(entry.day, language) + " " + Number(entry.day.slice(8));
              return (
                <div key={entry.day} className={"agents-week__row" + (entry.day === todayDay ? " is-today" : "") + (empty ? " is-empty" : "")}>
                  <button type="button" className="agents-week__day" disabled={entry.day > todayDay} onClick={() => onOpenDay(entry.day)}
                    aria-label={t("agentsView.openDay", { date })}>
                    <span className="agents-week__day-name"><strong>{weekdayLabel(entry.day, language)}</strong><small>{Number(entry.day.slice(8))}</small></span>
                    <span className="agents-week__day-meta">{empty ? t("agentsView.noRuns") : formatAgentMinutes(dayWorkingMinutes(entry.runs), language)}</span>
                    {empty ? null : <span className="agents-week__day-peak">×{peak}</span>}
                    <span className="sr-only">{empty ? "" : formatAgentMinutes(working, language)}</span>
                  </button>
                  <div className="agents-week__cells">
                    {slots[row]!.map((slot, index) => {
                      const isPinned = pinned?.day === entry.day && pinned.start === slot.start;
                      const label = date + " " + clockRange(entry.day, slot.start, slot.start + WEEK_SLOT_MINUTES, language, startOfDayMinutes)
                        + " · " + t("agentsView.slotSummary", { peak: slot.peak, average: slot.average.toFixed(1) });
                      return (
                        <button key={slot.start} type="button" className={"agents-week__cell" + (isPinned ? " is-pinned" : "")}
                          disabled={slot.peak === 0} aria-pressed={isPinned} aria-label={label}
                          onClick={() => onPin(isPinned ? null : { day: entry.day, start: slot.start })}
                          onPointerEnter={(event: ReactPointerEvent) => setHover({ row, index, at: { x: event.clientX, y: event.clientY } })}
                          onPointerMove={(event: ReactPointerEvent) => setHover({ row, index, at: { x: event.clientX, y: event.clientY } })}
                          onPointerLeave={() => setHover(null)}>
                          {slot.average > 0 ? (
                            <span className="agents-week__stack" style={{ height: Math.max(6, (slot.average / maxAverage) * 100) + "%" }}>
                              {segments(slot).map((segment) => segment.minutes > 0 ? <span key={segment.key} style={{ flexGrow: segment.minutes, background: segment.fill }} /> : null)}
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      {hover && hovered ? (
        <div className="focus-drift-hover-card agents-view__hovercard" style={hoverCardStyle(hover.at)} role="tooltip">
          <div className="focus-drift-hover-card__head">
            <div className="focus-drift-hover-card__when">
              <strong>{weekdayLabel(hovered.entry.day, language)} {Number(hovered.entry.day.slice(8))} · {clockRange(hovered.entry.day, hovered.slot.start, hovered.slot.start + WEEK_SLOT_MINUTES, language, startOfDayMinutes)}</strong>
            </div>
            <span className="focus-drift-hover-card__tracked">{t("agentsView.slotPeak", { count: hovered.slot.peak })}</span>
          </div>
          <p className="agents-view__hover-sub">{t(hovered.runs.length === 1 ? "agentsView.slotHoverOne" : "agentsView.slotHover", { average: hovered.slot.average.toFixed(1), count: hovered.runs.length })}</p>
          <AgentsRunRows runs={hovered.runs} day={hovered.entry.day} limit={4} startOfDayMinutes={startOfDayMinutes} language={language} t={t} />
        </div>
      ) : null}
    </section>
  );
}

function dayWorkingMinutes(runs: readonly AgentRun[]): number {
  const spans = runs.flatMap((run) => run.work).slice().sort((a, b) => a[0] - b[0]);
  let total = 0;
  let end = -Infinity;
  for (const [a, b] of spans) {
    if (b <= end) continue;
    total += b - Math.max(a, end);
    end = b;
  }
  return total;
}

export function AgentsRunRows({ runs, day, limit, onOpen, startOfDayMinutes, language, t }: {
  readonly runs: readonly AgentRun[];
  readonly day: string;
  readonly limit: number;
  readonly onOpen?: (run: AgentRun) => void;
  readonly startOfDayMinutes: number;
  readonly language: DisplayLanguage;
  readonly t: T;
}) {
  void day;
  return (
    <ul className="agents-view__rows">
      {runs.slice(0, limit).map((run) => {
        const body = (
          <>
            <span className="agents-view__dot" style={{ background: agentToolColor(run.provider) }} title={run.tool} />
            <span className="agents-view__rows-repo">{repoName(run.repo, t)}</span>
            <span className="agents-view__rows-time">{compactClock(run.start, startOfDayMinutes)}–{compactClock(run.end, startOfDayMinutes)}</span>
            <span className="agents-view__rows-time">{formatAgentMinutes(run.end - run.start, language)}</span>
          </>
        );
        return (
          <li key={run.id}>
            {onOpen ? <button type="button" className="agents-view__rows-row" onClick={() => onOpen(run)}>{body}</button> : <span className="agents-view__rows-row">{body}</span>}
          </li>
        );
      })}
      {runs.length > limit ? <li className="agents-view__rows-more">{t("agentsView.more", { count: runs.length - limit })}</li> : null}
    </ul>
  );
}

/* ── Breakdown ─────────────────────────────────────────────────────────── */

type BarEntry = { readonly key: string; readonly label: string; readonly color: string; readonly totalSeconds: number; readonly ratio: number };

function AgentsBar({ title, entries, language }: { readonly title: string; readonly entries: readonly BarEntry[]; readonly language: DisplayLanguage }) {
  const total = entries.reduce((sum, entry) => sum + entry.totalSeconds, 0);
  return (
    <CompactClassificationBar<BarEntry>
      title={title}
      ariaLabel={title}
      entries={[...entries]}
      totalSeconds={total}
      getKey={(entry) => entry.key}
      getLabel={(entry) => entry.label}
      getColor={(entry) => entry.color}
      getDotClassName={() => ""}
      getAppBreakdown={() => []}
      appIcons={{}}
      visibleLimit={5}
      language={language}
      hoverCard={false}
    />
  );
}

function barEntries(items: readonly { key: string; label: string; color: string; minutes: number }[]): BarEntry[] {
  const total = items.reduce((sum, item) => sum + item.minutes, 0);
  return items.filter((item) => item.minutes > 0).map((item) => ({
    key: item.key, label: item.label, color: item.color, totalSeconds: Math.round(item.minutes * 60), ratio: total > 0 ? item.minutes / total : 0,
  }));
}

export function AgentsBreakdown({ summary, period, weekDays, peakWhen, language, t }: {
  readonly summary: AgentsSummary;
  readonly period: "Today" | "Week";
  readonly weekDays: readonly AgentsWeekDay[];
  readonly peakWhen: string;
  readonly language: DisplayLanguage;
  readonly t: T;
}) {
  if (summary.runCount === 0) {
    return (
      <div className="dashboard-breakdown-empty" role="status">
        <span className="dashboard-breakdown-empty__marker" aria-hidden="true">—</span>
        <div>
          <strong>{t("agentsView.railEmptyTitle")}</strong>
          <p>{t("agentsView.railEmptyText")}</p>
        </div>
      </div>
    );
  }
  const idle = Math.max(0, summary.openMinutes - summary.workingMinutes);
  return (
    <>
      <AgentsBar title={t("agentsView.openTime")} language={language} entries={barEntries([
        { key: "working", label: t("agentsView.working"), color: NEUTRAL_WORK_COLOR, minutes: summary.workingMinutes },
        { key: "waiting", label: t("agentsView.allWaiting"), color: NEUTRAL_WAIT_COLOR, minutes: idle },
      ])} />
      {period === "Week" ? <AgentsWeekBars days={weekDays} language={language} t={t} /> : null}
      <AgentsBar title={t("agentsView.byTool")} language={language} entries={barEntries(summary.byTool.map((entry) => ({
        key: entry.provider, label: agentToolName(entry.provider), color: agentToolColor(entry.provider), minutes: entry.minutes,
      })))} />
      <div className="kpi-row kpi-row--insights insight-summary">
        <MetricTile label={t("agentsView.prompts")} value={t("agentsView.promptsValue", { count: summary.prompts })}
          detail={t("agentsView.promptsDetail", { duration: formatAgentMinutes(summary.agentMinutes / Math.max(1, summary.prompts), language) })} />
        <MetricTile label={t("agentsView.nextPrompt")} value={formatAgentMinutes(summary.medianWaitMinutes, language)} detail={t("agentsView.nextPromptDetail")} />
        <MetricTile label={t("agentsView.atOnce")} value={t("agentsView.atOnceValue", { value: summary.averageAtOnce.toFixed(1) })}
          detail={t("agentsView.atOnceDetail", { count: summary.peak, when: peakWhen })} />
        <MetricTile label={t("agentsView.commits")} value={String(summary.commits)} detail={t(summary.commitRepos === 1 ? "agentsView.commitsDetailOne" : "agentsView.commitsDetail", { count: summary.commitRepos })} />
      </div>
      <AgentsBar title={t("agentsView.byRepo")} language={language} entries={barEntries(summary.byRepo.map((entry) => ({
        key: entry.key || "\u0000none", label: repoName(entry.key, t), color: agentsRepoColor(entry.key), minutes: entry.minutes,
      })))} />
    </>
  );
}

function AgentsWeekBars({ days, language, t }: { readonly days: readonly AgentsWeekDay[]; readonly language: DisplayLanguage; readonly t: T }) {
  const totals = days.map((entry) => dayWorkingMinutes(entry.runs));
  const max = Math.max(1, ...totals);
  const step = [60, 120, 180, 240, 360, 480].find((candidate) => max / candidate <= 3) ?? 480;
  const top = Math.ceil(max / step) * step;
  return (
    <section className="week-v2-side-card week-v2-side-card--weekly-breakdown" aria-label={t("agentsView.byDay")}>
      <span className="label-mono">{t("agentsView.byDay")}</span>
      <div className="wt-plot">
        <div className="wt-grid">
          {Array.from({ length: top / step }, (_, index) => (index + 1) * step).map((value) => (
            <div className="wt-gridline" style={{ top: (100 - (value / top) * 100).toFixed(2) + "%" }} key={value}>
              <span className="wt-gridlabel">{value / 60}h</span>
            </div>
          ))}
        </div>
        <div className="wt-cols">
          {days.map((entry, index) => {
            const total = totals[index]!;
            const agentTotal = entry.runs.reduce((sum, run) => sum + runWorkMinutes(run), 0);
            const byTool = new Map<string, number>();
            for (const run of entry.runs) byTool.set(run.provider, (byTool.get(run.provider) ?? 0) + runWorkMinutes(run));
            return (
              <div className={"wt-col" + (total === 0 ? " wt-col--off" : "")} key={entry.day}>
                <div className="wt-bars-zone">
                  {total === 0 ? null : (
                    <div className="wt-bar" style={{ height: ((total / top) * 100).toFixed(2) + "%" }} title={formatAgentMinutes(total, language)}>
                      {[...byTool.entries()].map(([provider, minutes]) => (
                        <div className="wt-seg" key={provider} style={{ height: ((minutes / Math.max(1, agentTotal)) * 100).toFixed(2) + "%", background: agentToolColor(provider) }} />
                      ))}
                    </div>
                  )}
                </div>
                <div className="wt-daylabel">{weekdayLabel(entry.day, language)}</div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function SelectionHead({ title, onClose, t, icon }: { readonly title: string; readonly onClose: () => void; readonly t: T; readonly icon?: string }) {
  return (
    <div className="agents-view__detail-head">
      {icon ? <span className="agents-view__tool"><AgentToolLabel label={icon} /></span> : null}
      <span className="agents-view__detail-title">{title}</span>
      <button type="button" className="agents-view__close" aria-label={t("agentsView.clearSelection")} onClick={onClose}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" /></svg>
      </button>
    </div>
  );
}

export function AgentsRunDetail({ run, day, onClose, startOfDayMinutes, language, t }: {
  readonly run: AgentRun;
  readonly day: string;
  readonly onClose: () => void;
  readonly startOfDayMinutes: number;
  readonly language: DisplayLanguage;
  readonly t: T;
}) {
  const work = runWorkMinutes(run);
  const wait = Math.max(0, run.end - run.start - work);
  return (
    <div className="agents-view__detail">
      <SelectionHead title={repoName(run.repo, t)} icon={run.tool} onClose={onClose} t={t} />
      <p className="agents-view__detail-meta">{run.tool} · {clockRange(day, run.start, run.end, language, startOfDayMinutes)}</p>
      <p className="agents-view__detail-meta">
        {t(run.prompts === 1 ? "agentsView.runPromptsOne" : "agentsView.runPrompts", { count: run.prompts })}{run.runCount > 1 ? " · " + t("agentsView.runCount", { count: run.runCount }) : ""}
      </p>
      <AgentsBar title={t("agentsView.thisRun")} language={language} entries={barEntries([
        { key: "working", label: t("agentsView.legendWork"), color: NEUTRAL_WORK_COLOR, minutes: work },
        { key: "waiting", label: t("agentsView.legendWait"), color: NEUTRAL_WAIT_COLOR, minutes: wait },
      ])} />
    </div>
  );
}

export function AgentsSlotDetail({ entry, start, onClose, onOpenDay, onOpenRun, startOfDayMinutes, language, t }: {
  readonly entry: AgentsWeekDay;
  readonly start: number;
  readonly onClose: () => void;
  readonly onOpenDay: () => void;
  readonly onOpenRun: (run: AgentRun) => void;
  readonly startOfDayMinutes: number;
  readonly language: DisplayLanguage;
  readonly t: T;
}) {
  const slot = buildWeekSlots(entry.runs).find((item) => item.start === start);
  const runs = runsInSlot(entry.runs, start);
  return (
    <div className="agents-view__detail">
      <SelectionHead title={weekdayLabel(entry.day, language) + " " + Number(entry.day.slice(8)) + " · " + clockRange(entry.day, start, start + WEEK_SLOT_MINUTES, language, startOfDayMinutes)} onClose={onClose} t={t} />
      {slot ? <p className="agents-view__detail-meta">{t("agentsView.slotSummary", { peak: slot.peak, average: slot.average.toFixed(1) })}</p> : null}
      <AgentsRunRows runs={runs} day={entry.day} limit={8} onOpen={onOpenRun} startOfDayMinutes={startOfDayMinutes} language={language} t={t} />
      <div><button type="button" className="app-btn app-btn--secondary" onClick={onOpenDay}>{t("agentsView.openThisDay")}</button></div>
    </div>
  );
}

export function AgentsEmptyState({ period, onConnectSsh, t }: { readonly period: "Today" | "Week"; readonly onConnectSsh: () => void; readonly t: T }) {
  return (
    <section className="agents-view agents-view--empty" aria-label={t(period === "Week" ? "agentsView.emptyWeek" : "agentsView.emptyDay")}>
      <div className="agents-view__frame">
        <div className="agents-view__scroller agents-view__empty">
          <div className="agents-view__empty-body">
            <strong className="agents-view__empty-title">{t(period === "Week" ? "agentsView.emptyWeek" : "agentsView.emptyDay")}</strong>
            <p className="agents-view__empty-text">{t("agentsView.emptyText")}</p>
            <div className="agents-view__empty-actions">
              <button type="button" className="app-btn app-btn--secondary" onClick={onConnectSsh}>{t("agentsView.emptySsh")}</button>
              <span className="agents-view__empty-hint">{t("agentsView.emptySshHint")}</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

