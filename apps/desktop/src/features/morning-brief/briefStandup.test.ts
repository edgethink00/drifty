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
const labels = { yesterday: "Yesterday (Thu, Dec 3)", today: "Today" };

describe("morning standup", () => {
  it("keeps today's work in one list, older lists' questions folded into their work, each item in its place", () => {
    const parts = standupParts(brief());
    expect(parts.done.map((entry) => entry.title)).toEqual(["1.25.4 released", "Team overview empty state merged"]);
    expect(parts.next.map((entry) => entry.position)).toEqual([1, 2, 3]);
    expect(parts.waiting).toEqual([]);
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
