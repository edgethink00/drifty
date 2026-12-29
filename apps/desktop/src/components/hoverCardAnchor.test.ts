import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAnchoredHoverPosition } from "./hoverCardAnchor";

const box = (left: number, top: number, width: number, height: number) => ({ left, top, right: left + width, bottom: top + height });

describe("getAnchoredHoverPosition", () => {
  beforeEach(() => vi.stubGlobal("window", { innerWidth: 1000, innerHeight: 800 }));
  afterEach(() => vi.unstubAllGlobals());

  it("centres a card under its element", () => {
    expect(getAnchoredHoverPosition(box(400, 100, 40, 80), "below", 200, 120)).toEqual({ left: 320, top: 188 });
  });

  it("keeps the left edge for cards of different widths", () => {
    const chip = box(300, 80, 90, 24);
    expect(getAnchoredHoverPosition(chip, "below-start", 192, 94)).toEqual({ left: 300, top: 112 });
    expect(getAnchoredHoverPosition(chip, "below-start", 217, 150)).toEqual({ left: 300, top: 112 });
  });

  it("opens above only when there is no room below", () => {
    expect(getAnchoredHoverPosition(box(400, 700, 40, 40), "below", 200, 120)).toEqual({ left: 320, top: 572 });
  });

  it("puts a card beside its block and changes side where the window ends", () => {
    expect(getAnchoredHoverPosition(box(100, 300, 90, 40), "beside", 280, 130)).toEqual({ left: 198, top: 300 });
    expect(getAnchoredHoverPosition(box(800, 300, 90, 40), "beside", 280, 130)).toEqual({ left: 512, top: 300 });
  });

  it("keeps the card inside the window at its edges", () => {
    expect(getAnchoredHoverPosition(box(960, 20, 30, 20), "below", 200, 120).left).toBe(784);
    expect(getAnchoredHoverPosition(box(0, 20, 30, 20), "below", 200, 120).left).toBe(16);
    expect(getAnchoredHoverPosition(box(100, 760, 90, 30), "beside", 280, 130).top).toBe(654);
  });
});
