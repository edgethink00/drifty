import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { AnchoredPresence } from "../../components/AnchoredPresence";
import "../../components/panel-resize-edge.css";
import { useLocalization } from "../localization/LocalizationContext";
import type { DisplayLanguage } from "../localization/languagePreference";
import { PHONE_TIME_DEVICE_NAME, type PhoneTimeDevice } from "../phone-time/phoneFlowCells";
import {
  DAY_COLUMN_MIN_REM, DEFAULT_DAY_COLUMNS, dayColumnIndexAt, isDefaultDayColumns, moveDayColumn, placeDayColumns, resizeDayColumns, setDayColumnHidden,
  type DayColumnId, type DayColumnPlace, type DayColumnsPreference,
} from "./dayColumns";
import "./your-day-columns.css";

/** Pointer travel under this many pixels is a click, not a drag. */
const DRAG_SLOP_PX = 4;
/** Arrow keys move an edge by this share of its two columns; with Shift, three times as far. */
const KEY_STEP = 0.04;
/** How quickly the columns around a held one make room, and the held one settles: most of the way in three of these. */
const GLIDE_MS = 55;
/** A let-go column's face and shadow fade out over this long (your-day-columns.css). */
const FADE_MS = 200;

type ColumnCopy = { readonly columns: string; readonly flow: string; readonly reset: string };
const COPY: Record<DisplayLanguage, ColumnCopy> = {
  en: { columns: "Columns", flow: "Flow chart", reset: "Reset" },
  ko: { columns: "칸", flow: "활동 흐름", reset: "기본값으로" },
  es: { columns: "Columnas", flow: "Gráfico de flujo", reset: "Restablecer" },
  ja: { columns: "列", flow: "アクティビティ推移", reset: "リセット" },
  "pt-BR": { columns: "Colunas", flow: "Gráfico de fluxo", reset: "Redefinir" },
  "zh-Hans": { columns: "列", flow: "流动图", reset: "重置" },
  fr: { columns: "Colonnes", flow: "Graphique d’activité", reset: "Réinitialiser" },
  de: { columns: "Spalten", flow: "Verlaufsdiagramm", reset: "Zurücksetzen" },
};

export const DAY_COLUMN_DEVICE: Readonly<Partial<Record<DayColumnId, PhoneTimeDevice>>> = { phone: "iphone", tablet: "ipad" };
export const DEVICE_DAY_COLUMN: Readonly<Record<PhoneTimeDevice, DayColumnId>> = { iphone: "phone", ipad: "tablet" };

function useColumnCopy() {
  const { effectiveLanguage, t } = useLocalization();
  const copy = COPY[effectiveLanguage];
  const name = (id: DayColumnId) => {
    const device = DAY_COLUMN_DEVICE[id];
    return device ? PHONE_TIME_DEVICE_NAME[device] : id === "flow" ? copy.flow : t("dashboard.today.laneActivity");
  };
  return { copy, name };
}

export type DayColumnsState = {
  readonly preference: DayColumnsPreference;
  /** The columns this day can show, whether hidden or not. */
  readonly available: readonly DayColumnId[];
  readonly shown: readonly DayColumnId[];
  readonly onChange: (next: DayColumnsPreference) => void;
};

/** Where each shown column sits, for your-day-columns.css; the chart's own rules read the flow column's. */
export function dayColumnVariables(places: readonly DayColumnPlace[]): Record<`--${string}`, string> {
  const variables: Record<`--${string}`, string> = {};
  for (const { id, start, size } of places) {
    variables[`--day-${id}-start`] = start.toFixed(5);
    variables[`--day-${id}-size`] = size.toFixed(5);
    variables[`--day-${id}-lead`] = start > 0 ? "var(--day-column-gap)" : "0px";
    // How far the column's face reaches past it: into the gap, but not past the page's edge.
    variables[`--day-${id}-trail`] = start + size < 0.9999 ? "6px" : "0px";
  }
  // The note at the current time stands in the activity column, or the widest one without it. The
  // time marker it belongs to spans the flow chart, or every column without it.
  const marker = places.find(({ id }) => id === "flow") ?? { start: 0, size: 1 };
  const host = places.find(({ id }) => id === "activity") ?? places.reduce((widest, place) => (place.size > widest.size ? place : widest));
  variables["--day-note-start"] = ((host.start - marker.start) / marker.size).toFixed(5);
  variables["--day-note-size"] = (host.size / marker.size).toFixed(5);
  return variables;
}

const columnStyle = (id: DayColumnId) => ({
  "--column-start": `var(--day-${id}-start)`, "--column-size": `var(--day-${id}-size)`, "--column-lead": `var(--day-${id}-lead)`, "--column-trail": `var(--day-${id}-trail)`,
}) as CSSProperties;

function setDragCursor(cursor: string | null) {
  if (cursor) document.documentElement.dataset.panelResizing = cursor;
  else delete document.documentElement.dataset.panelResizing;
}

/** Review only: the other drag, where a held column keeps to the places instead of the pointer. */
const dragsInSteps = () => document.documentElement.dataset.dayColumnDrag === "step";
const reducedMotion = () => typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

type Glide = {
  readonly id: DayColumnId;
  readonly page: HTMLElement;
  /** The band's width on screen: the columns' whole width. */
  readonly width: number;
  /** Where the held column started, and where the pointer has it now. */
  readonly from: number;
  held: number;
  readonly inSteps: boolean;
  next: DayColumnsPreference;
  shown: readonly DayColumnId[];
  readonly starts: Map<DayColumnId, number>;
  released: boolean;
  /** When the let-go column's face has faded out. */
  fadedAt: number;
  frame: number;
  time: number;
};

/** The columns' names in the band over the rows. Dragging a name, or an arrow key on it, moves its column. */
export function YourDayColumnHeads({ preference, shown, onChange, onMovingChange }: DayColumnsState & {
  readonly onMovingChange: (id: DayColumnId | null) => void;
}) {
  const { name } = useColumnCopy();
  const bandRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ readonly pointerId: number; startX: number; moved: boolean } | null>(null);
  const [moving, setMoving] = useState<DayColumnId | null>(null);
  const places = placeDayColumns(preference, shown);
  const movable = shown.length > 1;
  const hold = (id: DayColumnId | null) => {
    setMoving(id);
    onMovingChange(id);
    setDragCursor(id ? "grabbing" : null);
  };
  // While a column follows the pointer the page is painted without React; the order is stored once it settles.
  const glide = useRef<Glide | null>(null);
  const settle = (current: Glide) => {
    cancelAnimationFrame(current.frame);
    glide.current = null;
    delete current.page.dataset.columnDropping;
    delete current.page.dataset.columnRunsOn;
    current.page.style.removeProperty("--day-held-height");
    // The column now under the resting pointer stays plain until the pointer moves again.
    current.page.dataset.columnDropped = "";
    window.addEventListener("pointermove", () => { delete current.page.dataset.columnDropped; }, { once: true });
    for (const [property, value] of Object.entries(dayColumnVariables(placeDayColumns(current.next, current.shown)))) current.page.style.setProperty(property, value);
    hold(null);
    onChange(current.next);
  };
  // The held column's shadow is one piece from its head to where its rows end or leave the view.
  const measureShadow = ({ page }: Glide) => {
    const band = bandRef.current?.getBoundingClientRect();
    const view = page.querySelector(".flow-chart-scroll-area")?.getBoundingClientRect();
    const day = page.querySelector(".flow-chart-grid--hours-down")?.getBoundingClientRect();
    if (!band || !view || !day) return;
    page.style.setProperty("--day-held-height", `${(Math.min(view.bottom, day.bottom) - band.top).toFixed(2)}px`);
    page.toggleAttribute("data-column-runs-on", day.bottom > view.bottom + 0.5);
  };
  const paint = (current: Glide, now: number) => {
    const ease = reducedMotion() ? 1 : 1 - Math.exp(-Math.min(Math.max(now - current.time, 0), 50) / GLIDE_MS);
    current.time = now;
    let resting = true;
    const live = placeDayColumns(current.next, current.shown).map((place) => {
      const at = current.starts.get(place.id) ?? place.start;
      const follows = place.id === current.id && !current.released && !current.inSteps;
      const target = follows ? current.held : place.start;
      const near = follows || Math.abs(target - at) * current.width < 0.5;
      if (!near) resting = false;
      const start = near ? target : at + (target - at) * ease;
      current.starts.set(place.id, start);
      return { ...place, start };
    });
    const variables = dayColumnVariables(live);
    // The gap before a column opens as it leaves the rail, instead of jumping, and its face ends likewise at the far edge.
    for (const { id, start, size } of live) {
      variables[`--day-${id}-lead`] = `min(var(--day-column-gap), ${(start * current.width).toFixed(2)}px)`;
      variables[`--day-${id}-trail`] = `${Math.min(Math.max((1 - start - size) * current.width, 0), 6).toFixed(2)}px`;
    }
    for (const [property, value] of Object.entries(variables)) current.page.style.setProperty(property, value);
    return resting;
  };
  const run = (current: Glide) => {
    if (current.frame) return;
    current.time = performance.now();
    const step = (now: number) => {
      current.frame = 0;
      if (!paint(current, now) || now < current.fadedAt) current.frame = requestAnimationFrame(step);
      else if (current.released) settle(current);
    };
    current.frame = requestAnimationFrame(step);
  };
  const drop = (current: Glide) => {
    current.released = true;
    if (!reducedMotion()) current.fadedAt = performance.now() + FADE_MS;
    current.page.dataset.columnDropping = "";
    setDragCursor(null);
    run(current);
  };
  // Escape puts the held column back where it was taken from.
  useEffect(() => {
    if (!moving) return undefined;
    const cancel = (event: globalThis.KeyboardEvent) => {
      const current = glide.current;
      if (event.key !== "Escape" || !current || current.released) return;
      event.preventDefault();
      event.stopPropagation();
      drag.current = null;
      current.next = preference;
      current.shown = shown;
      drop(current);
    };
    window.addEventListener("keydown", cancel, true);
    return () => window.removeEventListener("keydown", cancel, true);
  });
  // Rows scrolled under a held column can bring its end into view.
  useEffect(() => {
    const view = moving ? glide.current?.page.querySelector(".flow-chart-scroll-area") : null;
    const measure = () => { if (glide.current) measureShadow(glide.current); };
    view?.addEventListener("scroll", measure, { passive: true });
    return () => view?.removeEventListener("scroll", measure);
  }, [moving]);
  useEffect(() => () => {
    if (glide.current) cancelAnimationFrame(glide.current.frame);
    if (drag.current?.moved || glide.current) setDragCursor(null);
  }, []);

  const onPointerMove = (id: DayColumnId, event: PointerEvent<HTMLButtonElement>) => {
    const current = drag.current;
    const band = bandRef.current?.getBoundingClientRect();
    if (!current || event.pointerId !== current.pointerId || !band?.width) return;
    if (!current.moved) {
      if (Math.abs(event.clientX - current.startX) < DRAG_SLOP_PX) return;
      current.moved = true;
      hold(id);
      const page = bandRef.current?.closest<HTMLElement>(".your-day-rows");
      const from = places.find((place) => place.id === id)?.start ?? 0;
      if (page) {
        glide.current = {
          id, page, width: band.width, from, held: from, inSteps: dragsInSteps(), next: preference, shown,
          starts: new Map(places.map((place) => [place.id, place.start])), released: false, fadedAt: 0, frame: 0, time: 0,
        };
        measureShadow(glide.current);
      }
      // The column leaves from where it stands, without catching up on the slop.
      current.startX += Math.sign(event.clientX - current.startX) * DRAG_SLOP_PX;
    }
    const held = glide.current;
    if (!held) return;
    const size = places.find((place) => place.id === id)?.size ?? 0;
    held.held = Math.min(Math.max(held.from + (event.clientX - current.startX) / held.width, 0), 1 - size);
    held.next = moveDayColumn(preference, shown, id, dayColumnIndexAt(places, id, held.held));
    held.shown = held.next.order.filter((other) => shown.includes(other));
    run(held);
  };
  const release = (event: PointerEvent<HTMLButtonElement>) => {
    if (!drag.current || event.pointerId !== drag.current.pointerId) return;
    const moved = drag.current.moved;
    drag.current = null;
    if (glide.current) drop(glide.current);
    else if (moved) hold(null);
  };
  const onKeyDown = (id: DayColumnId, event: KeyboardEvent<HTMLButtonElement>) => {
    const step = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    if (step === 0) return;
    event.preventDefault();
    if (glide.current) return;
    onChange(moveDayColumn(preference, shown, id, shown.indexOf(id) + step));
  };

  return (
    <div ref={bandRef} className="your-day-column-heads">
      {moving ? <span className="your-day-column-shadow" style={columnStyle(moving)} aria-hidden="true" /> : null}
      {/* In a fixed order, so a moved head keeps its focus and its pointer. */}
      {[...shown].sort().map((id) => (
        <button key={id} type="button" className="your-day-column-head" style={columnStyle(id)} data-column={id}
          aria-label={name(id)} aria-description={movable ? `${shown.indexOf(id) + 1}/${shown.length}` : undefined} data-moving={moving === id || undefined} disabled={!movable}
          onPointerDown={(event) => {
            if (event.button !== 0 || drag.current) return;
            // Taken again before the last move settled: that one ends here and this press does nothing else.
            if (glide.current) { settle(glide.current); return; }
            event.currentTarget.setPointerCapture?.(event.pointerId);
            drag.current = { pointerId: event.pointerId, startX: event.clientX, moved: false };
          }}
          onPointerMove={(event) => onPointerMove(id, event)}
          onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}
          onKeyDown={(event) => onKeyDown(id, event)}>
          {id === "flow" ? null : <span className="your-day-column-head__name">{name(id)}</span>}
          <svg className="your-day-column-head__grip" viewBox="0 0 10 6" aria-hidden="true">
            {[1, 5, 9].flatMap((cx) => [1, 5].map((cy) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="1" />))}
          </svg>
        </button>
      ))}
    </div>
  );
}

/** Over the rows: the edges between columns, which set how the width is split, and each column's face while its head is pointed at or held. */
export function YourDayColumnEdges({ preference, shown, onChange, moving }: DayColumnsState & { readonly moving: DayColumnId | null }) {
  const { name } = useColumnCopy();
  const places = placeDayColumns(preference, shown);
  return <>
    {[...shown].sort().map((id) => (
      <span key={id} className="your-day-column-shade" style={columnStyle(id)} data-column={id} data-moving={moving === id || undefined} aria-hidden="true" />
    ))}
    {places.slice(0, -1).map((place, index) => (
      <ColumnEdge key={`${place.id}-${places[index + 1].id}`} label={`${name(place.id)} / ${name(places[index + 1].id)}`}
        first={place} second={places[index + 1]} preference={preference} shown={shown} onChange={onChange} />
    ))}
  </>;
}

function ColumnEdge({ label, first, second, preference, shown, onChange }: {
  readonly label: string;
  readonly first: DayColumnPlace;
  readonly second: DayColumnPlace;
  readonly preference: DayColumnsPreference;
  readonly shown: readonly DayColumnId[];
  readonly onChange: (next: DayColumnsPreference) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ readonly pointerId: number; readonly offset: number; next: DayColumnsPreference | null } | null>(null);
  const [dragging, setDragging] = useState(false);
  useEffect(() => () => { if (drag.current) setDragCursor(null); }, []);
  const paint = (next: DayColumnsPreference) => {
    // Painted without a React render until the pointer lets go.
    const page = ref.current?.closest<HTMLElement>(".your-day-rows");
    for (const [property, value] of Object.entries(dayColumnVariables(placeDayColumns(next, shown)))) page?.style.setProperty(property, value);
  };
  // Escape puts the edge back where it was taken from.
  useEffect(() => {
    if (!dragging) return undefined;
    const cancel = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || !drag.current) return;
      event.preventDefault();
      event.stopPropagation();
      drag.current = null;
      setDragging(false);
      setDragCursor(null);
      paint(preference);
    };
    window.addEventListener("keydown", cancel, true);
    return () => window.removeEventListener("keydown", cancel, true);
  });

  /** The two columns' box on screen and the least share of it each can take. */
  const measure = () => {
    const rows = ref.current?.offsetParent?.getBoundingClientRect();
    if (!ref.current || !rows?.width) return null;
    const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const rail = Number.parseFloat(getComputedStyle(ref.current).getPropertyValue("--flow-axis-gutter")) * rem || 0;
    const plot = rows.width - rail;
    const width = (first.size + second.size) * plot;
    return {
      left: rows.left + rail + first.start * plot, width,
      firstMin: DAY_COLUMN_MIN_REM[first.id] * rem / width, secondMin: DAY_COLUMN_MIN_REM[second.id] * rem / width,
    };
  };
  const resize = (share: number, box: NonNullable<ReturnType<typeof measure>>) => resizeDayColumns(preference, [first.id, second.id], share, box);
  const release = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || event.pointerId !== current.pointerId) return;
    drag.current = null;
    setDragging(false);
    setDragCursor(null);
    if (current.next) onChange(current.next);
  };

  return (
    <div ref={ref} role="separator" aria-orientation="vertical" aria-label={label} tabIndex={0}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(first.size / (first.size + second.size) * 100)}
      className="your-day-column-edge" style={columnStyle(second.id)} data-dragging={dragging || undefined}
      onPointerDown={(event) => {
        const box = event.button === 0 ? measure() : null;
        if (!box) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture?.(event.pointerId);
        drag.current = { pointerId: event.pointerId, offset: event.clientX - (box.left + first.size / (first.size + second.size) * box.width), next: null };
        setDragging(true);
        setDragCursor("col-resize");
      }}
      onPointerMove={(event) => {
        const current = drag.current;
        const box = event.pointerId === current?.pointerId ? measure() : null;
        if (!current || !box) return;
        const next = resize((event.clientX - current.offset - box.left) / box.width, box);
        current.next = next;
        paint(next);
      }}
      onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}
      onDoubleClick={() => onChange({ ...preference, weight: { ...preference.weight, [first.id]: DEFAULT_DAY_COLUMNS.weight[first.id], [second.id]: DEFAULT_DAY_COLUMNS.weight[second.id] } })}
      onKeyDown={(event) => {
        const step = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
        const box = step === 0 ? null : measure();
        if (!box) return;
        event.preventDefault();
        onChange(resize(first.size / (first.size + second.size) + step * KEY_STEP * (event.shiftKey ? 3 : 1), box));
      }}>
      <span className="your-day-column-edge__knob" aria-hidden="true" />
    </div>
  );
}

/** Which columns Your Day shows, beside the time zoom. */
export function YourDayColumnsMenu({ preference, available, shown, onChange }: DayColumnsState) {
  const { copy, name } = useColumnCopy();
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return undefined;
    menuRef.current?.querySelector<HTMLElement>("button:not(:disabled)")?.focus({ preventScroll: true });
    const closeOutside = (event: globalThis.PointerEvent) => {
      if (!(event.target instanceof Node && rootRef.current?.contains(event.target))) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!open) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus({ preventScroll: true });
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const rows = [...(menuRef.current?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? [])];
    const at = rows.indexOf(document.activeElement as HTMLElement);
    rows[(at + (event.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length]?.focus({ preventScroll: true });
  };

  return (
    <div ref={rootRef} className="seg timeline-zoom your-day-columns-menu" onKeyDown={onKeyDown}
      onBlur={(event) => { if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
      <button ref={triggerRef} type="button" className="your-day-columns-menu__trigger" aria-label={copy.columns} title={copy.columns}
        aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined} onClick={() => setOpen(!open)}>
        <svg viewBox="0 0 16 12" aria-hidden="true"><rect x="0.75" y="0.75" width="14.5" height="10.5" rx="2" /><path d="M7.5 1v10M11.5 1v10" /></svg>
      </button>
      <AnchoredPresence>{open ? (
        <div ref={menuRef} id={menuId} role="menu" aria-label={copy.columns} className="settings-select-control__menu your-day-columns-menu__list">
          {preference.order.filter((id) => available.includes(id)).map((id) => {
            const checked = shown.includes(id);
            return (
              <button key={id} type="button" role="menuitemcheckbox" aria-checked={checked} className="settings-select-control__option"
                // The timeline keeps at least one column.
                disabled={checked && shown.length === 1}
                onClick={() => onChange(setDayColumnHidden(preference, id, checked))}>
                <svg className="your-day-columns-menu__check" viewBox="0 0 12 12" aria-hidden="true">{checked ? <path d="M2 6.4 4.8 9 10 3.2" /> : null}</svg>
                <span>{name(id)}</span>
              </button>
            );
          })}
          <span role="separator" className="your-day-columns-menu__rule" />
          <button type="button" role="menuitem" className="settings-select-control__option" disabled={isDefaultDayColumns(preference)}
            onClick={() => { onChange(DEFAULT_DAY_COLUMNS); setOpen(false); triggerRef.current?.focus({ preventScroll: true }); }}>
            <svg className="your-day-columns-menu__check" viewBox="0 0 12 12" aria-hidden="true" />
            <span>{copy.reset}</span>
          </button>
        </div>
      ) : null}</AnchoredPresence>
    </div>
  );
}
