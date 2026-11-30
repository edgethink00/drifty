// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { measureRailItems, slideRailItems } from "./useRailMotion";

function row(top: () => number): HTMLElement {
  const item = document.createElement("button");
  item.className = "nav-item";
  item.getBoundingClientRect = () => ({ top: top(), left: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  return item;
}

describe("rail slide", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("measures only the menu rows", () => {
    document.body.innerHTML = '<aside><div class="sidebar-scroll"></div><div class="sidebar-foot"><button class="nav-item"></button></div></aside>';
    const menuRow = row(() => 40);
    document.querySelector(".sidebar-scroll")!.append(menuRow);
    const measured = measureRailItems(document.querySelector("aside")!);
    expect([...measured.entries()]).toEqual([[menuRow, 40]]);
  });

  it("starts each moved row where it was and slides it home", () => {
    let now = 100;
    const moved = row(() => now);
    const still = row(() => 300);
    document.body.append(moved, still);
    const before = new Map([[moved, 100], [still, 300]]);
    now = 154;

    const sliding = slideRailItems(before);

    expect(sliding).toEqual([moved]);
    expect(moved.style.translate).toBe("0 0");
    expect(moved.style.transition).toContain("translate");
    expect(still.style.translate).toBe("");
    moved.dispatchEvent(new Event("transitionend"));
    expect(moved.style.translate).toBe("");
    expect(moved.style.transition).toBe("");
  });

  it("skips rows that left the page", () => {
    const gone = row(() => 0);
    expect(slideRailItems(new Map([[gone, 50]]))).toEqual([]);
  });
});
