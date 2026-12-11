import { describe, expect, it } from "vitest";
import type { FriendEntry, FriendNewsItem } from "./friendsModel";
import {
  alignFriendWeek,
  applyFriendReaction,
  defaultComparisonFriendId,
  describeFriendGap,
  describeFriendStreak,
  friendReactionDigest,
  friendTargetLabel,
  parseFriendTarget,
  friendWeekDays,
  isFriendWeekStale,
  normalizeFriendHandle,
  rankFriends,
  usualWeekSeconds,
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

  it("compares first with the friend just above, or just below for the leader", () => {
    const self = person("self", "Ari", [4], true);
    expect(defaultComparisonFriendId(rankFriends(self, [person("a", "A", [6]), person("b", "B", [5]), person("c", "C", [1])], END))).toBe("b");
    expect(defaultComparisonFriendId(rankFriends(self, [person("c", "C", [1]), person("d", "D", [2])], END))).toBe("d");
    expect(defaultComparisonFriendId(rankFriends(self, [], END))).toBeNull();
  });

  it("reads totals within a minute as even", () => {
    expect(describeFriendGap(3600, 3630)).toEqual({ kind: "tied" });
    expect(describeFriendGap(3600, 7200)).toEqual({ kind: "friendAhead", seconds: 3600 });
    expect(describeFriendGap(7200, 3600)).toEqual({ kind: "selfAhead", seconds: 3600 });
  });

  it("gives a usual week only after four weeks with enough tracked days", () => {
    const series = Array.from({ length: 30 }, (_, index) => {
      const day = new Date(Date.UTC(2026, 10, 9 + index)).toISOString().slice(0, 10);
      return { day, focus: 2 * H, drift: 0, neutral: 0 };
    });
    expect(usualWeekSeconds(series, END)).toBe(14 * H);
    const recentOnly = series.map((point, index) => (index < 20 ? { ...point, focus: 0 } : point));
    expect(usualWeekSeconds(recentOnly, END)).toBeNull();
    expect(usualWeekSeconds(null, END)).toBeNull();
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



describe("friend streaks, reactions and the reaction digest", () => {
  it("counts today locally once both reached an hour, and names who is still left", () => {
    expect(describeFriendStreak({ streakDays: 12, streakToday: false }, 3700, 1800)).toEqual({ days: 12, state: "friendLeft", selfRemainingSeconds: 0 });
    expect(describeFriendStreak({ streakDays: 12, streakToday: false }, 1800, 3700)).toEqual({ days: 12, state: "selfLeft", selfRemainingSeconds: 1800 });
    expect(describeFriendStreak({ streakDays: 12, streakToday: false }, 3600, 3600).days).toBe(13);
    expect(describeFriendStreak({ streakDays: 13, streakToday: true }, 0, 0)).toMatchObject({ days: 13, state: "kept" });
    expect(describeFriendStreak({}, 0, 0)).toMatchObject({ days: 0, state: "bothLeft" });
  });

  it("ranks by today alone when asked", () => {
    const end = "2026-12-08";
    const self: FriendEntry = { id: "self", displayName: "Ari", avatarUrl: null, days: [{ day: end, focusSeconds: 7200 }, { day: "2026-12-07", focusSeconds: 100 }], isSelf: true, updatedAt: null };
    const minji: FriendEntry = { id: "m", displayName: "Minji", avatarUrl: null, days: [{ day: "2026-12-07", focusSeconds: 36000 }, { day: end, focusSeconds: 600 }], isSelf: false, updatedAt: null };
    expect(rankFriends(self, [minji], end, "en", "week").map((entry) => entry.id)).toEqual(["m", "self"]);
    const today = rankFriends(self, [minji], end, "en", "day");
    expect(today.map((entry) => [entry.id, entry.totalSeconds])).toEqual([["self", 7200], ["m", 600]]);
  });

  const item = (reactions: FriendNewsItem["reactions"], myReaction: FriendNewsItem["myReaction"]): FriendNewsItem => ({
    id: "n", friendId: "m", isMine: false, displayName: "Minji", avatarUrl: null, kind: "daily_focus", value: 3, detail: null,
    eventDate: "2026-12-08", updatedAt: "2026-12-08T00:00:00Z", myReaction, reactions, reactors: null,
  });

  it("moves one's own reaction between counts", () => {
    const changed = applyFriendReaction(item([{ reaction: "clap", count: 2 }], "clap"), "fire");
    expect(changed.reactions).toEqual([{ reaction: "clap", count: 1 }, { reaction: "fire", count: 1 }]);
    expect(applyFriendReaction(changed, null).reactions).toEqual([{ reaction: "clap", count: 1 }]);
  });

  it("bundles new reactions to one's own news, newest first, leaving out muted friends", () => {
    const mine: FriendNewsItem = {
      ...item([], null),
      isMine: true,
      friendId: null,
      reactors: [
        { friendId: "a", name: "Seoyeon", reaction: "clap", at: "2026-12-08T07:00:00Z" },
        { friendId: "m", name: "Minji", reaction: "fire", at: "2026-12-08T09:00:00Z" },
        { friendId: "j", name: "Junho", reaction: "clap", at: "2026-12-07T07:00:00Z" },
        { friendId: "x", name: "Muted", reaction: "heart", at: "2026-12-08T10:00:00Z" },
      ],
    };
    const since = Date.parse("2026-12-08T00:00:00Z");
    expect(friendReactionDigest([mine], since, new Set(["x"]))).toEqual({
      total: 2,
      counts: [{ reaction: "clap", count: 1 }, { reaction: "fire", count: 1 }],
      names: ["Minji", "Seoyeon"],
    });
    expect(friendReactionDigest([mine], Date.parse("2026-12-09T00:00:00Z"))).toBeNull();
    expect(friendReactionDigest([item([], null)], null)).toBeNull();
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
