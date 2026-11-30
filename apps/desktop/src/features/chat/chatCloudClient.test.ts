import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), Channel: class {} }));

import { runChatCloudTurn, type ChatCloudModelKey } from "./chatCloudClient";

const CREDITS = { remaining: 900, granted: 1000, renewsAt: "2026-11-25T07:00:00.000Z" };

async function turnWithThinking(model: ChatCloudModelKey, thinking: string) {
  const bodies: Array<Record<string, unknown>> = [];
  const steps = [
    { content: [{ type: "thinking", thinking, signature: "sig" }, { type: "tool_use", id: "toolu_1", name: "summary", input: { day: "2026-10-25" } }], stopReason: "tool_use", charged: 3, credits: CREDITS },
    { content: [{ type: "text", text: "어제는 1시간 50분이 기록됐어요." }], stopReason: "end_turn", charged: 1.5, credits: CREDITS },
  ];
  const invoke = vi.fn(async (body: Record<string, unknown>) => {
    bodies.push(JSON.parse(JSON.stringify(body)) as Record<string, unknown>);
    return { status: 200, data: steps.shift() };
  });
  const result = await runChatCloudTurn({
    turnId: "turn-1", model, instructions: "Answer from records.", history: [], request: "어제 뭐 했어?", detail: "titles",
    runTool: async () => ({ text: "{\"ok\":true}", isError: false }),
    onProgress: () => undefined, isCancelled: () => false, invoke,
  });
  return { result, bodies };
}

describe("Drifty Cloud turns", () => {
  it("preserves a fixed failure code and HTTP status for support without parsing error text", async () => {
    await expect(runChatCloudTurn({ turnId: "turn-fixture", model: "sonnet", instructions: "", history: [], request: "Private question",
      detail: "safe", runTool: vi.fn(), onProgress: vi.fn(), isCancelled: () => false,
      invoke: async () => ({ status: 429, data: { code: "remote_error", error: "Private provider text" } }) }))
      .rejects.toMatchObject({ code: "remote_error", httpStatus: 429 });
  });
  it("shows Sonnet's updates between lookups but only returns Opus and Fable's thinking to the model", async () => {
    const sonnet = await turnWithThinking("sonnet", "어제 기록을 확인할게요.");
    expect(sonnet.result.notes).toEqual(["어제 기록을 확인할게요."]);
    for (const model of ["opus", "fable"] as const) {
      const { result, bodies } = await turnWithThinking(model, "Yesterday = 2026-10-25 (Sunday).");
      expect(bodies[0].recordToolsVersion).toBe(2);
      expect(result.notes).toEqual([]);
      expect(result.answer).toBe("어제는 1시간 50분이 기록됐어요.");
      expect(result.charged).toBe(4.5);
      // The signed thinking block still goes back unchanged with the tool result.
      const messages = bodies[1].messages as Array<{ role: string; content: unknown }>;
      expect(messages[1]).toEqual({ role: "assistant", content: [{ type: "thinking", thinking: "Yesterday = 2026-10-25 (Sunday).", signature: "sig" }, { type: "tool_use", id: "toolu_1", name: "summary", input: { day: "2026-10-25" } }] });
    }
  });
});

it.each([false, true])("keeps the eight-call window and accepts an earlier final answer from the server (early: %s)", async (early) => {
  const calls: Record<string, unknown>[] = [];
  const runTool = vi.fn(async () => ({ text: '{"data":{"recordedSeconds":6000}}', isError: false }));
  const result = await runChatCloudTurn({
    turnId: "turn-budget-fixture", model: "sonnet", instructions: "Answer from records.", history: [], request: "Compare all records.",
    detail: "safe", runTool, onProgress: vi.fn(), isCancelled: () => false,
    invoke: async (body) => {
      calls.push(body);
      return body.finalize === true || (early && body.step === 5)
        ? { status: 200, data: { content: [{ type: "text", text: "The checked records show 100 minutes." }], stopReason: "end_turn", turnCharged: 12, finalized: true } }
        : { status: 200, data: { content: [{ type: "tool_use", name: "summary", id: String(body.step), input: {} }], stopReason: "tool_use", charged: 2 } };
    },
  });
  expect(calls).toHaveLength(early ? 6 : 8);
  expect(runTool).toHaveBeenCalledTimes(early ? 5 : 7);
  const finalCall = calls[calls.length - 1];
  expect(finalCall.finalize).toBe(early ? undefined : true);
  if (!early) expect(JSON.stringify(finalCall.messages)).toContain("Finish now from the results already available");
  expect(result).toMatchObject({ charged: 12, limited: true, answer: "The checked records show 100 minutes." });
});
