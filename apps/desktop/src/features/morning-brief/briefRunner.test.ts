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
  it("asks the CLI once without tools and keeps the cited standup", async () => {
    const send = vi.fn<ChatClient["send"]>(async (_, line) => {
      line(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: JSON.stringify({ done: [{ title: "Watering reminders added", refs: ["t1"] }], next: [
        { title: "Write the reminder copy", why: "The agent said the copy is left.", open_signal: "Left: the reminder copy", waiting: "", refs: ["t1"] },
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
    expect(brief.done?.map((entry) => entry.title)).toEqual(["Watering reminders added"]);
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


describe("morning brief run on by default", () => {
  it("reads only the threads of the CLI that writes the list", async () => {
    const mixed: AgentThreadsResult = {
      threads: [
        { ...THREADS.threads[0], id: "c1", app: "claude", title: "Claude thread" },
        { ...THREADS.threads[0], id: "x1", app: "codex", title: "Codex thread" },
      ],
      sources: [],
    };
    const send = vi.fn<ChatClient["send"]>(async (_, line) => {
      line(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "{\"next\": []}" } }));
      line("{\"type\":\"turn.completed\"}");
      return { code: 0, cancelled: false, stderrTail: "" };
    });
    const brief = await generateMorningBrief({ ...input, apps: ["codex"] }, { client: client(send), getTimeline: async () => [], readThreads: async () => mixed });
    expect(send.mock.calls[0][0].prompt).toContain("Codex thread");
    expect(send.mock.calls[0][0].prompt).not.toContain("Claude thread");
    expect(brief.threadCount).toBe(1);
    const onlyClaude = await generateMorningBrief({ ...input, apps: ["codex"] }, { client: client(send), getTimeline: async () => [], readThreads: async () => ({ threads: [mixed.threads[0]], sources: [] }) });
    expect(onlyClaude.status).toBe("no_threads");
  });
});

