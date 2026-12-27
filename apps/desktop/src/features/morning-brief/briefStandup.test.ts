import { describe, expect, it } from "vitest";
import { standupParts, standupText } from "./briefStandup";
import type { BriefDay } from "./briefTypes";
import { layOutLabels } from "./MorningBriefStandup";

const item = (title: string) => ({ title, why: "Open.", openSignal: "", threads: [], activity: [] });
const brief = (feedback: BriefDay["feedback"] = {}): BriefDay => ({
  day: "2026-12-04", sourceDay: "2026-12-03", generatedAt: "", provider: "codex", status: "ready", threadCount: 3, hasActivity: true,
  failedHosts: [], seenAt: null, feedback,
  done: [
    { title: "1.25.4 released", threads: [], activity: [], screens: [{ app: "Terminal", site: "", title: "release", minutes: 40, lastAt: "2026-12-03T15:10:00" }] },
    { title: "Team overview empty state merged", threads: [{ app: "codex", title: "Team overview", folder: "drifty", host: "local", turnTimes: ["2026-12-03T18:20:00"] }], activity: [] },
  ],
  items: [item("Recheck memory on the reporting Mac"), item("iPad summary before/after"), item("Achievement share copy")],
});
const labels = { yesterday: "Yesterday (Thu, Dec 3)", today: "Today" };

describe("morning standup", () => {
  it("keeps today's work in one list, each item in its place", () => {
    const parts = standupParts(brief());
    expect(parts.done.map((entry) => entry.title)).toEqual(["1.25.4 released", "Team overview empty state merged"]);
    expect(parts.next.map((entry) => entry.position)).toEqual([1, 2, 3]);
    expect(Object.keys(parts)).toEqual(["done", "next"]);
  });

  it("lists as done only work with a time inside yesterday, from the day's start to the next one", () => {
    const thread = (turnTimes: string[]) => [{ app: "codex" as const, title: "t", folder: "drifty", host: "local", turnTimes }];
    const day = { ...brief(), done: [
      ...(brief().done ?? []),
      // The night before: 01:30 on December 3 still belongs to December 2.
      { title: "Night before", threads: thread(["2026-12-03T01:30:00"]), activity: [] },
      // Past midnight, inside December 3's day.
      { title: "Late night", threads: thread(["2026-12-03T23:50:00", "2026-12-04T01:40:00"]), activity: [] },
      // Stored with no time at all.
      { title: "No time", threads: [], activity: ["Pricing"] },
    ] };
    expect(standupParts(day).done.map((entry) => entry.title)).toEqual(["1.25.4 released", "Team overview empty state merged", "Late night"]);
    expect(standupText(day, labels)).not.toContain("Night before");
    expect(standupText(day, labels)).not.toContain("No time");
  });

  it("copies yesterday and today as headed lists", () => {
    expect(standupText(brief(), labels)).toBe([
      "Yesterday (Thu, Dec 3)", "- 1.25.4 released", "- Team overview empty state merged", "",
      "Today", "- Recheck memory on the reporting Mac", "- iPad summary before/after", "- Achievement share copy",
    ].join("\n"));
  });

  it("leaves out items marked done or not useful, and parts left empty", () => {
    const text = standupText(brief({ "1": "done", "3": "not_useful", "2": "useful" }), labels);
    expect(text).not.toContain("Recheck memory");
    expect(text).toContain("- iPad summary before/after");
    expect(text).not.toContain("Achievement share copy");
    expect(standupText({ ...brief(), done: undefined, items: [] }, labels)).toBe("");
  });
});

describe("ribbon labels", () => {
  it("keeps every label inside the ribbon, in order and apart, pulling the last ones up from its end", () => {
    // Three stops bunched at the bottom of a 300px ribbon, 40px labels.
    const tops = layOutLabels([100, 290, 295], [40, 40, 40], 300);
    expect(tops[2] + 40).toBeLessThanOrEqual(300);
    expect(tops[1] + 40).toBeLessThanOrEqual(tops[2]);
    expect(tops[0] + 40).toBeLessThanOrEqual(tops[1]);
    expect(tops[0]).toBe(88);
    // A first stop at the very top does not lift its label above the ribbon.
    expect(layOutLabels([0], [40], 300)).toEqual([0]);
  });

  it("runs past the end only when the labels cannot all fit, from the top down", () => {
    expect(layOutLabels([10, 20, 30], [60, 60, 60], 120)).toEqual([0, 70, 140]);
  });
});
