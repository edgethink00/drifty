import { describe, expect, it } from "vitest";
import { chatAnswerMarker, chatLookupOutcome, chatRecoveryFor, stripChatAnswerMarker } from "./chatOutcome";
import type { ChatToolStep } from "./chatTypes";

const summary: ChatToolStep = {
  id: "one", name: "summary", args: { day: "2026-11-30" }, status: "done", result: '{"data":{"recordedSeconds":0}}',
};

describe("chat outcomes", () => {
  it("distinguishes general replies, missing access, empty records and partial evidence", () => {
    expect(chatLookupOutcome([], null, false)).toBe("not_requested");
    expect(chatLookupOutcome([], null, true)).toBe("unavailable");
    expect(chatLookupOutcome([], "unavailable", false)).toBe("unavailable");
    expect(chatLookupOutcome([summary], null, true)).toBe("empty");
    expect(chatLookupOutcome([{ ...summary, status: "failed" }], null, true)).toBe("unavailable");
    expect(chatLookupOutcome([summary, { ...summary, name: "timeline", status: "failed" }], null, true)).toBe("partial");
    expect(chatLookupOutcome([{ ...summary, name: "timeline", status: "failed" }, summary], null, true)).toBe("partial");
    expect(chatLookupOutcome([{ ...summary, status: "failed" }, summary], null, true)).toBe("empty");
    expect(chatLookupOutcome([summary], "partial", true)).toBe("partial");
  });

  it("recovers the same period and filters regardless of argument order", () => {
    const failed = { ...summary, id: "failed", status: "failed" as const, args: { day: "2026-11-30", limit: 30 } };
    expect(chatLookupOutcome([failed, { ...summary, args: { day: "2026-11-29", limit: 30 } }], null, true)).toBe("partial");
    expect(chatLookupOutcome([failed, { ...summary, args: { day: "2026-11-30", limit: 10 } }], null, true)).toBe("partial");
    expect(chatLookupOutcome([failed, { ...summary, args: { limit: 30, day: "2026-11-30" } }], null, true)).toBe("empty");
  });

  it("keeps only allowlisted answer markers and hides their streaming fence", () => {
    const fence = "\u0060\u0060\u0060";
    expect(chatAnswerMarker("answer\n" + fence + "drifty-result\nexport_records\n" + fence)).toBe("export_records");
    expect(chatAnswerMarker("answer\n" + fence + "drifty-result\nunknown\n" + fence)).toBeNull();
    expect(stripChatAnswerMarker("answer\n" + fence + "drifty-result\npar")).toBe("answer");
  });

  it("classifies failures with enum values instead of reporting provider text", () => {
    expect(chatRecoveryFor("codex", "required MCP servers failed to initialize")).toBe("record_connection");
    expect(chatRecoveryFor("codex", "401 unauthorized")).toBe("sign_in");
    expect(chatRecoveryFor("codex", "requested model is not supported when using Codex with a ChatGPT account")).toBe("model");
    expect(chatRecoveryFor("claude", "failure", true)).toBe("organization");
    expect(chatRecoveryFor("claude", "private provider diagnostic")).toBe("provider");
  });
});
