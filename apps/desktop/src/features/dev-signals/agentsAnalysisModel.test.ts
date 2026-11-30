import { describe, expect, it } from "vitest";
import type { AgentsDaySource, TurnTuple } from "./agentsPageModel";
import {
  buildAgentRuns,
  buildDayRuns,
  buildWeekSlots,
  bundleShortRuns,
  commitsByRepo,
  placeRuns,
  summarizeAgents,
} from "./agentsAnalysisModel";

function turn(start: number, end: number, session: string, repo = "app", provider = "codex"): TurnTuple {
  return [start, end, provider, repo, "model-a", 0, session];
}

function day(turns: readonly TurnTuple[], commits: AgentsDaySource["commits"] = []): AgentsDaySource {
  return { day: "2026-08-28", attention: [], turns, commits };
}

describe("agent runs", () => {
  it("splits a session where it paused for more than half an hour", () => {
    const runs = buildAgentRuns([turn(60, 70, "s1"), turn(80, 90, "s1"), turn(130, 140, "s1")]);

    expect(runs.map((run) => [run.start, run.end])).toEqual([[60, 90], [130, 140]]);
    expect(runs[0]!.work).toEqual([[60, 70], [80, 90]]);
    expect(runs[0]!.prompts).toBe(2);
  });

  it("counts a turn that starts as the previous one ends as the agent continuing, not a prompt", () => {
    const [run] = buildAgentRuns([turn(60, 70, "s1"), turn(70, 80, "s1"), turn(80.05, 95, "s1"), turn(100, 110, "s1")]);

    expect(run!.prompts).toBe(2);
    expect(run!.work).toEqual([[60, 95], [100, 110]]);
  });

  it("keeps two sessions in the same repository apart", () => {
    expect(buildAgentRuns([turn(60, 120, "s1"), turn(70, 110, "s2")])).toHaveLength(2);
  });

  it("names a run after the repository it spent most of its time in", () => {
    const [run] = buildAgentRuns([turn(60, 61, "s1", "notes"), turn(62, 100, "s1", "app")]);

    expect(run!.repo).toBe("app");
  });
});

describe("short-run bundling", () => {
  it("joins one-message runs of one tool in one repository", () => {
    const runs = buildAgentRuns([turn(60, 62, "a"), turn(70, 73, "b"), turn(90, 92, "c"), turn(200, 202, "d")]);
    const bundled = bundleShortRuns(runs);

    expect(bundled.map((run) => [run.start, run.end, run.runCount])).toEqual([[60, 92, 3], [200, 202, 1]]);
    expect(bundled[0]!.work).toEqual([[60, 62], [70, 73], [90, 92]]);
  });

  it("keeps long overlapping runs apart because that is parallel work", () => {
    const bundled = bundleShortRuns(buildAgentRuns([turn(60, 120, "a"), turn(70, 130, "b")]));

    expect(bundled).toHaveLength(2);
  });

  it("does not join different tools or repositories", () => {
    const bundled = bundleShortRuns(buildAgentRuns([turn(60, 62, "a"), turn(63, 65, "b", "other"), turn(66, 68, "c", "app", "hermes")]));

    expect(bundled).toHaveLength(3);
  });
});

describe("placement and totals", () => {
  it("places overlapping runs in lanes and frees a lane when a run ends", () => {
    const placed = placeRuns(buildAgentRuns([turn(60, 120, "a"), turn(70, 100, "b"), turn(105, 130, "c")]));
    const byStart = new Map(placed.map((run) => [run.start, run]));

    expect(byStart.get(60)!.lane).toBe(0);
    expect(byStart.get(70)!.lane).toBe(1);
    expect(byStart.get(105)!.lane).toBe(1);
    expect(byStart.get(60)!.lanes).toBe(2);
  });

  it("counts four agents for one hour as one working hour and four agent hours", () => {
    const source = day(["a", "b", "c", "d"].map((session) => turn(60, 120, session)));
    const summary = summarizeAgents([{ day: source.day, source, runs: buildDayRuns(source) }]);

    expect(summary.workingMinutes).toBe(60);
    expect(summary.agentMinutes).toBe(240);
    expect(summary.averageAtOnce).toBe(4);
    expect(summary.peak).toBe(4);
    expect(summary.peakMinute).toBe(60);
  });

  it("separates time agents were open from time they were working, and measures the wait for the next prompt", () => {
    const source = day([turn(60, 70, "a"), turn(80, 90, "a"), turn(100, 110, "a")]);
    const summary = summarizeAgents([{ day: source.day, source, runs: buildDayRuns(source) }]);

    expect(summary.openMinutes).toBe(50);
    expect(summary.workingMinutes).toBe(30);
    expect(summary.prompts).toBe(3);
    expect(summary.medianWaitMinutes).toBe(10);
  });

  it("counts commits only in repositories agents worked in", () => {
    const source = day([turn(60, 120, "a", "app")], [[70, 1, 0, 1, "aaa", "app"], [80, 1, 0, 1, "bbb", "elsewhere"]]);
    const runs = buildDayRuns(source);

    expect(summarizeAgents([{ day: source.day, source, runs }]).commits).toBe(1);
    expect(commitsByRepo(source, runs).get("app")).toBe(1);
    expect(commitsByRepo(source, runs).has("elsewhere")).toBe(false);
  });
});

describe("week slots", () => {
  it("averages working agents over each half hour and keeps the most open at once", () => {
    const runs = buildDayRuns(day([turn(60, 90, "a"), turn(60, 75, "b", "other"), turn(80, 85, "b", "other")]));
    const slot = buildWeekSlots(runs).find((entry) => entry.start === 60)!;

    expect(slot.average).toBeCloseTo((30 + 15 + 5) / 30);
    expect(slot.peak).toBe(2);
    expect(slot.byRepo.get("app")).toBe(30);
    expect(buildWeekSlots(runs).find((entry) => entry.start === 90)!.average).toBe(0);
  });
});

