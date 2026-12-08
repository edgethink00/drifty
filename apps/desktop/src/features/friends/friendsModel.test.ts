import { describe, expect, it } from "vitest";
import type { FriendEntry } from "./friendsModel";
import {
  alignFriendWeek,
  defaultComparisonFriendId,
  describeFriendGap,
  friendWeekDays,
  isFriendWeekStale,
  normalizeFriendCode,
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

  it("accepts a pasted invite link or a bare code", () => {
    expect(normalizeFriendCode("https://drifty.so/ko/gift/#pass=DRIFTY-3F9A2C7B1D")).toBe("DRIFTY-3F9A2C7B1D");
    expect(normalizeFriendCode("  drifty-3f9a 2c7b1d ")).toBe("DRIFTY-3F9A2C7B1D");
    expect(normalizeFriendCode("drifty.so/gift/?pass=DRIFTY%2D3F9A2C7B1D")).toBe("DRIFTY-3F9A2C7B1D");
    expect(normalizeFriendCode("")).toBeNull();
    expect(normalizeFriendCode("hi")).toBeNull();
    expect(normalizeFriendCode("<script>")).toBeNull();
  });
});

