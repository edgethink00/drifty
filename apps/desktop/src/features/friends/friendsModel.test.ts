import { describe, expect, it } from "vitest";
import type { FriendEntry } from "./friendsModel";
import {
  alignFriendWeek,
  applyFriendCheer,
  friendTargetLabel,
  parseFriendTarget,
  friendWeekDays,
  isFriendWeekStale,
  normalizeFriendHandle,
  rankFriends,
} from "./friendsModel";

const END = "2026-12-08";
const H = 3600;

function person(id: string, name: string, hours: readonly number[], isSelf = false): FriendEntry {
  return {
    id,
    displayName: name,
    avatarUrl: null,
    days: friendWeekDays(END).map((day, index) => ({ day, focusSeconds: Math.round((hours[index] ?? 0) * H) })),
    isSelf,
    updatedAt: null,
  };
}

describe("friendsModel", () => {
  it("places a published week on the viewer's seven days, counting missing days as zero", () => {
    const week = alignFriendWeek([
      { day: "2026-12-01", focusSeconds: 5 * H },
      { day: "2026-12-03", focusSeconds: 2 * H },
      { day: "2026-12-08", focusSeconds: -10 },
    ], END);
    expect(week.map((day) => day.day)).toEqual(["2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08"]);
    expect(week.map((day) => day.focusSeconds)).toEqual([0, 2 * H, 0, 0, 0, 0, 0]);
  });

  it("ranks by this week's focus, shares a rank on a tie and puts the person first within it", () => {
    const self = person("self", "Ari", [2, 2], true);
    const standings = rankFriends(self, [person("b", "Bora", [3, 1]), person("c", "Chan", [5]), person("d", "Dana", [1])], END, "en");
    expect(standings.map((entry) => [entry.id, entry.rank])).toEqual([["c", 1], ["self", 2], ["b", 2], ["d", 4]]);
    expect(standings.find((entry) => entry.id === "c")?.diffFromSelfSeconds).toBe(H);
    expect(standings.find((entry) => entry.isSelf)?.diffFromSelfSeconds).toBeNull();
    expect(standings.find((entry) => entry.id === "d")?.activeDays).toBe(1);
  });

  it("marks a week published more than a day and a half ago as last updated", () => {
    const now = Date.parse("2026-12-08T12:00:00Z");
    expect(isFriendWeekStale("2026-12-08T01:00:00Z", now)).toBe(false);
    expect(isFriendWeekStale("2026-12-06T12:00:00Z", now)).toBe(true);
    expect(isFriendWeekStale(null, now)).toBe(false);
  });

  it("reads an ID as typed, with or without @, in any case", () => {
    expect(normalizeFriendHandle("  @Minji.K ")).toBe("minji.k");
    expect(normalizeFriendHandle("\uFF20junho_92")).toBe("junho_92");
    expect(normalizeFriendHandle("ari")).toBe("ari");
    for (const bad of ["", "ab", "a..b", ".ari", "ari.", "민지", "a b c", "x".repeat(21), "<script>"]) {
      expect(normalizeFriendHandle(bad)).toBeNull();
    }
  });
});



describe("periods and emoji", () => {
  it("ranks by today alone when asked", () => {
    const end = "2026-12-08";
    const self: FriendEntry = { id: "self", displayName: "Ari", avatarUrl: null, days: [{ day: end, focusSeconds: 7200 }, { day: "2026-12-07", focusSeconds: 100 }], isSelf: true, updatedAt: null };
    const minji: FriendEntry = { id: "m", displayName: "Minji", avatarUrl: null, days: [{ day: "2026-12-07", focusSeconds: 36000 }, { day: end, focusSeconds: 600 }], isSelf: false, updatedAt: null };
    expect(rankFriends(self, [minji], end, "en", "week").map((entry) => entry.id)).toEqual(["m", "self"]);
    const today = rankFriends(self, [minji], end, "en", "day");
    expect(today.map((entry) => [entry.id, entry.totalSeconds])).toEqual([["self", 7200], ["m", 600]]);
  });

  it("moves one's own emoji between the day's and the week's counts", () => {
    const before = { myReaction: "clap" as const, day: [{ reaction: "clap" as const, count: 1 }], week: [{ reaction: "clap" as const, count: 3 }] };
    const changed = applyFriendCheer(before, "fire");
    expect(changed).toEqual({ myReaction: "fire", day: [{ reaction: "fire", count: 1 }], week: [{ reaction: "clap", count: 2 }, { reaction: "fire", count: 1 }] });
    expect(applyFriendCheer(changed, null)).toEqual({ myReaction: null, day: [], week: [{ reaction: "clap", count: 2 }] });
  });
});

describe("parseFriendTarget", () => {
  it("reads an ID with or without @, and anything with a later @ as an email", () => {
    expect(parseFriendTarget(" @Minji.K ")).toEqual({ kind: "handle", handle: "minji.k" });
    expect(parseFriendTarget("＠minji")).toEqual({ kind: "handle", handle: "minji" });
    expect(parseFriendTarget(" Minji@Example.com ")).toEqual({ kind: "email", email: "minji@example.com" });
    expect(parseFriendTarget("minji＠example.com")).toEqual({ kind: "email", email: "minji@example.com" });
    expect(parseFriendTarget("minji@example")).toBeNull();
    expect(parseFriendTarget("ab")).toBeNull();
    expect(friendTargetLabel({ kind: "handle", handle: "minji.k" })).toBe("@minji.k");
    expect(friendTargetLabel({ kind: "email", email: "minji@example.com" })).toBe("minji@example.com");
  });
});
