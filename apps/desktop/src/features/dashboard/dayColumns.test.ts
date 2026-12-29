import { describe, expect, it } from "vitest";
import { DEFAULT_DAY_COLUMNS, computerColumnId, dayColumnIndexAt, fitDayColumns, isDefaultDayColumns, moveDayColumn, parseDayColumns, placeDayColumns, resizeDayColumns, setDayColumnHidden, setDaySplit, shownDayColumns, withComputerColumns } from "./dayColumns";

const roomy = { firstMin: 0.1, secondMin: 0.1 };

describe("Your Day's columns", () => {
  it("keeps the settled 65 / 35 split on a day without a device column", () => {
    const places = placeDayColumns(DEFAULT_DAY_COLUMNS, shownDayColumns(DEFAULT_DAY_COLUMNS, ["flow", "activity"]));
    expect(places).toEqual([{ id: "flow", start: 0, size: 0.65 }, { id: "activity", start: 0.65, size: 0.35 }]);
  });

  it("adds a device's column beside the others and fills the width", () => {
    const places = placeDayColumns(DEFAULT_DAY_COLUMNS, shownDayColumns(DEFAULT_DAY_COLUMNS, ["flow", "activity", "phone"]));
    expect(places.map(({ id }) => id)).toEqual(["flow", "activity", "phone"]);
    expect(places[2].start + places[2].size).toBeCloseTo(1);
  });

  it("moves a column among the shown ones and keeps a device without time in its slot", () => {
    const shown = shownDayColumns(DEFAULT_DAY_COLUMNS, ["flow", "activity", "tablet"]);
    const moved = moveDayColumn(DEFAULT_DAY_COLUMNS, shown, "tablet", 0);
    expect(moved.order).toEqual(["tablet", "flow", "phone", "activity"]);
    expect(moveDayColumn(DEFAULT_DAY_COLUMNS, shown, "flow", 0)).toBe(DEFAULT_DAY_COLUMNS);
    expect(moveDayColumn(DEFAULT_DAY_COLUMNS, shown, "flow", 99).order[3]).toBe("flow");
  });

  it("gives a held column the place its own start is nearest to", () => {
    const places = [{ id: "flow", start: 0, size: 0.6 }, { id: "activity", start: 0.6, size: 0.3 }, { id: "phone", start: 0.9, size: 0.1 }] as const;
    expect([0.9, 0.76, 0.74, 0.31, 0.29, 0].map((start) => dayColumnIndexAt(places, "phone", start))).toEqual([2, 2, 1, 1, 0, 0]);
    expect([0, 0.14, 0.16, 0.34, 0.36, 0.4].map((start) => dayColumnIndexAt(places, "flow", start))).toEqual([0, 0, 1, 1, 2, 2]);
  });

  it("resizes only the two neighbours of an edge, within their least widths", () => {
    const next = resizeDayColumns(DEFAULT_DAY_COLUMNS, ["flow", "activity"], 0.4, roomy);
    expect(next.weight.flow).toBeCloseTo(40);
    expect(next.weight.activity).toBeCloseTo(60);
    expect(next.weight.phone).toBe(18);
    expect(resizeDayColumns(DEFAULT_DAY_COLUMNS, ["flow", "activity"], 0, roomy).weight.flow).toBeCloseTo(10);
    expect(resizeDayColumns(DEFAULT_DAY_COLUMNS, ["flow", "activity"], 0.9, { firstMin: 0.9, secondMin: 0.6 }).weight.flow).toBeCloseTo(60);
  });

  it("never leaves the timeline empty", () => {
    const phoneOnly = ["flow", "activity"].reduce((current, id) => setDayColumnHidden(current, id as "flow", true), DEFAULT_DAY_COLUMNS);
    expect(shownDayColumns(phoneOnly, ["flow", "activity", "phone"])).toEqual(["phone"]);
    expect(shownDayColumns(phoneOnly, ["flow", "activity"])).toEqual(["flow", "activity"]);
  });

  it("repairs a stored choice and falls back to the default", () => {
    expect(parseDayColumns("not json")).toBe(DEFAULT_DAY_COLUMNS);
    expect(parseDayColumns("null")).toEqual(DEFAULT_DAY_COLUMNS);
    const parsed = parseDayColumns(JSON.stringify({ order: ["phone", "phone", "watch", "flow"], hidden: ["watch", "flow"], weight: { flow: -3, activity: 50, phone: "wide" } }));
    expect(parsed.order).toEqual(["phone", "flow", "activity", "tablet"]);
    expect(parsed.hidden).toEqual(["flow"]);
    expect(parsed.weight).toEqual({ flow: 65, activity: 50, phone: 18, tablet: 18 });
    expect(isDefaultDayColumns(parsed)).toBe(false);
    expect(isDefaultDayColumns(DEFAULT_DAY_COLUMNS)).toBe(true);
  });

  it("keeps a column narrowed in a wide window readable in a small one, and the chosen widths for later", () => {
    const all = ["flow", "activity", "phone", "tablet"] as const;
    const narrowed = { ...DEFAULT_DAY_COLUMNS, weight: { ...DEFAULT_DAY_COLUMNS.weight, flow: 92, activity: 8 } };
    expect(fitDayColumns(narrowed, all, 160)).toBe(narrowed);
    const places = placeDayColumns(fitDayColumns(narrowed, all, 45), all);
    expect(places.map(({ size }) => Math.round(size * 45 * 10) / 10)).toEqual([25.9, 9, 5.1, 5.1]);
    expect(narrowed.weight.activity).toBe(8);
  });

  it("shares a window too small for every least width in proportion to them", () => {
    const all = ["flow", "activity", "phone", "tablet"] as const;
    const places = placeDayColumns(fitDayColumns(DEFAULT_DAY_COLUMNS, all, 20), all);
    expect(places.map(({ size }) => Math.round(size * 31))).toEqual([14, 9, 4, 4]);
  });

  it("leaves the default widths as they are at the smallest window", () => {
    expect(fitDayColumns(DEFAULT_DAY_COLUMNS, ["flow", "activity", "phone", "tablet"], 35.5)).toBe(DEFAULT_DAY_COLUMNS);
  });

  it("gives each synced computer a column after the activity cards, and keeps where it was put", () => {
    const pc = computerColumnId("pc:1"), air = computerColumnId("air");
    const placed = withComputerColumns(setDaySplit(DEFAULT_DAY_COLUMNS, true), [pc, air]);
    expect(placed.order).toEqual(["flow", "activity", "pc-pc_1", "pc-air", "phone", "tablet"]);
    expect(placed.weight[pc]).toBe(DEFAULT_DAY_COLUMNS.weight.activity);
    const moved = moveDayColumn(placed, ["flow", "activity", pc, air], air, 0);
    const stored = parseDayColumns(JSON.stringify(moved));
    expect(stored).toEqual(moved);
    expect(withComputerColumns(stored, [air])).toBe(stored);
    expect(isDefaultDayColumns(stored)).toBe(false);
    expect(isDefaultDayColumns(setDaySplit(placed, false))).toBe(true);
  });

  it("brings the shared activity column back when the computers are put together", () => {
    const hidden = setDayColumnHidden(setDaySplit(DEFAULT_DAY_COLUMNS, true), "activity", true);
    expect(setDaySplit(hidden, false)).toEqual(DEFAULT_DAY_COLUMNS);
  });
});
