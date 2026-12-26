import { describe, expect, it } from "vitest";
import type { ActivitySegment } from "@drifty/domain";
import {
  buildClassificationSourceDeleteScope,
  classificationSourceExclusion,
  movedSourceProductivity,
  sourceMenuPlacement,
} from "./classificationSourceActions";

function segment(overrides: Partial<ActivitySegment>): ActivitySegment {
  return {
    id: "1",
    startedAt: "2026-12-11T09:00:00.000Z",
    endedAt: "2026-12-11T09:10:00.000Z",
    durationSeconds: 600,
    appName: "Notes",
    platform: "macos",
    source: "nsworkspace",
    ...overrides,
  } as ActivitySegment;
}

const VIEWPORT = { width: 1200, height: 800 };
const MENU = { width: 200, height: 120 };

describe("moving a source", () => {
  const mix = { productivityMix: [
    { productivity: "neutral" as const, totalSeconds: 60, ratio: 0.1 },
    { productivity: "drift" as const, totalSeconds: 540, ratio: 0.9 },
  ] };

  it("takes the target category's own productivity when the user set one", () => {
    expect(movedSourceProductivity("learning", mix, { categoryProductivity: { learning: "focus" } }, "neutral")).toBe("focus");
  });

  it("otherwise keeps the productivity most of the source's time had", () => {
    expect(movedSourceProductivity("learning", mix, {}, "neutral")).toBe("drift");
    expect(movedSourceProductivity("learning", null, {}, "neutral")).toBe("neutral");
  });
});

describe("what deleting a source can reach", () => {
  it("offers a site's whole history and its don't-record rule", () => {
    const exclusion = classificationSourceExclusion(segment({ appName: "Safari", browserName: "Safari", siteDomain: "www.example.org" }));
    expect(exclusion?.target).toMatchObject({ kind: "site", name: "example.org" });
    expect(exclusion?.historyQuery).toEqual({ name: "example.org", bundleId: null, siteDomain: "example.org" });
  });

  it("never offers a browser without a site, whose app name covers every site", () => {
    expect(classificationSourceExclusion(segment({ appName: "Safari", browserName: "Safari", siteDomain: null }))).toBeNull();
  });

  it("offers an app by its name and bundle id", () => {
    const exclusion = classificationSourceExclusion(segment({ appName: "Notes", bundleId: "com.example.notes" }));
    expect(exclusion?.historyQuery).toEqual({ name: "Notes", bundleId: "com.example.notes" });
  });

  it("counts only this computer's records as deletable", () => {
    const scope = buildClassificationSourceDeleteScope([
      segment({ id: "local-1" }),
      segment({ id: "remote-1", deviceId: "device-b" }),
      segment({ id: "local-2" }),
    ]);
    expect(scope.localCount).toBe(2);
    expect(scope.syncedCount).toBe(1);
  });
});

describe("source menu placement", () => {
  it("opens at the pointer and flips to stay inside the window", () => {
    expect(sourceMenuPlacement({ kind: "point", x: 300, y: 200 }, MENU, 216, VIEWPORT)).toMatchObject({ left: 300, top: 200, origin: "top left" });
    expect(sourceMenuPlacement({ kind: "point", x: 1150, y: 760 }, MENU, 216, VIEWPORT)).toMatchObject({ left: 950, top: 640, origin: "bottom right" });
  });

  it("hangs under a button's trailing edge and opens above it near the bottom", () => {
    const below = sourceMenuPlacement({ kind: "rect", left: 500, right: 520, top: 300, bottom: 320 }, MENU, 216, VIEWPORT);
    expect(below).toMatchObject({ left: 320, top: 324, origin: "top right" });
    const above = sourceMenuPlacement({ kind: "rect", left: 500, right: 520, top: 740, bottom: 760 }, MENU, 216, VIEWPORT);
    expect(above).toMatchObject({ top: 616, origin: "bottom right" });
  });

  it("opens the category list on the side with room", () => {
    expect(sourceMenuPlacement({ kind: "point", x: 300, y: 200 }, MENU, 216, VIEWPORT).submenuSide).toBe("right");
    expect(sourceMenuPlacement({ kind: "point", x: 900, y: 200 }, MENU, 216, VIEWPORT).submenuSide).toBe("left");
  });
});
