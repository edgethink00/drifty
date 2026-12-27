import { describe, expect, it } from "vitest";
import { aiConnectionNoticeIssue, aiIssueKindOrNull } from "./aiConnectionNoticeIssue";

const confirmed = { disconnectConfirmed: true };

describe("aiConnectionNoticeIssue", () => {
  it("speaks only for failures the person has to act on", () => {
    expect(aiConnectionNoticeIssue({ tone: "warning", issueKind: "network" }, confirmed)).toBe("network");
    expect(aiConnectionNoticeIssue({ tone: "error", issueKind: "authentication" }, confirmed)).toBe("authentication");
    expect(aiConnectionNoticeIssue({ tone: "error", issueKind: "credits" }, confirmed)).toBe("credits");
  });

  it("waits for repeated checks before speaking for the network", () => {
    const once = { disconnectConfirmed: false };
    expect(aiConnectionNoticeIssue({ tone: "warning", issueKind: "network" }, once)).toBeNull();
    expect(aiConnectionNoticeIssue({ tone: "error", issueKind: "authentication" }, once)).toBe("authentication");
  });

  it("stays quiet for failures that resolve on their own", () => {
    expect(aiConnectionNoticeIssue({ tone: "warning", issueKind: "rate_limited" }, confirmed)).toBeNull();
    expect(aiConnectionNoticeIssue({ tone: "warning", issueKind: "unavailable" }, confirmed)).toBeNull();
  });

  it("leaves setup and plan states to the sidebar card and the Calendar recovery block", () => {
    expect(aiConnectionNoticeIssue({ tone: "error", issueKind: null }, confirmed)).toBeNull();
    expect(aiConnectionNoticeIssue({ tone: "warning", issueKind: null }, confirmed)).toBeNull();
    expect(aiConnectionNoticeIssue({ tone: "ok", issueKind: null }, confirmed)).toBeNull();
  });

  it("accepts only known issue kinds for the preview", () => {
    expect(aiIssueKindOrNull("credits")).toBe("credits");
    expect(aiIssueKindOrNull("nope")).toBeNull();
    expect(aiIssueKindOrNull(undefined)).toBeNull();
  });
});
