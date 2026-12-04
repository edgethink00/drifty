import { describe, expect, it } from "vitest";
import { standupParts, standupText } from "./briefStandup";
import type { BriefDay } from "./briefTypes";

const item = (title: string, waiting?: string) => ({ title, why: "Open.", openSignal: "", threads: [], activity: [], ...(waiting ? { waiting } : {}) });
const brief = (feedback: BriefDay["feedback"] = {}): BriefDay => ({
  day: "2026-12-04", sourceDay: "2026-12-03", generatedAt: "", provider: "codex", status: "ready", threadCount: 3, hasActivity: true,
  failedHosts: [], seenAt: null, feedback,
  done: [{ title: "1.25.4 released", threads: [], activity: [] }, { title: "Team overview empty state merged", threads: [], activity: [] }],
  items: [item("Recheck memory on the reporting Mac"), item("iPad summary before/after", "Approve the merge and version 1.1.0"), item("Achievement share copy", "First-person copy or the rule")],
});
const labels = { yesterday: "Yesterday (Thu, Dec 3)", today: "Today", waiting: "Waiting on me" };

describe("morning standup", () => {
  it("splits today's list into work and what waits on the person, keeping each item's place", () => {
    const parts = standupParts(brief());
    expect(parts.done.map((entry) => entry.title)).toEqual(["1.25.4 released", "Team overview empty state merged"]);
    expect(parts.next.map((entry) => entry.position)).toEqual([1]);
    expect(parts.waiting.map((entry) => entry.position)).toEqual([2, 3]);
  });

  it("copies the three parts as headed lists", () => {
    expect(standupText(brief(), labels)).toBe([
      "Yesterday (Thu, Dec 3)", "- 1.25.4 released", "- Team overview empty state merged", "",
      "Today", "- Recheck memory on the reporting Mac", "",
      "Waiting on me", "- Approve the merge and version 1.1.0", "- First-person copy or the rule",
    ].join("\n"));
  });

  it("leaves out items marked done or not useful, and parts left empty", () => {
    const text = standupText(brief({ "1": "done", "3": "not_useful", "2": "useful" }), labels);
    expect(text).not.toContain("Today");
    expect(text).not.toContain("Recheck memory");
    expect(text).toContain("- Approve the merge and version 1.1.0");
    expect(text).not.toContain("First-person copy or the rule");
    expect(standupText({ ...brief(), done: undefined, items: [] }, labels)).toBe("");
  });
});
