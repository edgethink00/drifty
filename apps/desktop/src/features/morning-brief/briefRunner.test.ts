import type { ActivitySegment } from "@drifty/domain";
import { describe, expect, it, vi } from "vitest";
import type { ChatClient } from "../chat/chatClient";
import { BriefRunError, generateMorningBrief } from "./briefRunner";
import type { AgentThreadsResult } from "./briefTypes";

const THREADS: AgentThreadsResult = {
  threads: [{ app: "codex", id: "a", title: "Garden planner reminders", folder: "garden-planner", host: "local", turns: [
    { ts: "2026-12-01T09:00:00Z", user: "Add watering reminders", agent: "Added them. Left: the reminder copy." },
  ] }],
  sources: [{ host: "local", ok: true, threads: 1, message: null }, { host: "build-box", ok: false, threads: 0, message: "Could not connect over SSH." }],
};

function client(send: ChatClient["send"]): ChatClient {
  return { kind: "native", send, cancel: vi.fn(async () => {}), getStatus: vi.fn(), runTool: vi.fn() };
}

const input = { today: "2026-12-02", startOfDayMinutes: 240, provider: "codex" as const, language: "en" as const, sourceDayLabel: "Monday, December 1", sshHosts: ["build-box"] };

describe("morning brief run", () => {
  it("asks the CLI once without tools and keeps the cited items", async () => {
    const send = vi.fn<ChatClient["send"]>(async (_, line) => {
      line(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: JSON.stringify({ next: [
        { title: "Write the reminder copy", why: "The agent said the copy is left.", open_signal: "Left: the reminder copy", refs: ["t1"], prompt: "Write the copy." },
      ] }) } }));
      line("{\"type\":\"turn.completed\"}");
      return { code: 0, cancelled: false, stderrTail: "" };
    });
    const readThreads = vi.fn(async () => THREADS);
    const getTimeline = vi.fn(async (_range: { start: string; end: string }): Promise<ActivitySegment[]> => []);
    const brief = await generateMorningBrief(input, { client: client(send), getTimeline, readThreads, now: () => new Date("2026-12-02T07:00:00Z") });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toMatchObject({ provider: "codex", withoutTools: true, effort: "medium", detail: "safe" });
    expect(send.mock.calls[0][0]).not.toHaveProperty("model");
    expect(send.mock.calls[0][0].prompt).toContain("Garden planner reminders");
    expect(readThreads).toHaveBeenCalledWith(expect.any(Number), ["build-box"]);
    expect(getTimeline.mock.calls[0][0]).toEqual({ start: "2026-12-01T04:00:00", end: "2026-12-02T03:59:59" });
    expect(brief).toMatchObject({ day: "2026-12-02", sourceDay: "2026-12-01", status: "ready", threadCount: 1, hasActivity: false, failedHosts: ["build-box"] });
    expect(brief.items.map((item) => item.title)).toEqual(["Write the reminder copy"]);
  });

  it("does not call a model when there are no recent threads", async () => {
    const send = vi.fn<ChatClient["send"]>();
    const brief = await generateMorningBrief(input, { client: client(send), getTimeline: async () => [], readThreads: async () => ({ threads: [], sources: [] }) });
    expect(send).not.toHaveBeenCalled();
    expect(brief.status).toBe("no_threads");
  });

  it("names the CLI failure", async () => {
    const signedOut = client(async () => ({ code: 1, cancelled: false, stderrTail: "Not logged in. Run codex login." }));
    await expect(generateMorningBrief(input, { client: signedOut, getTimeline: async () => [], readThreads: async () => THREADS }))
      .rejects.toEqual(new BriefRunError("authentication"));
    const prose = client(async (_, line) => {
      line(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "Here are some thoughts." } }));
      line("{\"type\":\"turn.completed\"}");
      return { code: 0, cancelled: false, stderrTail: "" };
    });
    await expect(generateMorningBrief(input, { client: prose, getTimeline: async () => [], readThreads: async () => THREADS }))
      .rejects.toEqual(new BriefRunError("invalid_response"));
  });
});

