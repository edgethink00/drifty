import { describe, expect, it } from "vitest";
import { layoutNoticeStack, NOTICE_STACK_GAP, NOTICE_STACK_PEEK, orderNoticeStack } from "./noticeStackLayout";

describe("noticeStackLayout", () => {
  it("puts long-lived notices behind short ones, by rank, and short ones newest in front", () => {
    const order = orderNoticeStack([
      { id: "done", lane: "transient", rank: 0, seq: 1 },
      { id: "ai", lane: "persistent", rank: 30, seq: 0 },
      { id: "update-check", lane: "persistent", rank: 20, seq: 3 },
      { id: "undo", lane: "transient", rank: 0, seq: 4 },
    ] as const);
    expect(order.map(({ id }) => id)).toEqual(["update-check", "ai", "done", "undo"]);
  });

  it("stacks a deck: the front notice in full, the others 10px higher and smaller each, trimmed to its height", () => {
    const { placements, height } = layoutNoticeStack([121, 65], { open: false });
    expect(height).toBe(65);
    expect(placements[1]).toEqual({ y: 0, scale: 1, clipBottom: 0, behind: false, hidden: false });
    expect(placements[0]).toEqual({ y: 121 - 65 - NOTICE_STACK_PEEK, scale: 0.965, clipBottom: 56, behind: true, hidden: false });
  });

  it("opens into a column with the gap, front notice at the corner", () => {
    const { placements, height } = layoutNoticeStack([121, 65], { open: true });
    expect(placements.map(({ y }) => y)).toEqual([-(65 + NOTICE_STACK_GAP), 0]);
    expect(placements.every(({ behind }) => !behind)).toBe(true);
    expect(height).toBe(121 + NOTICE_STACK_GAP + 65);
  });

  it("shows at most four deep and never shrinks below 88%", () => {
    const { placements } = layoutNoticeStack([60, 60, 60, 60, 60, 60], { open: false });
    expect(placements.filter(({ hidden }) => hidden)).toHaveLength(2);
    expect(Math.min(...placements.map(({ scale }) => scale))).toBeGreaterThanOrEqual(0.88);
  });

  it("leaves a single notice where it is", () => {
    expect(layoutNoticeStack([80], { open: false }).placements).toEqual([{ y: 0, scale: 1, clipBottom: 0, behind: false, hidden: false }]);
    expect(layoutNoticeStack([], { open: false }).height).toBe(0);
  });
});
