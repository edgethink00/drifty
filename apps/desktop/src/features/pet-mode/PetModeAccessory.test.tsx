// @vitest-environment jsdom
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PetModeCat } from "./PetModeCat";
import { PET_ACCESSORY_PLACEMENTS } from "./PetModeAccessory";
import { PET_ACCESSORY_IDS } from "./petAccessories";
import {
  PET_MODE_GAIT_FRAME_COUNT,
  PET_MODE_LIFE_MOTION_FRAME_COUNT,
  PET_MODE_RUN_FRAME_COUNT,
} from "./petModeData";
import { PET_MODE_PRODUCTION_SIT_ARTWORK } from "./petModeSitVariant";

// public/pet-mode/paw holds f001..f017.
const PAW_FRAME_COUNT = 17;
const range = (count: number, prefix: string) => Array.from({ length: count }, (_, index) => `${prefix}:${index}`);

/** Every accessory frame key the shipped cat can draw. Dance (an opt-in beta, facing the viewer) has none. */
const SHIPPED_FRAMES = [
  "gaze",
  "still",
  "sleep",
  `sit:${PET_MODE_PRODUCTION_SIT_ARTWORK}`,
  "scruff",
  ...["drag", "release"].flatMap((context) => [`${context}-rest:still`, `${context}-rest:sit:${PET_MODE_PRODUCTION_SIT_ARTWORK}`]),
  ...range(PAW_FRAME_COUNT, "paw"),
  ...range(PET_MODE_RUN_FRAME_COUNT, "run"),
  ...range(PET_MODE_GAIT_FRAME_COUNT, "gait"),
  ...range(PET_MODE_LIFE_MOTION_FRAME_COUNT, "stretch"),
  ...range(PET_MODE_LIFE_MOTION_FRAME_COUNT, "tail"),
];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("pet accessories on the cat", () => {
  it.each(PET_ACCESSORY_IDS)("places %s on every frame the cat can show", (item) => {
    const placement = PET_ACCESSORY_PLACEMENTS[item];
    const missing = SHIPPED_FRAMES.filter((frame) => !placement.frames[frame]);
    expect(missing).toEqual([]);
    for (const frame of SHIPPED_FRAMES) expect(placement.frames[frame]?.m).toHaveLength(6);
  });

  // A head does not change size while the cat walks, runs or stretches. Fitting
  // each frame on its own let the hat grow and shrink by up to 18% between
  // neighbouring frames, which read as a flickering hat in motion.
  it.each(PET_ACCESSORY_IDS)("keeps %s one size through each animation", (item) => {
    const placement = PET_ACCESSORY_PLACEMENTS[item];
    for (const [prefix, count] of [["paw", PAW_FRAME_COUNT], ["run", PET_MODE_RUN_FRAME_COUNT], ["gait", PET_MODE_GAIT_FRAME_COUNT], ["stretch", PET_MODE_LIFE_MOTION_FRAME_COUNT], ["tail", PET_MODE_LIFE_MOTION_FRAME_COUNT]] as const) {
      const scales = range(count, prefix).map((frame) => {
        const [a, b] = placement.frames[frame]!.m;
        return Math.hypot(a!, b!);
      });
      expect({ prefix, spread: Math.max(...scales) / Math.min(...scales) - 1 }).toEqual({ prefix, spread: expect.closeTo(0, 2) });
    }
  });

  it("draws gap fill, multiplied shadow and hat inside the frame's own layer", () => {
    const { container } = render(<PetModeCat phase="idle" facing="left" pawFrame={0} coat="charcoal" accessory="santa-hat" publishHitRegion={false} />);
    const layer = container.querySelector(".pet-mode-cat__motion > .pet-mode-cat__accessory");
    expect(layer?.querySelector("[data-accessory-frame]")?.getAttribute("data-accessory-frame")).toBe("gaze");
    const images = Array.from(layer?.querySelectorAll("image") ?? []);
    expect(images.map((image) => image.getAttribute("href"))).toEqual([
      "/pet-mode/accessories/santa-hat/shadow.png",
      "/pet-mode/accessories/santa-hat/hat.png",
    ]);
    expect((images[0] as SVGImageElement).style.mixBlendMode).toBe("multiply");
  });

  it("draws nothing without an item", () => {
    const { container } = render(<PetModeCat phase="idle" facing="right" pawFrame={0} publishHitRegion={false} />);
    expect(container.querySelector(".pet-mode-cat__accessory")).toBeNull();
  });

  it("keeps glasses above an expression's redrawn face so the eyes stay behind the lenses", () => {
    const { container } = render(<PetModeCat phase="happy" facing="right" pawFrame={0} accessory="jazz-sunglasses" publishHitRegion={false} />);
    const glasses = container.querySelector(".pet-mode-cat__face-accessory [data-accessory='jazz-sunglasses']");
    expect(glasses).not.toBeNull();
    // Drawn after the expression, outside the body layer it would otherwise sit under.
    expect(glasses?.closest(".pet-mode-cat__motion")).toBeNull();
    const expression = container.querySelector(".pet-mode-cat__expression");
    expect(expression).not.toBeNull();
    expect(expression!.compareDocumentPosition(glasses!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // A hat stays in the body layer.
    const hat = render(<PetModeCat phase="happy" facing="right" pawFrame={0} accessory="santa-hat" publishHitRegion={false} />).container;
    expect(hat.querySelector(".pet-mode-cat__motion [data-accessory='santa-hat']")).not.toBeNull();
  });

  it("keeps the held and resting layers' items on their own timelines while dragging", () => {
    const { container } = render(<PetModeCat phase="drag" facing="right" pawFrame={0} accessory="santa-hat" dragPickupPose="sit" publishHitRegion={false} />);
    expect(container.querySelector(".pet-mode-cat__drag-pending-rest [data-accessory-frame]")?.getAttribute("data-accessory-frame"))
      .toBe(`drag-rest:sit:${PET_MODE_PRODUCTION_SIT_ARTWORK}`);
    const held = container.querySelector(".pet-mode-cat__accessory.pet-mode-cat__drag-pending-held");
    expect(held?.querySelector("[data-accessory-frame]")?.getAttribute("data-accessory-frame")).toBe("scruff");
  });

  it("swings with the walking head without being cut by its shoulder clip", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      json: vi.fn().mockResolvedValue({ frames: Array.from({ length: PET_MODE_GAIT_FRAME_COUNT }, () => "M0 0h10v10z"), cycleSeconds: 1 }),
    }));
    vi.stubGlobal("Image", class { src = ""; decode() { return Promise.resolve(); } });
    const { container } = render(<PetModeCat phase="walk" facing="right" pawFrame={0} frameOverride={4} accessory="santa-hat" publishHitRegion={false} />);
    const frame = await waitFor(() => {
      const node = container.querySelector(".pet-mode-cat__head-accessory [data-accessory-frame]");
      expect(node).not.toBeNull();
      return node!;
    });
    expect(frame.getAttribute("data-accessory-frame")).toBe("gait:4");
    expect(frame.closest("[clip-path]")).toBeNull();
  });

  it("keeps a body item on the walking torso instead of the swinging head", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      json: vi.fn().mockResolvedValue({ frames: Array.from({ length: PET_MODE_GAIT_FRAME_COUNT }, () => "M0 0h10v10z"), cycleSeconds: 1 }),
    }));
    vi.stubGlobal("Image", class { src = ""; decode() { return Promise.resolve(); } });
    const { container } = render(<PetModeCat phase="walk" facing="right" pawFrame={0} frameOverride={4} accessory="bee-wings" publishHitRegion={false} />);
    const frame = await waitFor(() => {
      const node = container.querySelector("[data-accessory='bee-wings'] [data-accessory-frame^='gait:']");
      expect(node).not.toBeNull();
      return node!;
    });
    expect(frame.getAttribute("data-accessory-frame")).toBe("gait:4");
    expect(frame.closest(".pet-mode-cat__head-motion")).toBeNull();
    expect(frame.closest(".pet-mode-cat__body-motion")).not.toBeNull();
  });

  it("leaves the dancing cat bare", () => {
    const { container } = render(<PetModeCat phase="dance" facing="right" pawFrame={0} frameOverride={1} accessory="santa-hat" publishHitRegion={false} />);
    expect(container.querySelector("[data-accessory-frame='dance:1']")?.hasAttribute("data-accessory-missing")).toBe(true);
    expect(container.querySelector(".pet-mode-cat__accessory image")).toBeNull();
  });
});
