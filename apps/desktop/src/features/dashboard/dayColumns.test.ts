import { describe, expect, it } from "vitest";
import { DEFAULT_DAY_COLUMNS, isDefaultDayColumns, moveDayColumn, parseDayColumns, placeDayColumns, resizeDayColumns, setDayColumnHidden, shownDayColumns } from "./dayColumns";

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
});
