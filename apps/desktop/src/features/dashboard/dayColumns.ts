import { useCallback, useEffect, useState } from "react";

/**
 * Your Day's columns beside the hour rail: the flow chart, the activity cards and one column per
 * device that sends its time. They share one time axis, so a person moves them left and right,
 * sets how the width is split and hides the ones they do not use. The choice belongs to this
 * computer and follows other app windows.
 */
export const DAY_COLUMN_IDS = ["flow", "activity", "phone", "tablet"] as const;
type FixedDayColumnId = typeof DAY_COLUMN_IDS[number];
/** Another computer's activity cards, while the day is split by computer. This one's stay in "activity". */
export type ComputerColumnId = `pc-${string}`;
export type DayColumnId = FixedDayColumnId | ComputerColumnId;

/** A synced computer's column, by its device id: safe in a CSS property name and a selector. */
export const computerColumnId = (deviceId: string): ComputerColumnId => `pc-${deviceId.replace(/[^\w-]/g, "_")}`;
export const isComputerColumn = (id: string): id is ComputerColumnId => /^pc-[\w-]+$/.test(id);

export type DayColumnsPreference = {
  /** Every column, left to right, including hidden ones and devices without time today. */
  readonly order: readonly DayColumnId[];
  readonly hidden: readonly DayColumnId[];
  /** Each computer's activity cards in a column of its own instead of one column for all. */
  readonly split?: boolean;
  /** Relative widths; the columns shown on a day share the whole width in these proportions. */
  readonly weight: Readonly<Record<DayColumnId, number>>;
};

/** One shown column: where it starts and how wide it is, as shares of the width beside the hour rail. */
export type DayColumnPlace = { readonly id: DayColumnId; readonly start: number; readonly size: number };

export const DAY_COLUMNS_STORAGE_KEY = "drifty.dayColumns.v1";

/** Without a device column this is the settled 65 / 35 split (owner decision 2026-10-20). */
export const DEFAULT_DAY_COLUMNS: DayColumnsPreference = {
  order: DAY_COLUMN_IDS,
  hidden: [],
  weight: { flow: 65, activity: 35, phone: 18, tablet: 18 },
};

/** The least width a column keeps, whether it is dragged there or the window narrows. */
const MIN_REM: Readonly<Record<FixedDayColumnId, number>> = { flow: 14, activity: 9, phone: 4, tablet: 4 };
export const dayColumnMinRem = (id: DayColumnId): number => (isComputerColumn(id) ? MIN_REM.activity : MIN_REM[id]);
export const dayColumnDefaultWeight = (id: DayColumnId): number => DEFAULT_DAY_COLUMNS.weight[isComputerColumn(id) ? "activity" : id];

const isColumnId = (value: unknown): value is DayColumnId => DAY_COLUMN_IDS.some((id) => id === value) || (typeof value === "string" && isComputerColumn(value));

/** The choice with a place for these computers: one not placed before stands after the activity cards. */
export function withComputerColumns(preference: DayColumnsPreference, ids: readonly ComputerColumnId[]): DayColumnsPreference {
  const missing = ids.filter((id) => !preference.order.includes(id));
  if (missing.length === 0) return preference;
  const order = [...preference.order];
  const after = order.reduce((last, id, index) => (id === "activity" || isComputerColumn(id) ? index : last), -1);
  order.splice(after + 1, 0, ...missing);
  return { ...preference, order, weight: { ...preference.weight, ...Object.fromEntries(missing.map((id) => [id, dayColumnDefaultWeight(id)])) } };
}

/** A stored choice made whole: unknown or repeated columns dropped, missing ones added at the end. */
export function parseDayColumns(raw: string | null): DayColumnsPreference {
  if (!raw) return DEFAULT_DAY_COLUMNS;
  try {
    const stored = JSON.parse(raw) as { order?: unknown; hidden?: unknown; split?: unknown; weight?: Record<string, unknown> } | null;
    const known = (value: unknown) => (Array.isArray(value) ? [...new Set(value.filter(isColumnId))] : []);
    const order = known(stored?.order);
    const weight = { ...DEFAULT_DAY_COLUMNS.weight };
    for (const id of new Set<DayColumnId>([...DAY_COLUMN_IDS, ...order])) {
      if (isComputerColumn(id)) weight[id] = dayColumnDefaultWeight(id);
      const value = stored?.weight?.[id];
      if (typeof value === "number" && Number.isFinite(value) && value > 0) weight[id] = value;
    }
    return { order: [...order, ...DAY_COLUMN_IDS.filter((id) => !order.includes(id))], hidden: known(stored?.hidden), weight, ...(stored?.split === true ? { split: true } : {}) };
  } catch {
    return DEFAULT_DAY_COLUMNS;
  }
}

/** The columns a day shows. Hiding never empties the timeline: with nothing left it shows the usual two. */
export function shownDayColumns(preference: DayColumnsPreference, available: readonly DayColumnId[]): readonly DayColumnId[] {
  const shown = preference.order.filter((id) => available.includes(id) && !preference.hidden.includes(id));
  return shown.length > 0 ? shown : preference.order.filter((id) => id === "flow" || id === "activity");
}

export function placeDayColumns(preference: DayColumnsPreference, shown: readonly DayColumnId[]): DayColumnPlace[] {
  const total = shown.reduce((sum, id) => sum + preference.weight[id], 0);
  let start = 0;
  return shown.map((id) => {
    const size = preference.weight[id] / total;
    const place = { id, start, size };
    start += size;
    return place;
  });
}

/**
 * The choice as this much room can show it. Widths are kept as shares, so a column made narrow in a
 * wide window would shrink to a sliver in a small one: a column under its least width takes it, and
 * the others split what is left as chosen. The same object comes back when every column has room.
 */
export function fitDayColumns(preference: DayColumnsPreference, shown: readonly DayColumnId[], roomRem: number): DayColumnsPreference {
  const least = shown.reduce((sum, id) => sum + dayColumnMinRem(id), 0);
  if (!(roomRem > 0) || !Number.isFinite(roomRem)) return preference;
  const held = new Set<DayColumnId>(least >= roomRem ? shown : []);
  for (let grew = held.size === 0; grew;) {
    grew = false;
    const free = shown.filter((id) => !held.has(id));
    const room = roomRem - [...held].reduce((sum, id) => sum + dayColumnMinRem(id), 0);
    const total = free.reduce((sum, id) => sum + preference.weight[id], 0);
    for (const id of free) {
      if (preference.weight[id] / total * room < dayColumnMinRem(id) - 0.01) { held.add(id); grew = true; }
    }
  }
  if (held.size === 0) return preference;
  const free = shown.filter((id) => !held.has(id));
  const room = roomRem - [...held].reduce((sum, id) => sum + dayColumnMinRem(id), 0);
  const total = free.reduce((sum, id) => sum + preference.weight[id], 0);
  const chosen = shown.reduce((sum, id) => sum + preference.weight[id], 0);
  // On the scale of the chosen weights, so the columns not shown keep their proportion to these.
  const scale = chosen / (free.length > 0 ? roomRem : least);
  const weight = { ...preference.weight };
  for (const id of shown) weight[id] = scale * (held.has(id) ? dayColumnMinRem(id) : preference.weight[id] / total * room);
  return { ...preference, weight };
}

/** Puts a shown column at another place among the shown ones; the columns not shown keep their slots. */
export function moveDayColumn(preference: DayColumnsPreference, shown: readonly DayColumnId[], id: DayColumnId, toIndex: number): DayColumnsPreference {
  const next = shown.filter((other) => other !== id);
  next.splice(Math.min(Math.max(toIndex, 0), next.length), 0, id);
  if (next.every((other, index) => other === shown[index])) return preference;
  let taken = 0;
  return { ...preference, order: preference.order.map((slot) => (shown.includes(slot) ? next[taken++] : slot)) };
}

/** The place among the others whose start is nearest to a held column's: it changes as the column covers half a neighbour. */
export function dayColumnIndexAt(places: readonly DayColumnPlace[], id: DayColumnId, start: number): number {
  let slot = 0;
  let nearest = 0;
  places.filter((place) => place.id !== id).forEach(({ size }, index) => {
    const next = slot + size;
    if (start > (slot + next) / 2) nearest = index + 1;
    slot = next;
  });
  return nearest;
}

/**
 * Moves the edge between two neighbours: the first takes `share` of the width the two hold
 * together, within what each needs at least, so the other columns stay where they are.
 */
export function resizeDayColumns(
  preference: DayColumnsPreference,
  [first, second]: readonly [DayColumnId, DayColumnId],
  share: number,
  { firstMin, secondMin }: { readonly firstMin: number; readonly secondMin: number },
): DayColumnsPreference {
  const both = preference.weight[first] + preference.weight[second];
  // Too narrow for both: the edge rests where each gives up the same proportion.
  const kept = firstMin + secondMin >= 1 ? firstMin / (firstMin + secondMin) : Math.min(Math.max(share, firstMin), 1 - secondMin);
  return { ...preference, weight: { ...preference.weight, [first]: both * kept, [second]: both * (1 - kept) } };
}

export function setDayColumnHidden(preference: DayColumnsPreference, id: DayColumnId, hidden: boolean): DayColumnsPreference {
  const others = preference.hidden.filter((other) => other !== id);
  return { ...preference, hidden: hidden ? [...others, id] : others };
}

/** Shows each computer's cards apart, or all of them in one column. */
export function setDaySplit(preference: DayColumnsPreference, split: boolean): DayColumnsPreference {
  const { split: _, ...rest } = preference;
  // The shared column always comes back, whichever computers were hidden.
  return split ? { ...rest, split } : { ...rest, hidden: rest.hidden.filter((id) => id !== "activity") };
}

export function isDefaultDayColumns(preference: DayColumnsPreference): boolean {
  const usual = withComputerColumns(DEFAULT_DAY_COLUMNS, preference.order.filter(isComputerColumn));
  return !preference.split && preference.hidden.length === 0
    && usual.order.every((id, index) => preference.order[index] === id && preference.weight[id] === usual.weight[id]);
}

function readDayColumns(): DayColumnsPreference {
  try {
    return parseDayColumns(window.localStorage.getItem(DAY_COLUMNS_STORAGE_KEY));
  } catch {
    return DEFAULT_DAY_COLUMNS;
  }
}

export function useDayColumnsPreference(): readonly [DayColumnsPreference, (next: DayColumnsPreference) => void] {
  const [preference, setPreference] = useState(readDayColumns);
  const change = useCallback((next: DayColumnsPreference) => {
    setPreference(next);
    try {
      if (isDefaultDayColumns(next)) window.localStorage.removeItem(DAY_COLUMNS_STORAGE_KEY);
      else window.localStorage.setItem(DAY_COLUMNS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Keep the live choice without storage.
    }
  }, []);
  useEffect(() => {
    const follow = (event: StorageEvent) => {
      if (event.key === DAY_COLUMNS_STORAGE_KEY || event.key === null) setPreference(readDayColumns());
    };
    window.addEventListener("storage", follow);
    return () => window.removeEventListener("storage", follow);
  }, []);
  return [preference, change] as const;
}
