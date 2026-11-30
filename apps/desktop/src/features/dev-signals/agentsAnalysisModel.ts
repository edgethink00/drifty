/**
 * Model for the Agents analysis page.
 *
 * The page reads only the agents' own logs. A recorded turn starts with a
 * prompt and ends when the agent finishes; the time until the next turn in the
 * same session is the agent waiting for the person. Turns are grouped into
 * runs, short runs are bundled, and runs are placed side by side so parallel
 * work reads at a glance.
 *
 * Minutes are measured from the configured logical day start (0–1440), the
 * unit useAgentsData already delivers.
 */

import type { AgentsDaySource, TurnTuple } from "./agentsPageModel";
import { agentToolName } from "./agentTools";

/** A gap longer than this inside one session starts a new run. */
export const RUN_SPLIT_GAP_MINUTES = 30;
/** A turn that starts within this many minutes of the previous turn's end was continued by the agent, not prompted by a person. */
export const AUTO_CONTINUE_GAP_MINUTES = 0.1;
/** Short runs of one tool in one repository that follow within this many minutes join one block. */
export const BUNDLE_GAP_MINUTES = 30;
/** A run shorter than this is short for bundling. */
export const BUNDLE_SHORT_MINUTES = 15;
/** The week view's cell. */
export const WEEK_SLOT_MINUTES = 30;

const DAY_MINUTES = 24 * 60;

export type Span = readonly [number, number];

export type AgentRun = {
  readonly id: string;
  readonly provider: string;
  readonly tool: string;
  /** Repository name; "" when the working directory did not resolve to one. */
  readonly repo: string;
  readonly start: number;
  readonly end: number;
  /** Merged working spans; the rest of [start, end] is waiting for the next prompt. */
  readonly work: readonly Span[];
  /** Turns a person started (automatic continuations excluded). */
  readonly prompts: number;
  /** Recorded runs this block bundles. */
  readonly runCount: number;
};

export type PlacedRun = AgentRun & {
  /** Column within the overlap cluster, from 0. */
  readonly lane: number;
  /** Columns the cluster needs. */
  readonly lanes: number;
};

/** Overlapping spans merge; so do spans whose gap is at most joinGap minutes. */
export function mergeSpans(spans: readonly Span[], joinGap = 0): Span[] {
  const sorted = spans.filter(([start, end]) => end > start).slice().sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [start, end] of sorted) {
    const last = merged[merged.length - 1];
    if (last && start <= last[1] + joinGap) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
}

export function spanMinutes(spans: readonly Span[]): number {
  return spans.reduce((sum, [start, end]) => sum + (end - start), 0);
}

export function runWorkMinutes(run: AgentRun): number {
  return spanMinutes(run.work);
}

type TurnItem = { readonly start: number; readonly end: number; readonly provider: string; readonly repo: string; readonly key: string };

function turnItems(turns: readonly TurnTuple[]): TurnItem[] {
  return turns.map((turn) => {
    const [start, end, provider] = turn;
    const repo = turn[3] ?? "";
    const model = turn[4] ?? "";
    const session = turn[6];
    return { start, end, provider, repo, key: session ? provider + "|" + session : provider + "|" + repo + "|" + model };
  }).filter((item) => item.end > item.start);
}

function dominantRepo(items: readonly TurnItem[]): string {
  const minutes = new Map<string, number>();
  for (const item of items) {
    if (!item.repo) continue;
    minutes.set(item.repo, (minutes.get(item.repo) ?? 0) + item.end - item.start);
  }
  let best = "";
  let bestMinutes = -1;
  for (const [repo, value] of minutes) {
    if (value > bestMinutes) {
      best = repo;
      bestMinutes = value;
    }
  }
  return best;
}

function runFromTurns(key: string, items: readonly TurnItem[]): AgentRun {
  let prompts = 0;
  let previousEnd = -Infinity;
  for (const item of items) {
    if (item.start - previousEnd > AUTO_CONTINUE_GAP_MINUTES) prompts += 1;
    previousEnd = Math.max(previousEnd, item.end);
  }
  const provider = items[0]!.provider;
  const start = Math.min(...items.map((item) => item.start));
  return {
    id: key + "@" + start,
    provider,
    tool: agentToolName(provider),
    repo: dominantRepo(items),
    start,
    end: Math.max(...items.map((item) => item.end)),
    // An automatic continuation is one stretch of work, not a wait.
    work: mergeSpans(items.map((item) => [item.start, item.end] as const), AUTO_CONTINUE_GAP_MINUTES),
    prompts,
    runCount: 1,
  };
}

/** Group one day's turns into runs: one session, split where it paused longer than RUN_SPLIT_GAP_MINUTES. */
export function buildAgentRuns(turns: readonly TurnTuple[]): AgentRun[] {
  const bySession = new Map<string, TurnItem[]>();
  for (const item of turnItems(turns)) bySession.set(item.key, [...(bySession.get(item.key) ?? []), item]);
  const runs: AgentRun[] = [];
  for (const [key, items] of bySession) {
    const sorted = items.slice().sort((a, b) => a.start - b.start || a.end - b.end);
    let current: TurnItem[] = [];
    let currentEnd = -Infinity;
    for (const item of sorted) {
      if (current.length > 0 && item.start - currentEnd > RUN_SPLIT_GAP_MINUTES) {
        runs.push(runFromTurns(key, current));
        current = [];
      }
      current.push(item);
      currentEnd = Math.max(current.length === 1 ? -Infinity : currentEnd, item.end);
    }
    if (current.length > 0) runs.push(runFromTurns(key, current));
  }
  return runs.sort((a, b) => a.start - b.start || a.end - b.end);
}

/**
 * Some tools record one run per message, so a busy hour arrives as dozens of
 * one-minute runs. Runs of one tool in one repository join when the next
 * starts within BUNDLE_GAP_MINUTES of the block's end and either side is
 * shorter than BUNDLE_SHORT_MINUTES. Two long runs stay apart even when they
 * overlap: that is real parallel work.
 */
export function bundleShortRuns(runs: readonly AgentRun[]): AgentRun[] {
  const groups = new Map<string, AgentRun[]>();
  for (const run of runs) {
    const key = run.provider + "\u0000" + run.repo;
    groups.set(key, [...(groups.get(key) ?? []), run]);
  }
  const out: AgentRun[] = [];
  for (const group of groups.values()) {
    const sorted = group.slice().sort((a, b) => a.start - b.start || a.end - b.end);
    let current = null as AgentRun | null;
    let lastLength = 0;
    for (const run of sorted) {
      const length = run.end - run.start;
      const open: AgentRun | null = current;
      if (open && run.start - open.end <= BUNDLE_GAP_MINUTES
        && (length < BUNDLE_SHORT_MINUTES || lastLength < BUNDLE_SHORT_MINUTES)) {
        current = {
          ...open,
          end: Math.max(open.end, run.end),
          work: mergeSpans([...open.work, ...run.work]),
          prompts: open.prompts + run.prompts,
          runCount: open.runCount + run.runCount,
        };
        lastLength = length;
        continue;
      }
      if (current) out.push(current);
      current = run;
      lastLength = length;
    }
    if (current) out.push(current);
  }
  return out.sort((a, b) => a.start - b.start || a.end - b.end);
}

/** Side-by-side placement: each overlap cluster gets as many lanes as it needs at most at once. */
export function placeRuns<T extends AgentRun>(runs: readonly T[]): (T & { lane: number; lanes: number })[] {
  const sorted = runs.slice().sort((a, b) => a.start - b.start || b.end - a.end);
  const placed: { run: T; lane: number; cluster: number }[] = [];
  const clusterLanes: number[] = [];
  const laneEnds: number[] = [];
  let clusterEnd = -Infinity;
  let cluster = -1;
  for (const run of sorted) {
    if (run.start >= clusterEnd) {
      cluster += 1;
      clusterLanes[cluster] = 0;
      laneEnds.length = 0;
    }
    let lane = laneEnds.findIndex((end) => end <= run.start);
    if (lane < 0) lane = laneEnds.length;
    laneEnds[lane] = run.end;
    clusterEnd = Math.max(clusterEnd, run.end);
    clusterLanes[cluster] = Math.max(clusterLanes[cluster] ?? 0, lane + 1);
    placed.push({ run, lane, cluster });
  }
  return placed.map(({ run, lane, cluster: index }) => ({ ...run, lane, lanes: clusterLanes[index] ?? 1 }));
}

/** The runs a day view draws: grouped, bundled and placed. */
export function buildDayRuns(source: AgentsDaySource): PlacedRun[] {
  return placeRuns(bundleShortRuns(buildAgentRuns(source.turns)));
}

export type AgentsKeyedMinutes = { readonly key: string; readonly minutes: number };

export type AgentsSummary = {
  readonly runCount: number;
  /** Elapsed minutes with at least one run open (working or waiting). */
  readonly openMinutes: number;
  /** Elapsed minutes with at least one agent working; the headline figure. */
  readonly workingMinutes: number;
  /** Working minutes summed over every run; parallel runs each count. */
  readonly agentMinutes: number;
  readonly prompts: number;
  readonly medianWaitMinutes: number;
  /** Agent minutes over working minutes. */
  readonly averageAtOnce: number;
  readonly peak: number;
  /** Logical minute the peak first occurs, and its day for a week. */
  readonly peakMinute: number;
  readonly peakDay: string;
  readonly byTool: readonly (AgentsKeyedMinutes & { readonly provider: string })[];
  readonly byRepo: readonly AgentsKeyedMinutes[];
  readonly commits: number;
  readonly commitRepos: number;
};

function peakOf(runs: readonly AgentRun[]): { peak: number; minute: number } {
  const events: [number, number][] = [];
  for (const run of runs) events.push([run.start, 1], [run.end, -1]);
  events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let open = 0;
  let peak = 0;
  let minute = 0;
  for (const [at, delta] of events) {
    open += delta;
    if (open > peak) {
      peak = open;
      minute = at;
    }
  }
  return { peak, minute };
}

function waitsOf(run: AgentRun): number[] {
  const waits: number[] = [];
  for (let index = 1; index < run.work.length; index += 1) {
    const gap = run.work[index]![0] - run.work[index - 1]![1];
    if (gap > AUTO_CONTINUE_GAP_MINUTES) waits.push(gap);
  }
  return waits;
}

function addTo(map: Map<string, number>, key: string, minutes: number) {
  map.set(key, (map.get(key) ?? 0) + minutes);
}

function sortedEntries(map: ReadonlyMap<string, number>): AgentsKeyedMinutes[] {
  return [...map.entries()].map(([key, minutes]) => ({ key, minutes })).sort((a, b) => b.minutes - a.minutes || a.key.localeCompare(b.key));
}

/** Totals for one day or a week of days; elapsed minutes are measured per day and added. */
export function summarizeAgents(days: readonly { readonly day: string; readonly runs: readonly AgentRun[]; readonly source: AgentsDaySource }[]): AgentsSummary {
  let openMinutes = 0;
  let workingMinutes = 0;
  let agentMinutes = 0;
  let prompts = 0;
  let runCount = 0;
  let peak = 0;
  let peakMinute = 0;
  let peakDay = "";
  const waits: number[] = [];
  const byTool = new Map<string, number>();
  const byRepo = new Map<string, number>();
  let commits = 0;
  const commitRepos = new Set<string>();
  for (const { day, runs, source } of days) {
    openMinutes += spanMinutes(mergeSpans(runs.map((run) => [run.start, run.end] as const)));
    workingMinutes += spanMinutes(mergeSpans(runs.flatMap((run) => run.work)));
    for (const run of runs) {
      const work = runWorkMinutes(run);
      agentMinutes += work;
      prompts += run.prompts;
      runCount += run.runCount;
      waits.push(...waitsOf(run));
      addTo(byTool, run.provider, work);
      addTo(byRepo, run.repo, work);
    }
    const dayPeak = peakOf(runs);
    if (dayPeak.peak > peak) {
      peak = dayPeak.peak;
      peakMinute = dayPeak.minute;
      peakDay = day;
    }
    const repos = new Set(runs.map((run) => run.repo).filter(Boolean));
    for (const commit of source.commits) {
      if (!repos.has(commit[5])) continue;
      commits += 1;
      commitRepos.add(commit[5]);
    }
  }
  waits.sort((a, b) => a - b);
  return {
    runCount,
    openMinutes,
    workingMinutes,
    agentMinutes,
    prompts,
    medianWaitMinutes: waits.length ? waits[Math.floor(waits.length / 2)]! : 0,
    averageAtOnce: workingMinutes > 0 ? agentMinutes / workingMinutes : 0,
    peak,
    peakMinute,
    peakDay,
    byTool: sortedEntries(byTool).map((entry) => ({ ...entry, provider: entry.key })),
    byRepo: sortedEntries(byRepo),
    commits,
    commitRepos: commitRepos.size,
  };
}

/** Commits per repository on the day, for the repositories agents worked in. */
export function commitsByRepo(source: AgentsDaySource, runs: readonly AgentRun[]): ReadonlyMap<string, number> {
  const repos = new Set(runs.map((run) => run.repo).filter(Boolean));
  const counts = new Map<string, number>();
  for (const commit of source.commits) if (repos.has(commit[5])) addTo(counts, commit[5], 1);
  return counts;
}

export type AgentsWeekSlot = {
  readonly start: number;
  /** Agents working on average during the slot. */
  readonly average: number;
  /** Most runs open at once during the slot. */
  readonly peak: number;
  readonly byTool: ReadonlyMap<string, number>;
  readonly byRepo: ReadonlyMap<string, number>;
};

function overlap(a: number, b: number, c: number, d: number): number {
  return Math.max(0, Math.min(b, d) - Math.max(a, c));
}

/** The week view's cells for one day: every WEEK_SLOT_MINUTES of the logical day. */
export function buildWeekSlots(runs: readonly AgentRun[]): AgentsWeekSlot[] {
  const slots: AgentsWeekSlot[] = [];
  for (let start = 0; start < DAY_MINUTES; start += WEEK_SLOT_MINUTES) {
    const end = start + WEEK_SLOT_MINUTES;
    const byTool = new Map<string, number>();
    const byRepo = new Map<string, number>();
    let work = 0;
    for (const run of runs) {
      if (run.end <= start || run.start >= end) continue;
      for (const [a, b] of run.work) {
        const minutes = overlap(a, b, start, end);
        if (minutes <= 0) continue;
        work += minutes;
        addTo(byTool, run.provider, minutes);
        addTo(byRepo, run.repo, minutes);
      }
    }
    let peak = 0;
    for (let sample = start + 2.5; sample < end; sample += 5) {
      peak = Math.max(peak, runs.filter((run) => run.start <= sample && sample < run.end).length);
    }
    slots.push({ start, average: work / WEEK_SLOT_MINUTES, peak, byTool, byRepo });
  }
  return slots;
}

/** Runs open during the slot that starts at this logical minute. */
export function runsInSlot<T extends AgentRun>(runs: readonly T[], start: number): T[] {
  return runs.filter((run) => run.start < start + WEEK_SLOT_MINUTES && run.end > start).sort((a, b) => a.start - b.start);
}

/** First and last whole hours worth drawing, with a little air around the runs. */
export function visibleHours(runs: readonly AgentRun[]): { readonly first: number; readonly last: number } {
  if (runs.length === 0) return { first: 8, last: 20 };
  const first = Math.max(0, Math.floor((Math.min(...runs.map((run) => run.start)) - 20) / 60));
  const last = Math.min(24, Math.ceil((Math.max(...runs.map((run) => run.end)) + 20) / 60));
  return { first, last: Math.max(last, first + 1) };
}

