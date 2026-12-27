import type { DayColumnId, DayColumnPlace } from "./dayColumns";

/** How a column on its way moves: a spring that takes about `response` seconds, with no swing back at a damping of 1. */
export type DayColumnMotion = { readonly response: number; readonly damping: number };

/** Review only: the ways offered for 1.1. Without one the columns ease as in 1.0. */
const REVIEW_MOTIONS: Readonly<Record<string, DayColumnMotion>> = {
  smooth: { response: 0.34, damping: 1 },
  spring: { response: 0.4, damping: 0.68 },
};
export const dayColumnMotion = (): DayColumnMotion | null => REVIEW_MOTIONS[document.documentElement.dataset.dayColumnMotion ?? ""] ?? null;

/** Where a value on its way is, and how fast it goes (per second). */
export type Moving = { at: number; speed: number };

/** Takes a value `ms` further towards `target`; in short steps, so a late frame lands where several would. */
export function springTowards(value: Moving, target: number, ms: number, { response, damping }: DayColumnMotion): void {
  const pull = (2 * Math.PI / response) ** 2;
  const drag = 4 * Math.PI * damping / response;
  const steps = Math.max(1, Math.ceil(ms / 4));
  const step = ms / 1000 / steps;
  for (let index = 0; index < steps; index += 1) {
    value.speed += (pull * (target - value.at) - drag * value.speed) * step;
    value.at += value.speed * step;
  }
}

/** How far a column's face reaches past it, into the gap beside it. */
const FACE_REACH_PX = 6;

/**
 * Draws columns on their way. The settled places are custom properties on the page, which every cell
 * and card under it inherits, so changing one costs a whole frame. Until the columns rest, their
 * boxes are set one by one instead.
 */
export function dayColumnPainter(page: HTMLElement) {
  const all = (selector: string) => [...page.querySelectorAll<HTMLElement>(selector)];
  const band = page.querySelector<HTMLElement>(".your-day-column-heads");
  const grid = page.querySelector<HTMLElement>(".flow-chart-grid--hours-down");
  const width = band?.getBoundingClientRect().width ?? 0;
  const rail = Math.max((grid?.getBoundingClientRect().width ?? 0) - width, 0);
  const gap = (band && Number.parseFloat(getComputedStyle(band).columnGap)) || 0;
  const rows = all(".flow-chart-row--hour, .flow-chart-minutes");
  const beds = all(".your-day-column-bed");
  const marker = page.querySelector<HTMLElement>(".flow-chart-now-marker");
  const note = page.querySelector<HTMLElement>(".flow-chart-now-marker__note");
  const lanes: Record<DayColumnId, HTMLElement[]> = {
    flow: [], activity: all(".your-day-lane:not(.your-day-lane--device)"),
    phone: all('.your-day-lane--device[data-column="phone"]'), tablet: all('.your-day-lane--device[data-column="tablet"]'),
  };
  /** What each box was given, and what its own style said before. */
  const touched = new Map<HTMLElement, Map<string, { readonly own: string; value: string }>>();
  const set = (element: HTMLElement | null, property: string, value: string) => {
    if (!element) return;
    let written = touched.get(element);
    if (!written) touched.set(element, written = new Map());
    const last = written.get(property);
    if (last?.value === value) return;
    if (last) last.value = value;
    else written.set(property, { own: element.style.getPropertyValue(property), value });
    element.style.setProperty(property, value);
  };
  const box = (element: HTMLElement | null, left: number, size: number) => {
    set(element, "left", `${left.toFixed(2)}px`);
    set(element, "width", `${Math.max(size, 0).toFixed(2)}px`);
  };
  return {
    width,
    paint(places: readonly DayColumnPlace[]) {
      if (width <= 0) return;
      page.dataset.columnsLive = "";
      const boxes = new Map(places.map(({ id, start, size }) => {
        // The gap before a column opens as it leaves the rail, instead of jumping, and its face ends likewise at the far edge.
        const lead = Math.min(gap, start * width);
        return [id, { left: start * width + lead, size: size * width - lead, trail: Math.min(Math.max((1 - start - size) * width, 0), FACE_REACH_PX) }];
      }));
      for (const { id, start } of places) {
        const { left, size, trail } = boxes.get(id)!;
        for (const lane of lanes[id]) box(lane, rail + left, size);
        for (const head of all(`.your-day-column-head[data-column="${id}"]`)) { box(head, left, size); set(head, "--column-trail", `${trail.toFixed(2)}px`); }
        for (const shade of all(`.your-day-column-shade[data-column="${id}"]`)) { box(shade, rail + left, size); set(shade, "--column-trail", `${trail.toFixed(2)}px`); }
        for (const shadow of all(`.your-day-column-shadow[data-column="${id}"]`)) box(shadow, left - FACE_REACH_PX, size + FACE_REACH_PX + trail);
        for (const edge of all(`.your-day-column-edge[data-column="${id}"]`)) set(edge, "left", `${(rail + start * width + (left - start * width - 12) / 2).toFixed(2)}px`);
      }
      const flow = boxes.get("flow");
      if (flow) {
        const after = width - flow.left - flow.size;
        for (const row of rows) set(row, "grid-template-columns", `${rail}px ${flow.left.toFixed(2)}px repeat(var(--flow-row-count), minmax(0, 1fr)) ${after.toFixed(2)}px`);
        for (const bed of beds) box(bed, rail + flow.left, flow.size);
        set(marker, "left", `${(rail + flow.left).toFixed(2)}px`);
        set(marker, "right", `${after.toFixed(2)}px`);
      }
      const host = places.find(({ id }) => id === "activity") ?? places.reduce((widest, place) => (place.size > widest.size ? place : widest));
      box(note, host.start * width - (flow?.left ?? 0) + gap, host.size * width - gap * 2);
    },
    /** Hands the columns back to the page's own places. */
    clear() {
      for (const [element, written] of touched) for (const [property, { own }] of written) {
        if (own) element.style.setProperty(property, own);
        else element.style.removeProperty(property);
      }
      touched.clear();
      delete page.dataset.columnsLive;
    },
  };
}
export type DayColumnPainter = ReturnType<typeof dayColumnPainter>;
