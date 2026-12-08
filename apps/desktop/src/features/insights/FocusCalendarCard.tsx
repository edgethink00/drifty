import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FocusEvent, type KeyboardEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { shiftIsoDate, type ActivitySegment, type ClassificationOptions } from "@drifty/domain";
import type { CompactHistoryLoad, CompactHistoryRange } from "../dashboard/compactHistoryCache";
import { formatLocalizedCompactDurationFromSeconds, getLogicalDayRange, localeForDisplayLanguage } from "../../lib/formatting";
import { mergeActivitySegments } from "../../lib/activitySegments";
import { useLocalization } from "../localization/LocalizationContext";
import { buildFocusCalendar, focusCalendarWindow, type FocusCalendarDay, type FocusCalendarVariant } from "./focusCalendar";
import { isAdditionalDisplayLanguage } from "../localization/supplementalCopy";

/** Primer/GitHub hover delay: wait before the first tip, then follow adjacent cells immediately. */
export const FOCUS_CALENDAR_TOOLTIP_DELAY_MS = 400;

const CALENDAR_TOOLTIP_VIEWPORT_PADDING = 12;

/** Keep a cell-anchored tip inside the window and slide the caret back to the square. */
export function alignCalendarTooltip(anchorX: number, width: number, viewportWidth: number, padding = CALENDAR_TOOLTIP_VIEWPORT_PADDING) {
  const half = Math.max(width / 2, 0);
  const minCenter = padding + half;
  const maxCenter = viewportWidth - padding - half;
  const left = width >= viewportWidth - padding * 2
    ? viewportWidth / 2
    : Math.min(Math.max(anchorX, minCenter), Math.max(minCenter, maxCenter));
  const maxShift = Math.max(half - 10, 0);
  return {
    left,
    caretShift: Math.max(-maxShift, Math.min(maxShift, anchorX - left)),
  };
}

type CalendarTooltip = {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly placement: "above" | "below";
};

export type FocusCalendarCardProps = {
  readonly endDay: string;
  readonly endDayIsInProgress?: boolean;
  readonly startOfDayMinutes: number;
  readonly recentSegments: ActivitySegment[];
  readonly liveSegments?: ActivitySegment[];
  readonly classificationOptions: ClassificationOptions;
  readonly loadHistory: (range: CompactHistoryRange) => Promise<CompactHistoryLoad>;
  readonly variant?: FocusCalendarVariant;
};

export function FocusCalendarCard({ endDay, endDayIsInProgress = false, startOfDayMinutes, recentSegments, liveSegments, classificationOptions, loadHistory, variant: suppliedVariant }: FocusCalendarCardProps) {
  const { effectiveLanguage, t } = useLocalization();
  // Five months is the selected default; explicit parameters retain review alternatives.
  const requested = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("focusCalendar");
  const variant: FocusCalendarVariant = suppliedVariant ?? (requested === "year" || requested === "half-compact" || requested === "quarter" ? requested : "half");
  const year = endDay.slice(0, 4);
  const { startDay, gridEndDay } = focusCalendarWindow(endDay, variant);
  const range = useMemo(() => getLogicalDayRange(startDay, endDay, startOfDayMinutes), [startDay, endDay, startOfDayMinutes]);
  const key = `${range.start}:${range.end}`;
  const [history, setHistory] = useState<{ key: string; segments: ActivitySegment[]; revision?: number } | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [selectedDay, setSelectedDay] = useState(endDay);
  const grid = useRef<HTMLDivElement>(null);
  const shell = useRef<HTMLDivElement>(null);
  const tooltipTimer = useRef<number | null>(null);
  const tooltipOpen = useRef(false);
  const pendingTooltip = useRef<CalendarTooltip | null>(null);
  const [tooltip, setTooltip] = useState<CalendarTooltip | null>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let cancelled = false;
    setFailedKey(null);
    void loadHistory(range).then(result => {
      if (!cancelled) setHistory({ key, segments: result.materialized.segments, revision: result.revision });
    }).catch(() => { if (!cancelled) setFailedKey(key); });
    return () => { cancelled = true; };
  }, [key, range, loadHistory, retry]);
  useEffect(() => () => {
    if (tooltipTimer.current) window.clearTimeout(tooltipTimer.current);
  }, []);
  useEffect(() => {
    if (history?.key === key) return;
    if (tooltipTimer.current != null) window.clearTimeout(tooltipTimer.current);
    tooltipTimer.current = null;
    pendingTooltip.current = null;
    tooltipOpen.current = false;
    setTooltip(null);
  }, [history?.key, key]);
  useLayoutEffect(() => {
    const node = tooltipRef.current;
    if (!tooltip || !node) return;
    const aligned = alignCalendarTooltip(tooltip.x, node.offsetWidth, window.innerWidth);
    node.style.left = `${aligned.left}px`;
    node.style.setProperty("--caret-shift", `${aligned.caretShift}px`);
  }, [tooltip]);
  const ready = history?.key === key;
  const calibrationEndDay = endDayIsInProgress ? shiftIsoDate(endDay, -1) : endDay;
  // Versioned reads only take newer live rows; older reads take the Insights
  // copy. Depend on the one in use so an Insights range switch keeps the days.
  const overlaySource = history?.revision === undefined ? recentSegments : liveSegments;
  const days = useMemo(() => {
    if (!ready || !history) return [];
    const revision = history.revision;
    // Versioned reads already contain the authoritative history. Only newer
    // live rows can supplement it, or the old Insights copy could restore a
    // row that was edited or deleted before the calendar read.
    const overlay = revision === undefined
      ? overlaySource ?? []
      : (overlaySource ?? []).filter((segment) => (segment.revision ?? 0) > revision);
    const segments = mergeActivitySegments(history.segments, overlay);
    return buildFocusCalendar(segments, startDay, gridEndDay, classificationOptions, startOfDayMinutes, calibrationEndDay)
      .map(day => day.day > endDay ? { ...day, trackedSeconds: 0, focusSeconds: 0, level: 0 } : day);
  }, [ready, history, overlaySource, startDay, gridEndDay, endDay, calibrationEndDay, classificationOptions, startOfDayMinutes]);
  const hasRelativeBasis = days.some(day => day.day <= calibrationEndDay && day.focusSeconds > 0);
  const offset = (new Date(`${startDay}T12:00:00`).getDay() + 6) % 7;
  const columns = Math.ceil((offset + days.length) / 7);
  // Where every week does not fit the column, the oldest whole weeks are left
  // out so the grid ends on the current week with no cut cells and no
  // sideways scroll. It used to scroll to its latest weeks, which left a
  // sliver of the oldest week showing beside the weekday names.
  const [skipWeeks, setSkipWeeks] = useState(0);
  useLayoutEffect(() => {
    const node = shell.current;
    // Only a calendar that ends on the selected day can drop its oldest weeks;
    // the year view runs on into the weeks after it.
    if (!ready || !node || gridEndDay !== endDay) { setSkipWeeks(0); return; }
    const measure = () => {
      const style = getComputedStyle(node);
      const layout = node.firstElementChild instanceof HTMLElement ? getComputedStyle(node.firstElementChild) : style;
      const cell = parseFloat(layout.getPropertyValue("--cadence-cell")) || 11;
      const gap = parseFloat(layout.getPropertyValue("--cadence-gap")) || 4;
      const available = node.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
      if (available <= 0) return;
      const fit = Math.max(1, Math.floor((available - cell * 2) / (cell + gap)));
      setSkipWeeks(Math.max(0, columns - fit));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [ready, columns, key, gridEndDay, endDay]);
  const firstColumn = Math.min(skipWeeks, Math.max(0, columns - 1));
  const shownColumns = Array.from({ length: columns - firstColumn }, (_, index) => firstColumn + index);
  const firstShown = Math.max(0, firstColumn * 7 - offset);
  const lastSelectable = days.findIndex(day => day.day === endDay);
  const activeDay = days.find(day => day.day === selectedDay && day.day <= endDay) ?? days[lastSelectable];
  const locale = localeForDisplayLanguage(effectiveLanguage);
  const dayFormatter = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", weekday: "short" });
  const monthFormatter = new Intl.DateTimeFormat(locale, { month: "short" });
  const weekdayLabels = isAdditionalDisplayLanguage(effectiveLanguage)
    ? Array.from({ length: 7 }, (_, index) => index === 0 || index === 2 || index === 4
      ? new Intl.DateTimeFormat(locale, { weekday: "narrow" }).format(new Date(2024, 0, 1 + index, 12)) : "")
    : effectiveLanguage === "ko" ? ["월", "", "수", "", "금", "", ""]
      : effectiveLanguage === "es" ? ["L", "", "X", "", "V", "", ""] : ["M", "", "W", "", "F", "", ""];
  const dateLabel = (day: string) => dayFormatter.format(new Date(`${day}T12:00:00`));
  const relativeDescription = (level: number) => {
    if (level === 1) return t("trends.calendar.relativeLighter");
    if (level === 2) return t("trends.calendar.relativeTypical");
    if (level === 3) return t("trends.calendar.relativeStronger");
    return t("trends.calendar.relativeStrongest");
  };
  const description = (day: (typeof days)[number]) => {
    const status = day.day > endDay
      ? t("trends.calendar.afterSelected")
      : day.trackedSeconds <= 0
        ? t("trends.calendar.noRecord")
        : t("trends.calendar.focusDuration", { duration: formatLocalizedCompactDurationFromSeconds(day.focusSeconds, effectiveLanguage) });
    const relative = day.focusSeconds > 0
      ? ` · ${hasRelativeBasis ? relativeDescription(day.level) : t("trends.calendar.relativeBuilding")}`
      : "";
    return `${dateLabel(day.day)} · ${status}${relative}`;
  };
  function tooltipAnchor(el: HTMLElement): CalendarTooltip {
    const rect = el.getBoundingClientRect();
    const placement: CalendarTooltip["placement"] = rect.top < 44 ? "below" : "above";
    return { text: "", x: rect.left + rect.width / 2, y: placement === "above" ? rect.top : rect.bottom, placement };
  }
  function showTooltip(day: FocusCalendarDay, el: HTMLElement) {
    if (day.day > endDay) {
      hideTooltip();
      return;
    }
    const next = { ...tooltipAnchor(el), text: description(day) };
    pendingTooltip.current = next;
    if (tooltipOpen.current) {
      setTooltip(next);
      return;
    }
    if (tooltipTimer.current != null) return;
    tooltipTimer.current = window.setTimeout(() => {
      tooltipTimer.current = null;
      tooltipOpen.current = true;
      if (pendingTooltip.current) setTooltip(pendingTooltip.current);
    }, FOCUS_CALENDAR_TOOLTIP_DELAY_MS);
  }
  function hideTooltip() {
    if (tooltipTimer.current != null) {
      window.clearTimeout(tooltipTimer.current);
      tooltipTimer.current = null;
    }
    pendingTooltip.current = null;
    tooltipOpen.current = false;
    setTooltip(null);
  }
  function cellFromPoint(target: EventTarget | null): HTMLButtonElement | null {
    const el = target instanceof Element ? target.closest<HTMLButtonElement>("button.focus-calendar__cell") : null;
    return el && grid.current?.contains(el) ? el : null;
  }
  function onGridPointerOver(event: PointerEvent<HTMLDivElement>) {
    const cell = cellFromPoint(event.target);
    if (!cell) return;
    const day = days[Number(cell.dataset.dayIndex)];
    if (day) showTooltip(day, cell);
  }
  function onGridPointerLeave(event: PointerEvent<HTMLDivElement>) {
    const next = event.relatedTarget;
    if (next instanceof Node && event.currentTarget.contains(next)) return;
    hideTooltip();
  }
  function onGridBlur(event: FocusEvent<HTMLDivElement>) {
    const next = event.relatedTarget;
    if (next instanceof Node && event.currentTarget.contains(next)) return;
    hideTooltip();
  }
  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const movement: Record<string, number> = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 };
    const target = event.key === "Home" ? firstShown : event.key === "End" ? lastSelectable : event.key in movement ? Math.max(firstShown, Math.min(lastSelectable, index + movement[event.key])) : null;
    if (target === null) return;
    event.preventDefault();
    setSelectedDay(days[target].day);
    grid.current?.querySelector<HTMLButtonElement>(`[data-day-index="${target}"]`)?.focus();
  }
  return (
    <section className="focus-calendar editorial-panel editorial-panel--soft insight-section" data-calendar-variant={variant} aria-label={t("trends.calendar.title")}>
      <div className="focus-calendar__head">
        <h2 className="label-mono insight-section__label">{t("trends.calendar.title")}</h2>
        <span title={`${startDay} – ${gridEndDay}`}>{variant === "year" ? year : t("trends.calendar.recentMonths", { count: variant === "quarter" ? "3" : "5" })}</span>
      </div>
      {!ready ? (
        <div className="focus-calendar__state" role="status">
          {failedKey === key ? <>{t("trends.calendar.failed")} <button className="app-btn app-btn--quiet app-btn--compact" onClick={() => setRetry(value => value + 1)}>{t("trends.calendar.retry")}</button></> : t("trends.calendar.loading")}
        </div>
      ) : (
        <>
          <div className="focus-calendar__legend contribution-grid__legend" aria-hidden="true">
            {hasRelativeBasis ? (
              <>
                <span className="focus-calendar__legend-basis">{t("trends.calendar.relativeBasis")}</span>
                <span>{t("trends.calendar.relativeLower")}</span>
                {[1, 2, 3, 4].map(level => <i className={`contribution-grid__day--${level}`} key={level} />)}
                <span>{t("trends.calendar.relativeHigher")}</span>
              </>
            ) : <span className="focus-calendar__legend-basis">{t("trends.calendar.relativePending")}</span>}
          </div>
          <div className="contribution-grid-shell" ref={shell}>
            <div className="contribution-grid__layout" style={{ "--cadence-week-count": shownColumns.length } as CSSProperties}>
              <div className="contribution-grid__month-spacer" aria-hidden="true" />
              <div className="contribution-grid__months" aria-hidden="true">
                {shownColumns.map((column) => {
                  const date = new Date(`${shiftIsoDate(startDay, Math.max(0, column * 7 - offset))}T12:00:00`);
                  const previous = column > firstColumn ? new Date(`${shiftIsoDate(startDay, Math.max(0, (column - 1) * 7 - offset))}T12:00:00`) : null;
                  return <span key={column}>{!previous || previous.getMonth() !== date.getMonth() ? monthFormatter.format(date) : ""}</span>;
                })}
              </div>
              <div className="contribution-grid__weekdays" aria-hidden="true">
                {weekdayLabels.map((label, index) => <span key={index}>{label}</span>)}
              </div>
              <div className="contribution-grid" ref={grid} role="group" aria-label={t("trends.calendar.daysAria")} aria-description={t(hasRelativeBasis ? "trends.calendar.scale" : "trends.calendar.scalePending")} onPointerOver={onGridPointerOver} onPointerLeave={onGridPointerLeave} onBlur={onGridBlur}>
                {shownColumns.map((column) => <div className="contribution-grid__week" key={column}>
                  {Array.from({ length: 7 }, (_, weekday) => {
                    const index = column * 7 + weekday - offset;
                    const day = days[index];
                    if (!day) return <span className="focus-calendar__pad" key={weekday} />;
                    const recordState = day.trackedSeconds <= 0
                      ? " focus-calendar__cell--untracked"
                      : day.focusSeconds <= 0
                        ? " focus-calendar__cell--tracked-zero"
                        : "";
                    return <button
                      key={day.day} type="button" className={`focus-calendar__cell contribution-grid__day contribution-grid__day--${day.level}${recordState}`}
                      data-day-index={index} aria-label={description(day)}
                      disabled={day.day > endDay}
                      tabIndex={activeDay?.day === day.day ? 0 : -1}
                      onFocus={(event) => { setSelectedDay(day.day); showTooltip(day, event.currentTarget); }}
                      onClick={() => setSelectedDay(day.day)} onKeyDown={event => navigate(event, index)}
                    />;
                  })}
                </div>)}
              </div>
            </div>
          </div>
          {tooltip && createPortal(
            <div ref={tooltipRef} className={`focus-calendar__tooltip focus-calendar__tooltip--${tooltip.placement}`} style={{ left: tooltip.x, top: tooltip.y }} role="tooltip" aria-hidden="true">
              {tooltip.text}
            </div>,
            document.body,
          )}
        </>
      )}
    </section>
  );
}
