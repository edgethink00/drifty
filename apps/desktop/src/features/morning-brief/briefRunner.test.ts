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
    expect(send.mock.calls[0][0].prompt).toContain("Yesterday runs from 12-01 04:00 to 12-02 04:00");
    expect(readThreads).toHaveBeenCalledWith(expect.any(Number), ["build-box"]);
    expect(getTimeline.mock.calls[0][0]).toEqual({ start: "2026-12-01T04:00:00", end: "2026-12-02T03:59:59" });
    expect(brief).toMatchObject({ day: "2026-12-02", sourceDay: "2026-12-01", status: "ready", threadCount: 1, hasActivity: false, failedHosts: ["build-box"] });
    expect(brief.items.map((item) => item.title)).toEqual(["Write the reminder copy"]);
    expect(brief.done?.map((entry) => entry.title)).toEqual(["Watering reminders added"]);
  });

  it("does not call a model with neither recent threads nor yesterday's activity", async () => {
    const send = vi.fn<ChatClient["send"]>();
    const brief = await generateMorningBrief(input, { client: client(send), getTimeline: async () => [], readThreads: async () => ({ threads: [], sources: [] }) });
    expect(send).not.toHaveBeenCalled();
    expect(brief.status).toBe("no_threads");
  });

  it("makes the standup from yesterday's activity alone, reading the two days before for work that went on", async () => {
    const send = vi.fn<ChatClient["send"]>(async (_, line) => {
      line(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: JSON.stringify({ done: [], next: [
        { title: "Interview notes", kind: "carried", why: "Worked on them yesterday and the day before.", signal: "also 30m on 1 earlier day", refs: ["c1"] },
      ] }) } }));
      line("{\"type\":\"turn.completed\"}");
      return { code: 0, cancelled: false, stderrTail: "" };
    });
    const notes = (day: string): ActivitySegment => ({
      id: day, startedAt: day + "T10:00:00", endedAt: day + "T10:30:00", durationSeconds: 1800, appName: "Notes", windowTitle: "Interview notes",
    } as ActivitySegment);
    const getTimeline = vi.fn(async (range: { start: string; end: string }): Promise<ActivitySegment[]> => [notes(range.start.slice(0, 10))]);
    const brief = await generateMorningBrief(input, { client: client(send), getTimeline, readThreads: async () => ({ threads: [], sources: [] }) });
    expect(getTimeline.mock.calls.map(([range]) => range.start.slice(0, 10))).toEqual(["2026-12-01", "2026-11-30", "2026-11-29"]);
    expect(send.mock.calls[0][0].prompt).toContain("There are no AI agent threads.");
    expect(send.mock.calls[0][0].prompt).toContain("counted: also 60m on 2 earlier days");
    expect(brief.items).toMatchObject([{ title: "Interview notes", kind: "carried", threads: [], screens: [{ app: "Notes", title: "Interview notes", minutes: 30 }] }]);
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

