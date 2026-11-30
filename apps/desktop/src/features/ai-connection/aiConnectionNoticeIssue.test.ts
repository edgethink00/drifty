import { describe, expect, it } from "vitest";
import { aiConnectionNoticeIssue, aiIssueKindOrNull } from "./aiConnectionNoticeIssue";

describe("aiConnectionNoticeIssue", () => {
  it("speaks only for failures the person has to act on", () => {
    expect(aiConnectionNoticeIssue({ tone: "warning", issueKind: "network" })).toBe("network");
    expect(aiConnectionNoticeIssue({ tone: "error", issueKind: "authentication" })).toBe("authentication");
    expect(aiConnectionNoticeIssue({ tone: "error", issueKind: "credits" })).toBe("credits");
  });

  it("stays quiet for failures that resolve on their own", () => {
    expect(aiConnectionNoticeIssue({ tone: "warning", issueKind: "rate_limited" })).toBeNull();
    expect(aiConnectionNoticeIssue({ tone: "warning", issueKind: "unavailable" })).toBeNull();
  });

  it("leaves setup and plan states to the sidebar card and the Calendar recovery block", () => {
    expect(aiConnectionNoticeIssue({ tone: "error", issueKind: null })).toBeNull();
    expect(aiConnectionNoticeIssue({ tone: "warning", issueKind: null })).toBeNull();
    expect(aiConnectionNoticeIssue({ tone: "ok", issueKind: null })).toBeNull();
  });

  it("accepts only known issue kinds for the preview", () => {
    expect(aiIssueKindOrNull("credits")).toBe("credits");
    expect(aiIssueKindOrNull("nope")).toBeNull();
    expect(aiIssueKindOrNull(undefined)).toBeNull();
  });
});
