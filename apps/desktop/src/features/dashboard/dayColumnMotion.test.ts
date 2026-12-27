// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { dayColumnPainter, springTowards } from "./dayColumnMotion";

describe("dayColumnPainter", () => {
  const box = (width: number) => ({ left: 0, width } as DOMRect);
  const page = () => {
    document.body.innerHTML = `<div class="your-day-rows"><div class="your-day-column-heads" style="column-gap: 12px">
      <button class="your-day-column-head" data-column="activity" style="--column-trail: var(--day-activity-trail)"></button></div>
      <div class="flow-chart-grid--hours-down"><div class="flow-chart-row--hour"></div><ol class="your-day-lane"></ol></div></div>`;
    const find = (selector: string) => document.querySelector<HTMLElement>(selector)!;
    vi.spyOn(find(".your-day-column-heads"), "getBoundingClientRect").mockReturnValue(box(1000));
    vi.spyOn(find(".flow-chart-grid--hours-down"), "getBoundingClientRect").mockReturnValue(box(1032));
    return { rows: find(".your-day-rows"), head: find(".your-day-column-head"), lane: find(".your-day-lane"), row: find(".flow-chart-row--hour") };
  };

  it("draws head, cards and chart at one place, and hands each back with the style it came with", () => {
    const { rows, head, lane, row } = page();
    const painter = dayColumnPainter(rows);
    painter.paint([{ id: "flow", start: 0, size: 0.6 }, { id: "activity", start: 0.6, size: 0.4 }]);
    expect([head.style.left, head.style.width]).toEqual(["612px", "388px"]);
    expect([lane.style.left, lane.style.width]).toEqual(["644px", "388px"]);
    expect(row.style.gridTemplateColumns).toBe("32px 0.00px repeat(var(--flow-row-count), minmax(0, 1fr)) 400.00px");
    expect(head.style.getPropertyValue("--column-trail")).toBe("0.00px");
    painter.clear();
    expect([head.style.left, lane.style.left, row.style.gridTemplateColumns]).toEqual(["", "", ""]);
    expect(head.style.getPropertyValue("--column-trail")).toBe("var(--day-activity-trail)");
  });

  it("opens the gap before a column as it leaves the rail", () => {
    const { rows, head } = page();
    const painter = dayColumnPainter(rows);
    const at = (start: number) => { painter.paint([{ id: "activity", start, size: 0.4 }]); return head.style.left; };
    expect([at(0), at(0.005), at(0.2)]).toEqual(["0px", "10px", "212px"]);
  });
});

describe("springTowards", () => {
  const travel = (damping: number, frame: number) => {
    const value = { at: 0, speed: 0 };
    let furthest = 0;
    for (let ms = 0; ms < 1200; ms += frame) { springTowards(value, 1, frame, { response: 0.34, damping }); furthest = Math.max(furthest, value.at); }
    return { end: value.at, furthest };
  };
  it("comes to rest without passing its place, unless it is meant to swing", () => {
    expect(travel(1, 16).end).toBeCloseTo(1, 3);
    expect(travel(1, 16).furthest).toBeLessThanOrEqual(1.0001);
    expect(travel(0.68, 16).furthest).toBeGreaterThan(1.02);
  });
  it("gets as far through late frames as through many", () => {
    const [few, many] = [48, 8].map((frame) => { const value = { at: 0, speed: 0 }; for (let ms = 0; ms < 96; ms += frame) springTowards(value, 1, frame, { response: 0.34, damping: 1 }); return value.at; });
    expect(few).toBeCloseTo(many, 2);
  });
});
