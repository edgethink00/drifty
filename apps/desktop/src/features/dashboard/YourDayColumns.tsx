import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { AnchoredPresence } from "../../components/AnchoredPresence";
import "../../components/panel-resize-edge.css";
import { useLocalization } from "../localization/LocalizationContext";
import type { DisplayLanguage } from "../localization/languagePreference";
import { PHONE_TIME_DEVICE_NAME, type PhoneTimeDevice } from "../phone-time/phoneFlowCells";
import {
  DEFAULT_DAY_COLUMNS, dayColumnDefaultWeight, dayColumnIndexAt, dayColumnMinRem, isComputerColumn, isDefaultDayColumns, moveDayColumn, placeDayColumns, resizeDayColumns, setDayColumnHidden, setDaySplit,
  type DayColumnId, type DayColumnPlace, type DayColumnsPreference,
} from "./dayColumns";
import { FACE_REACH_PX, dayColumnPainter, springTowards, type DayColumnPainter, type Moving } from "./dayColumnMotion";
import "./your-day-columns.css";

/** Pointer travel under this many pixels is a click, not a drag. */
const DRAG_SLOP_PX = 4;
/** Arrow keys move an edge by this share of its two columns; with Shift, three times as far. */
const KEY_STEP = 0.04;
/** A let-go column's face and shadow stay until it is nearly home, and have faded out by then (your-day-columns.css). */
const FADE_MS = 360;
/** A pointer that rested this long before letting go throws nothing. */
const THROW_MS = 60;

type ColumnCopy = { readonly columns: string; readonly flow: string; readonly reset: string; readonly split: string };
const COPY: Record<DisplayLanguage, ColumnCopy> = {
  en: { columns: "Columns", flow: "Flow chart", reset: "Reset", split: "Split by computer" },
  ko: { columns: "칸", flow: "활동 흐름", reset: "기본값으로", split: "컴퓨터별로 나누기" },
  es: { columns: "Columnas", flow: "Gráfico de flujo", reset: "Restablecer", split: "Separar por ordenador" },
  ja: { columns: "列", flow: "アクティビティ推移", reset: "リセット", split: "コンピューター別に分ける" },
  "pt-BR": { columns: "Colunas", flow: "Gráfico de fluxo", reset: "Redefinir", split: "Separar por computador" },
  "zh-Hans": { columns: "列", flow: "流动图", reset: "重置", split: "按电脑分开" },
  fr: { columns: "Colonnes", flow: "Graphique d’activité", reset: "Réinitialiser", split: "Séparer par ordinateur" },
  de: { columns: "Spalten", flow: "Verlaufsdiagramm", reset: "Zurücksetzen", split: "Nach Computer trennen" },
};

export const DAY_COLUMN_DEVICE: Readonly<Partial<Record<DayColumnId, PhoneTimeDevice>>> = { phone: "iphone", tablet: "ipad" };
export const DEVICE_DAY_COLUMN: Readonly<Record<PhoneTimeDevice, DayColumnId>> = { iphone: "phone", ipad: "tablet" };

function useColumnCopy(names?: DayColumnsState["names"]) {
  const { effectiveLanguage, t } = useLocalization();
  const copy = COPY[effectiveLanguage];
  const name = (id: DayColumnId) => {
    const own = names?.get(id);
    if (own) return own;
    const device = DAY_COLUMN_DEVICE[id];
    return device ? PHONE_TIME_DEVICE_NAME[device] : id === "flow" ? copy.flow : t("dashboard.today.laneActivity");
  };
  return { copy, name };
}

export type DayColumnsState = {
  /** What the person chose. */
  readonly chosen: DayColumnsPreference;
  /** The choice as the window has room for it (fitDayColumns). */
  readonly preference: DayColumnsPreference;
  /** The columns this day can show, whether hidden or not. */
  readonly available: readonly DayColumnId[];
  readonly shown: readonly DayColumnId[];
  readonly onChange: (next: DayColumnsPreference) => void;
  /** What the activity columns are called while the day is split: the computers' names. */
  readonly names?: ReadonlyMap<DayColumnId, string>;
  /** Another computer sent records, so the day can be split. */
  readonly splittable?: boolean;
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

export const columnStyle = (id: DayColumnId) => ({
  "--column-start": `var(--day-${id}-start)`, "--column-size": `var(--day-${id}-size)`, "--column-lead": `var(--day-${id}-lead)`, "--column-trail": `var(--day-${id}-trail)`,
}) as CSSProperties;

function setDragCursor(cursor: string | null) {
  if (cursor) document.documentElement.dataset.panelResizing = cursor;
  else delete document.documentElement.dataset.panelResizing;
}

/** Computers' columns come with the account, so their boxes are marked one by one where CSS names the others. */
const computerElements = (page: HTMLElement, ids: readonly DayColumnId[]) => ids.filter(isComputerColumn)
  .flatMap((id) => [...page.querySelectorAll<HTMLElement>(`:is(.your-day-lane, .your-day-column-head)[data-column="${id}"]`)]);
const lightFace = (head: HTMLElement, id: DayColumnId, lit: boolean) => {
  if (isComputerColumn(id)) head.closest(".your-day-rows")?.querySelector(`.your-day-column-shade[data-column="${id}"]`)?.toggleAttribute("data-lit", lit);
};

const reducedMotion = () => typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

type Glide = {
  /** The column in hand, or none while the columns move to a choice made elsewhere: the menu, a key, a reset. */
  readonly id: DayColumnId | null;
  readonly page: HTMLElement;
  readonly painter: DayColumnPainter;
  /** Where the held column started, where the pointer has it now and how fast it is taking it there. */
  readonly from: number;
  held: number;
  speed: number;
  movedAt: number;
  next: DayColumnsPreference;
  shown: readonly DayColumnId[];
  readonly on: Map<DayColumnId, { readonly start: Moving; readonly size: Moving }>;
  released: boolean;
  /** When the let-go column's face has faded out. */
  fadedAt: number;
  frame: number;
  time: number;
};

const still = (at: number): Moving => ({ at, speed: 0 });
const standing = (places: readonly DayColumnPlace[]): Glide["on"] => new Map(places.map(({ id, start, size }) => [id, { start: still(start), size: still(size) }]));

/** Where a page's columns were last drawn by hand, so that the choice which stores it moves nothing again. */
const drawn = new WeakMap<HTMLElement, readonly DayColumnPlace[]>();
/** Ends a page's move before an edge is taken. */
const endMove = new WeakMap<HTMLElement, () => void>();
const rest = (page: HTMLElement, painter: DayColumnPainter, places: readonly DayColumnPlace[]) => {
  for (const [property, value] of Object.entries(dayColumnVariables(places))) page.style.setProperty(property, value);
  painter.clear();
  drawn.set(page, places);
};

/** The columns' names in the band over the rows. Dragging a name, or an arrow key on it, moves its column. */
export function YourDayColumnHeads({ chosen, preference, shown, onChange, names, onMovingChange, onRoomChange }: DayColumnsState & {
  readonly onMovingChange: (id: DayColumnId | null) => void;
  /** The width the columns share, in rem. */
  readonly onRoomChange: (rem: number) => void;
}) {
  const { name } = useColumnCopy(names);
  const bandRef = useRef<HTMLDivElement>(null);
  const shadowRef = useRef<HTMLSpanElement>(null);
  const drag = useRef<{ readonly pointerId: number; startX: number; moved: boolean } | null>(null);
  const [moving, setMoving] = useState<DayColumnId | null>(null);
  const places = placeDayColumns(preference, shown);
  const movable = shown.length > 1;
  const hold = (id: DayColumnId | null) => {
    setMoving(id);
    onMovingChange(id);
    setDragCursor(id ? "grabbing" : null);
  };
  useLayoutEffect(() => {
    const band = bandRef.current;
    if (!band) return undefined;
    const measure = () => onRoomChange(band.getBoundingClientRect().width / (Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16));
    measure();
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(band);
    return () => observer.disconnect();
  }, [onRoomChange]);
  // Columns on their way are painted without React; a new order is stored once they settle.
  const glide = useRef<Glide | null>(null);
  const settle = (current: Glide) => {
    cancelAnimationFrame(current.frame);
    glide.current = null;
    endMove.delete(current.page);
    delete current.page.dataset.columnEntering;
    for (const element of current.page.querySelectorAll<HTMLElement>("[data-entering]")) delete element.dataset.entering;
    rest(current.page, current.painter, placeDayColumns(current.next, current.shown));
    if (!current.id) return;
    delete current.page.dataset.columnDropping;
    // The column now under the resting pointer stays plain until the pointer moves again.
    current.page.dataset.columnDropped = "";
    window.addEventListener("pointermove", () => { delete current.page.dataset.columnDropped; }, { once: true });
    hold(null);
    onChange(current.next);
  };
  // The held column's shadow is one piece from its head to where its rows end or leave the view.
  const measureShadow = ({ page }: Glide) => {
    const band = bandRef.current?.getBoundingClientRect();
    const view = page.querySelector(".flow-chart-scroll-area")?.getBoundingClientRect();
    const day = page.querySelector(".flow-chart-grid--hours-down")?.getBoundingClientRect();
    if (!band || !view || !day) return;
    shadowRef.current?.style.setProperty("height", `${(Math.min(view.bottom, day.bottom) - band.top).toFixed(2)}px`);
  };
  const paint = (current: Glide, now: number) => {
    const passed = Math.min(Math.max(now - current.time, 0), 50);
    const { width } = current.painter;
    const instant = reducedMotion() || width <= 0;
    current.time = now;
    let resting = true;
    const towards = (value: Moving, target: number) => {
      if (instant || (Math.abs(target - value.at) * width < 0.4 && Math.abs(value.speed) * width < 12)) { value.at = target; value.speed = 0; return; }
      resting = false;
      springTowards(value, target, passed);
    };
    const live = placeDayColumns(current.next, current.shown).map((place) => {
      const on = current.on.get(place.id) ?? { start: still(place.start), size: still(place.size) };
      current.on.set(place.id, on);
      towards(on.size, place.size);
      if (place.id === current.id && !current.released) { on.start.at = current.held; on.start.speed = current.speed; }
      else towards(on.start, place.start);
      return { id: place.id, start: Math.min(Math.max(on.start.at, 0), Math.max(1 - on.size.at, 0)), size: on.size.at };
    });
    current.painter.paint(live);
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
    const now = performance.now();
    // It keeps going the way the hand threw it.
    const on = current.id && current.on.get(current.id);
    if (on) on.start.speed = now - current.movedAt < THROW_MS ? Math.min(Math.max(current.speed, -2.5), 2.5) : 0;
    if (!reducedMotion()) current.fadedAt = now + FADE_MS;
    current.page.dataset.columnDropping = "";
    setDragCursor(null);
    run(current);
  };
  // A choice made in the menu, with a key or by a reset moves the columns there too.
  const before = useRef<{ readonly chosen: DayColumnsPreference; readonly places: readonly DayColumnPlace[] } | null>(null);
  useLayoutEffect(() => {
    const last = before.current;
    before.current = { chosen, places };
    const page = bandRef.current?.closest<HTMLElement>(".your-day-rows");
    if (!page || !last || glide.current?.id) return;
    if (last.chosen === chosen) {
      // Only the room changed: the columns follow the window at once.
      if (glide.current) Object.assign(glide.current, { next: preference, shown });
      return;
    }
    const from = drawn.get(page) ?? last.places;
    drawn.delete(page);
    const moving = glide.current;
    if (moving) { cancelAnimationFrame(moving.frame); moving.painter.clear(); }
    glide.current = null;
    if (reducedMotion()) return;
    const on = moving?.on ?? standing(from);
    const entering = places.filter(({ id }) => !from.some((place) => place.id === id)).map(({ id }) => id);
    for (const id of entering) on.delete(id);
    if (entering.length === 0 && places.every(({ id, start, size }) => Math.abs((on.get(id)?.start.at ?? start) - start) < 1e-4 && Math.abs((on.get(id)?.size.at ?? size) - size) < 1e-4)) return;
    const next: Glide = {
      id: null, page, painter: dayColumnPainter(page), from: 0, held: 0, speed: 0, movedAt: 0, next: preference, shown, on,
      released: true, fadedAt: entering.length > 0 ? performance.now() + FADE_MS : 0, frame: 0, time: performance.now(),
    };
    if (entering.length > 0) {
      page.dataset.columnEntering = entering.join(" ");
      for (const element of computerElements(page, entering)) element.dataset.entering = "";
    }
    glide.current = next;
    endMove.set(page, () => { if (glide.current === next) settle(next); });
    paint(next, next.time);
    run(next);
  });
  useLayoutEffect(() => { if (moving && glide.current) measureShadow(glide.current); }, [moving]);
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
  // A column shows its grip wherever it is pointed at, not only at its head.
  useEffect(() => {
    const page = bandRef.current?.closest<HTMLElement>(".your-day-rows");
    if (!page) return undefined;
    const point = (event: globalThis.PointerEvent) => {
      const band = bandRef.current;
      if (!band || glide.current || drag.current) return;
      const over = event.type !== "pointerleave" && event.pointerType !== "touch" && !document.documentElement.dataset.panelResizing
        && event.target instanceof Element && event.target.closest(".flow-chart-minutes, .flow-chart-scroll-area") !== null;
      const { left, width } = band.getBoundingClientRect();
      const x = event.clientX - left;
      // Two columns meet halfway across the gap between them, as their faces do.
      const id = over && x >= 0 ? [...places].reverse().find(({ start }) => start === 0 || x >= start * width + FACE_REACH_PX)?.id : undefined;
      for (const head of band.querySelectorAll<HTMLElement>(".your-day-column-head")) head.toggleAttribute("data-pointed", head.dataset.column === id);
    };
    page.addEventListener("pointermove", point, { passive: true });
    page.addEventListener("pointerleave", point);
    return () => { page.removeEventListener("pointermove", point); page.removeEventListener("pointerleave", point); };
  });
  useEffect(() => () => {
    if (glide.current) cancelAnimationFrame(glide.current.frame);
    if (drag.current?.moved || glide.current?.id) setDragCursor(null);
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
          id, page, painter: dayColumnPainter(page), from, held: from, speed: 0, movedAt: performance.now(), next: preference, shown,
          on: standing(places), released: false, fadedAt: 0, frame: 0, time: 0,
        };
      }
      // The column leaves from where it stands, without catching up on the slop.
      current.startX += Math.sign(event.clientX - current.startX) * DRAG_SLOP_PX;
    }
    const held = glide.current;
    if (!held) return;
    const size = places.find((place) => place.id === id)?.size ?? 0;
    const at = Math.min(Math.max(held.from + (event.clientX - current.startX) / band.width, 0), 1 - size);
    const now = performance.now();
    held.speed = held.speed * 0.4 + (at - held.held) / Math.max(now - held.movedAt, 4) * 1000 * 0.6;
    held.movedAt = now;
    held.held = at;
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
    if (glide.current?.id) return;
    onChange(moveDayColumn(preference, shown, id, shown.indexOf(id) + step));
  };

  return (
    <div ref={bandRef} className="your-day-column-heads">
      {moving ? <span ref={shadowRef} className="your-day-column-shadow" style={columnStyle(moving)} data-column={moving} aria-hidden="true" /> : null}
      {/* In a fixed order, so a moved head keeps its focus and its pointer. */}
      {[...shown].sort().map((id) => (
        <button key={id} type="button" className="your-day-column-head" style={columnStyle(id)} data-column={id}
          aria-label={name(id)} title={names?.get(id)} aria-description={movable ? `${shown.indexOf(id) + 1}/${shown.length}` : undefined} data-moving={moving === id || undefined} disabled={!movable}
          onPointerDown={(event) => {
            if (event.button !== 0 || drag.current) return;
            // Taken again before the last move settled: that one ends here and this press does nothing else.
            const last = glide.current;
            if (last) settle(last);
            if (last?.id) return;
            event.currentTarget.setPointerCapture?.(event.pointerId);
            drag.current = { pointerId: event.pointerId, startX: event.clientX, moved: false };
          }}
          onPointerMove={(event) => onPointerMove(id, event)}
          onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}
          onPointerEnter={(event) => lightFace(event.currentTarget, id, movable)}
          onPointerLeave={(event) => lightFace(event.currentTarget, id, false)}
          onFocus={(event) => lightFace(event.currentTarget, id, movable && event.currentTarget.matches(":focus-visible"))}
          onBlur={(event) => lightFace(event.currentTarget, id, false)}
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
export function YourDayColumnEdges({ preference, shown, onChange, moving, names }: DayColumnsState & { readonly moving: DayColumnId | null }) {
  const { name } = useColumnCopy(names);
  const places = placeDayColumns(preference, shown);
  const bedRef = useRef<HTMLSpanElement>(null);
  const faces = shown.length;
  // A face ends where its rows leave the view, so it is given the view's height. Set on the faces
  // alone: every cell and card would inherit it from the page.
  useLayoutEffect(() => {
    const view = bedRef.current?.closest<HTMLElement>(".flow-chart-scroll-area");
    if (!view) return undefined;
    const measure = () => {
      for (const shade of view.querySelectorAll<HTMLElement>(".your-day-column-shade")) shade.style.setProperty("--day-view-height", `${view.clientHeight}px`);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(view);
    return () => observer.disconnect();
  }, [faces]);
  return <>
    <span ref={bedRef} className="your-day-column-bed" aria-hidden="true" />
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
  const drag = useRef<{ readonly pointerId: number; readonly offset: number; readonly page: HTMLElement; readonly painter: DayColumnPainter; next: DayColumnsPreference | null } | null>(null);
  const [dragging, setDragging] = useState(false);
  useEffect(() => () => { if (drag.current) setDragCursor(null); }, []);
  // Escape puts the edge back where it was taken from.
  useEffect(() => {
    if (!dragging) return undefined;
    const cancel = (event: globalThis.KeyboardEvent) => {
      const current = drag.current;
      if (event.key !== "Escape" || !current) return;
      event.preventDefault();
      event.stopPropagation();
      drag.current = null;
      setDragging(false);
      setDragCursor(null);
      current.painter.clear();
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
      firstMin: dayColumnMinRem(first.id) * rem / width, secondMin: dayColumnMinRem(second.id) * rem / width,
    };
  };
  const resize = (share: number, box: NonNullable<ReturnType<typeof measure>>) => resizeDayColumns(preference, [first.id, second.id], share, box);
  const release = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || event.pointerId !== current.pointerId) return;
    drag.current = null;
    setDragging(false);
    setDragCursor(null);
    if (!current.next) return;
    rest(current.page, current.painter, placeDayColumns(current.next, shown));
    onChange(current.next);
  };

  return (
    <div ref={ref} role="separator" aria-orientation="vertical" aria-label={label} tabIndex={0}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(first.size / (first.size + second.size) * 100)}
      className="your-day-column-edge" style={columnStyle(second.id)} data-column={second.id} data-dragging={dragging || undefined}
      onPointerDown={(event) => {
        const page = ref.current?.closest<HTMLElement>(".your-day-rows");
        if (event.button !== 0 || !page) return;
        endMove.get(page)?.();
        const box = measure();
        if (!box) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture?.(event.pointerId);
        drag.current = { pointerId: event.pointerId, offset: event.clientX - (box.left + first.size / (first.size + second.size) * box.width), page, painter: dayColumnPainter(page), next: null };
        setDragging(true);
        setDragCursor("col-resize");
      }}
      onPointerMove={(event) => {
        const current = drag.current;
        const box = event.pointerId === current?.pointerId ? measure() : null;
        if (!current || !box) return;
        const next = resize((event.clientX - current.offset - box.left) / box.width, box);
        current.next = next;
        // Painted without a React render until the pointer lets go.
        current.painter.paint(placeDayColumns(next, shown));
      }}
      onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}
      onDoubleClick={() => onChange({ ...preference, weight: { ...preference.weight, [first.id]: dayColumnDefaultWeight(first.id), [second.id]: dayColumnDefaultWeight(second.id) } })}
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
export function YourDayColumnsMenu({ chosen, preference, available, shown, onChange, names, splittable }: DayColumnsState) {
  const { copy, name } = useColumnCopy(names);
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
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 7h5M13.5 7h8M2.5 17h8M16.5 17h5" /><circle cx="10.5" cy="7" r="3" /><circle cx="13.5" cy="17" r="3" /></svg>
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
          {splittable ? (
            <button type="button" role="menuitemcheckbox" aria-checked={Boolean(preference.split)} className="settings-select-control__option"
              onClick={() => onChange(setDaySplit(preference, !preference.split))}>
              <svg className="your-day-columns-menu__check" viewBox="0 0 12 12" aria-hidden="true">{preference.split ? <path d="M2 6.4 4.8 9 10 3.2" /> : null}</svg>
              <span>{copy.split}</span>
            </button>
          ) : null}
          <button type="button" role="menuitem" className="settings-select-control__option" disabled={isDefaultDayColumns(chosen)}
            onClick={() => { onChange(DEFAULT_DAY_COLUMNS); setOpen(false); triggerRef.current?.focus({ preventScroll: true }); }}>
            <svg className="your-day-columns-menu__check" viewBox="0 0 12 12" aria-hidden="true" />
            <span>{copy.reset}</span>
          </button>
        </div>
      ) : null}</AnchoredPresence>
    </div>
  );
}
