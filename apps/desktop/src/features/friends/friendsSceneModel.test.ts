import { describe, expect, it } from "vitest";
import type { FriendNewsItem } from "./friendsModel";
import { assignFriendCoats, FRIEND_COATS, latestNewsByPerson, towerHeight, sceneUnits, stretchSitPath, assignThingKinds, SELF_THING_KIND } from "./friendsSceneModel";

const news = (over: Partial<FriendNewsItem>): FriendNewsItem => ({
  id: "n", kind: "focus_run", friendId: "a", isMine: false, eventDate: "2026-12-27", updatedAt: "2026-12-27T01:00:00Z", value: 90, reactions: [], ...over,
}) as FriendNewsItem;

describe("friends scene", () => {
  it("keeps each friend's coat when the list changes order, and never the viewer's own", () => {
    const first = assignFriendCoats(["a", "b", "c"], "grey");
    const second = assignFriendCoats(["c", "a", "b"], "grey");
    expect([...second].sort()).toEqual([...first].sort());
    expect(new Set(first.values()).size).toBe(3);
    expect([...first.values()]).not.toContain("grey");
    expect(assignFriendCoats(Array.from({ length: 30 }, (_, i) => "f" + i), FRIEND_COATS[0]!).size).toBe(30);
  });

  it("shows one latest item a person, only from the chosen period, without first place", () => {
    const items = [
      news({ id: "old", updatedAt: "2026-12-26T01:00:00Z", eventDate: "2026-12-26" }),
      news({ id: "new" }),
      news({ id: "top", friendId: "b", kind: "weekly_top" }),
      news({ id: "mine", friendId: null, isMine: true, eventDate: "2026-12-26" }),
    ];
    expect([...latestNewsByPerson(items, "week", "2026-12-27")].map(([key, item]) => [key, item.id])).toEqual([["a", "new"], ["self", "mine"]]);
    expect([...latestNewsByPerson(items, "day", "2026-12-27").keys()]).toEqual(["a"]);
  });

  it("scales posts to the tallest and leaves no focus on the floor", () => {
    expect(towerHeight(0, 100)).toBe(0);
    expect(towerHeight(3600, 7200)).toBe(0.5);
    expect(towerHeight(60, 360000)).toBe(0.05);
    expect(towerHeight(0, 0)).toBe(0);
  });
});

describe("sceneUnits", () => {
  it("counts everyone in the one unit that keeps the tallest within reach", () => {
    expect(sceneUnits(12.5 * 3600, 14.3 * 3600, 36)).toEqual({ count: 25, topCount: 29, unit: 1800 });
    expect(sceneUnits(3600, 200 * 3600, 24).topCount).toBeLessThanOrEqual(24);
  });

  it("gives any focus one piece and none to nobody's", () => {
    expect(sceneUnits(120, 80 * 3600, 24).count).toBe(1);
    expect(sceneUnits(0, 0, 24)).toMatchObject({ count: 0, topCount: 0 });
  });
});

describe("stretchSitPath", () => {
  it("moves only what is ahead of the back", () => {
    expect(stretchSitPath("M20 10C30 11 70 12 80 13Z", 100)).toBe("M20 10C30 11 170 12 180 13Z");
  });
});

describe("assignThingKinds", () => {
  it("gives the first friends shapes of their own, whatever the order", () => {
    const kinds = assignThingKinds(["a", "b", "c", "d"]);
    const shapes = [...kinds.values()].map((kind) => kind % 5);
    expect(new Set([...shapes, SELF_THING_KIND]).size).toBe(5);
    expect(assignThingKinds(["d", "b", "a", "c"])).toEqual(kinds);
  });

  it("keeps ten friends in ten colours", () => {
    const ids = Array.from({ length: 10 }, (_, index) => "friend-" + index);
    expect(new Set(assignThingKinds(ids).values()).size).toBe(10);
  });
});
