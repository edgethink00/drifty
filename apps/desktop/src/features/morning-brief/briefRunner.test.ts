import type { ActivitySegment } from "@drifty/domain";
import { describe, expect, it, vi } from "vitest";
import type { ChatClient } from "../chat/chatClient";
import { BriefCloudError } from "./briefCloudClient";
import { BriefRunError, briefDaysMissingRecords, generateMorningBrief } from "./briefRunner";
import type { AgentThreadsResult, BriefProgress } from "./briefTypes";

const THREADS: AgentThreadsResult = {
  threads: [{ app: "codex", id: "a", title: "Garden planner reminders", folder: "garden-planner", host: "local", turns: [
    { ts: "2026-12-01T09:00:00Z", user: "Add watering reminders", agent: "Added them. Left: the reminder copy." },
  ] }],
  sources: [{ host: "local", ok: true, threads: 1, message: null }, { host: "build-box", ok: false, threads: 0, message: "Could not connect over SSH." }],
};

function client(send: ChatClient["send"]): ChatClient {
  return { kind: "native", send, cancel: vi.fn(async () => {}), getStatus: vi.fn(), runTool: vi.fn() };
}

const input = { today: "2026-12-02", startOfDayMinutes: 240, provider: "codex" as const, language: "en" as const, dayLabel: (day: string) => day === "2026-12-01" ? "Monday, December 1" : day, sshHosts: ["build-box"] };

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
    const mail = (day: string): ActivitySegment => ({
      id: day + "m", startedAt: day + "T11:00:00", endedAt: day + "T11:40:00", durationSeconds: 2400, appName: "Mail", windowTitle: "Inbox",
    } as ActivitySegment);
    // The day before has over an hour recorded, so it is the day read.
    const getTimeline = vi.fn(async (range: { start: string; end: string }): Promise<ActivitySegment[]> => {
      const day = range.start.slice(0, 10);
      return day === "2026-12-01" ? [notes(day), mail(day)] : [notes(day)];
    });
    const brief = await generateMorningBrief(input, { client: client(send), getTimeline, readThreads: async () => ({ threads: [], sources: [] }) });
    expect(getTimeline.mock.calls.map(([range]) => range.start.slice(0, 10))).toEqual(["2026-12-01", "2026-11-30", "2026-11-29"]);
    expect(send.mock.calls[0][0].prompt).toContain("There are no AI agent threads.");
    expect(send.mock.calls[0][0].prompt).toContain("counted: also 60m on 2 earlier days");
    expect(brief.items).toMatchObject([{ title: "Interview notes", kind: "carried", threads: [], screens: [{ app: "Notes", title: "Interview notes", minutes: 30 }] }]);
  });

  it("reads the last day worked when the day before had under an hour, and a past morning's threads as they were", async () => {
    const send = vi.fn<ChatClient["send"]>(async (_, line) => {
      line(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "{\"done\": [], \"next\": []}" } }));
      line("{\"type\":\"turn.completed\"}");
      return { code: 0, cancelled: false, stderrTail: "" };
    });
    const minutes = (day: string, count: number): ActivitySegment[] => [{
      id: day, startedAt: day + "T10:00:00", endedAt: day + "T11:00:00", durationSeconds: count * 60, appName: "Keynote", windowTitle: "Seminar deck",
    } as ActivitySegment];
    // Sunday had 20 minutes, Saturday nothing, Friday 90.
    const recorded: Record<string, number> = { "2026-11-29": 20, "2026-11-27": 90 };
    const getTimeline = vi.fn(async (range: { start: string; end: string }) => minutes(range.start.slice(0, 10), recorded[range.start.slice(0, 10)] ?? 0).filter((segment) => segment.durationSeconds > 0));
    const readThreads = vi.fn(async () => ({ threads: [], sources: [] }));
    const until = new Date(2026, 10, 30, 4).getTime();
    const brief = await generateMorningBrief({ ...input, today: "2026-11-30", untilMs: until }, { client: client(send), getTimeline, readThreads });
    expect(brief.sourceDay).toBe("2026-11-27");
    expect(send.mock.calls[0][0].prompt).toContain("Here yesterday means 2026-11-27, the last day they worked");
    expect(readThreads).toHaveBeenCalledWith(expect.any(Number), ["build-box"], until);
    // Then the two days before the day read, for work that went on across days.
    expect(getTimeline.mock.calls.map(([range]) => range.start.slice(0, 10)).slice(-2)).toEqual(["2026-11-26", "2026-11-25"]);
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


describe("morning brief run steps", () => {
  it("tells what it has read as it goes: the record, then the conversations, then the writing", async () => {
    const send = vi.fn<ChatClient["send"]>(async (_, line) => {
      line(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "{\"done\": [], \"next\": []}" } }));
      line("{\"type\":\"turn.completed\"}");
      return { code: 0, cancelled: false, stderrTail: "" };
    });
    const work = { id: "w", startedAt: "2026-12-01T10:00:00", endedAt: "2026-12-01T11:30:00", durationSeconds: 5400, appName: "Keynote", windowTitle: "Seminar deck" } as ActivitySegment;
    const getTimeline = async (range: { start: string; end: string }) => (range.start.startsWith("2026-12-01") ? [work] : []);
    const steps: BriefProgress[] = [];
    await generateMorningBrief(input, { client: client(send), getTimeline, readThreads: async () => THREADS, onProgress: (step) => steps.push(step) });
    expect(steps.map((step) => step.stage)).toEqual(["record", "threads", "writing"]);
    expect(steps[1]).toMatchObject({ record: { sourceDay: "2026-12-01", seconds: 5400, uses: [{ app: "Keynote", site: "", seconds: 5400 }] } });
    expect(steps[1].stage === "threads" && steps[1].record.stretches.map((stretch) => stretch.app)).toEqual(["Keynote"]);
    expect(steps[2]).toMatchObject({ threads: 1 });
  });
  it("keeps window titles out of the prompt when titles are kept from the AI", async () => {
    const send = vi.fn<ChatClient["send"]>(async (_, line) => {
      line(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "{\"done\": [], \"next\": []}" } }));
      line("{\"type\":\"turn.completed\"}");
      return { code: 0, cancelled: false, stderrTail: "" };
    });
    const work = { id: "w", startedAt: "2026-12-01T10:00:00", endedAt: "2026-12-01T11:30:00", durationSeconds: 5400, appName: "Keynote", windowTitle: "Seminar deck" } as ActivitySegment;
    const getTimeline = async (range: { start: string; end: string }) => (range.start.startsWith("2026-12-01") ? [work] : []);
    await generateMorningBrief({ ...input, windowTitles: false }, { client: client(send), getTimeline, readThreads: async () => ({ threads: [], sources: [] }) });
    expect(send.mock.calls[0][0].prompt).toContain("Keynote");
    expect(send.mock.calls[0][0].prompt).not.toContain("Seminar deck");
  });
  it("on Drifty Cloud reads no conversations and sends the records alone", async () => {
    const send = vi.fn<ChatClient["send"]>();
    const readThreads = vi.fn(async () => THREADS);
    const stages: string[] = [];
    const makeWithCloud = vi.fn(async (_request: { briefId: string; instructions: string; prompt: string }) => ({
      text: JSON.stringify({ done: [], next: [{ title: "Interview notes", kind: "carried", why: "Worked on them yesterday.", signal: "30m yesterday", refs: ["c1"] }] }),
      charged: 6,
      remaining: 994,
    }));
    const notes: ActivitySegment = { id: "n", startedAt: "2026-12-01T10:00:00", endedAt: "2026-12-01T11:30:00", durationSeconds: 5400, appName: "Notes", windowTitle: "Interview notes" } as ActivitySegment;
    const brief = await generateMorningBrief({ ...input, provider: "cloud" }, {
      client: client(send), getTimeline: async () => [notes], readThreads, makeWithCloud,
      onProgress: (progress: BriefProgress) => stages.push(progress.stage),
    });
    expect(readThreads).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(stages).toEqual(["record", "writing"]);
    expect(makeWithCloud).toHaveBeenCalledTimes(1);
    const request = makeWithCloud.mock.calls[0][0];
    expect(request.briefId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(request.prompt).toContain("There are no AI agent threads.");
    expect(request.prompt).not.toContain("Garden planner reminders");
    expect(brief).toMatchObject({ provider: "cloud", status: "ready", threadCount: 0 });
    expect(brief.items.map((item) => item.title)).toEqual(["Interview notes"]);
  });

  it("on Drifty Cloud passes the refusal through as the briefing's error", async () => {
    const notes: ActivitySegment = { id: "n", startedAt: "2026-12-01T10:00:00", endedAt: "2026-12-01T11:30:00", durationSeconds: 5400, appName: "Notes", windowTitle: "Interview notes" } as ActivitySegment;
    const makeWithCloud = vi.fn(async () => { throw new BriefCloudError("credits"); });
    await expect(generateMorningBrief({ ...input, provider: "cloud" }, {
      client: client(vi.fn()), getTimeline: async () => [notes], readThreads: async () => THREADS, makeWithCloud,
    })).rejects.toMatchObject({ code: "credits" });
  });

  it("finds the lists whose records were deleted, and keeps the rest", async () => {
    const send = vi.fn<ChatClient["send"]>(async (_, line) => {
      line(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "{\"done\": [], \"next\": []}" } }));
      line("{\"type\":\"turn.completed\"}");
      return { code: 0, cancelled: false, stderrTail: "" };
    });
    const seconds: Record<string, number> = { "2026-12-01": 5400, "2026-11-30": 4000, "2026-11-28": 7200 };
    const getTimeline = async (range: { start: string; end: string }): Promise<ActivitySegment[]> => {
      const day = range.start.slice(0, 10);
      return seconds[day] ? [{ id: day, startedAt: day + "T10:00:00", endedAt: day + "T12:00:00", durationSeconds: seconds[day], appName: "Notes", windowTitle: "Interview notes" } as ActivitySegment] : [];
    };
    const made = (today: string) => generateMorningBrief({ ...input, today }, { client: client(send), getTimeline, readThreads: async () => THREADS });
    const days = [await made("2026-12-02"), await made("2026-11-29")];
    expect(days[0].recordedSeconds).toEqual([5400, 4000, 0]);
    expect(await briefDaysMissingRecords(days, getTimeline)).toEqual([]);
    // More records, or a few seconds settling, is not a deletion; a day that cannot be read says nothing.
    seconds["2026-12-01"] = 5380;
    seconds["2026-11-30"] = 9000;
    expect(await briefDaysMissingRecords(days, getTimeline)).toEqual([]);
    expect(await briefDaysMissingRecords(days, async () => { throw new Error("busy"); })).toEqual([]);
    // The day before the one read counts too: its time is in the list.
    seconds["2026-11-30"] = 3000;
    expect(await briefDaysMissingRecords(days, getTimeline)).toEqual(["2026-12-02"]);
  });
});
