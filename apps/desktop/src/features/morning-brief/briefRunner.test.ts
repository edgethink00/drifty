import type { ActivitySegment } from "@drifty/domain";
import { describe, expect, it, vi } from "vitest";
import type { ChatClient } from "../chat/chatClient";
import { BriefRunError, generateMorningBrief, pickSourceDay } from "./briefRunner";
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

const input = { today: "2026-12-02", startOfDayMinutes: 240, provider: "codex" as const, language: "en" as const, dayLabel: (day: string) => "Label " + day, sshHosts: ["build-box"] };

function segment(start: string, minutes: number): ActivitySegment {
  return { startedAt: start, endedAt: start, durationSeconds: minutes * 60, appName: "Editor" } as unknown as ActivitySegment;
}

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
    // Nothing recorded on any day: the brief still reads the day before.
    expect(getTimeline.mock.calls[0][0]).toEqual({ start: "2026-12-01T04:00:00", end: "2026-12-02T03:59:59" });
    expect(brief).toMatchObject({ day: "2026-12-02", sourceDay: "2026-12-01", status: "ready", threadCount: 1, hasActivity: false, failedHosts: ["build-box"] });
    expect(brief.items.map((item) => item.title)).toEqual(["Write the reminder copy"]);
    expect(brief.done?.map((entry) => entry.title)).toEqual(["Watering reminders added"]);
  });

  it("reads the last day with an hour recorded when the day before was a day off", async () => {
    const byDay: Record<string, ActivitySegment[]> = {
      "2026-12-06": [segment("2026-12-06T10:00:00", 20)],
      "2026-12-05": [],
      "2026-12-04": [segment("2026-12-04T10:00:00", 90)],
    };
    const getTimeline = vi.fn(async (range: { start: string; end: string }) => byDay[range.start.slice(0, 10)] ?? []);
    const picked = await pickSourceDay("2026-12-07", 240, getTimeline);
    expect(picked.sourceDay).toBe("2026-12-04");
    expect(picked.segments).toHaveLength(1);
    expect(getTimeline).toHaveBeenCalledTimes(3);
    expect((await pickSourceDay("2026-12-05", 240, getTimeline)).sourceDay).toBe("2026-12-04");
    // A week with nothing recorded falls back to the day before.
    expect((await pickSourceDay("2026-11-20", 240, async () => [])).sourceDay).toBe("2026-11-19");
  });

  it("makes a past day's brief from the threads as they were that morning", async () => {
    const send = vi.fn<ChatClient["send"]>(async (_, line) => {
      line(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: JSON.stringify({ done: [], next: [] }) } }));
      line(JSON.stringify({ type: "turn.completed" }));
      return { code: 0, cancelled: false, stderrTail: "" };
    });
    const readThreads = vi.fn(async () => THREADS);
    const getTimeline = async (range: { start: string; end: string }) => range.start.startsWith("2026-11-27") ? [segment("2026-11-27T10:00:00", 120)] : [];
    const untilMs = Date.parse("2026-11-30T04:00:00+09:00");
    const brief = await generateMorningBrief({ ...input, today: "2026-11-30", untilMs }, { client: client(send), getTimeline, readThreads });
    expect(brief).toMatchObject({ day: "2026-11-30", sourceDay: "2026-11-27" });
    expect(readThreads).toHaveBeenCalledWith(expect.any(Number), ["build-box"], untilMs);
    const prompt = send.mock.calls[0][0].prompt;
    expect(prompt).toContain("yesterday means Label 2026-11-27, the last day they worked");
    expect(prompt).toContain("# Yesterday's activity (Label 2026-11-27)");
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

