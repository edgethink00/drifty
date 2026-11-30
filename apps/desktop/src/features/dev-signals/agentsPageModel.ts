/**
 * Model for the Your Agents tab.
 *
 * The tab owns its own surface, unlike the earlier day-view overlays, but the
 * The page keeps two clocks explicit. Cumulative agent time is the amount of
 * work performed across every concurrent run (four agents for one hour is four
 * agent-hours). Wall-clock time is the elapsed portion of the day covered by at
 * least one run, which is the only duration comparable with user attention.
 *
 * Sources arrive as compact tuples (see agentsWeekFixture.ts) so a week of
 * real data stays a reviewable file. This module expands them once into the
 * shapes the views render.
 */

import { logicalMinuteOfDay, normalizeStartOfDayMinutes } from "@drifty/domain";
import {
  mergeSpans,
  overlapMinutes,
  peakConcurrency,
  type MinuteSpan,
} from "./devSignalsModel";

/** [startMinute, endMinute], measured from the configured logical day start. */
export type SpanTuple = readonly [number, number];
/** [startMinute, endMinute, provider, repo?, model?, totalTokens?, sessionKey?] — repo "" when the cwd did not resolve. */
export type TurnTuple =
  | readonly [number, number, string]
  | readonly [number, number, string, string]
  | readonly [number, number, string, string, string]
  | readonly [number, number, string, string, string, number]
  | readonly [number, number, string, string, string, number, string];
/** [minute, insertions, deletions, files, sha, repo] */
export type CommitTuple = readonly [number, number, number, number, string, string];

export type AgentsDaySource = {
  readonly day: string;
  /** Total tokens across the day's sessions (cumulative per session, summed). */
  readonly tokens?: number;
  /** Distinct agent sessions that day. */
  readonly sessions?: number;
  readonly attention: readonly SpanTuple[];
  readonly turns: readonly TurnTuple[];
  readonly commits: readonly CommitTuple[];
};

export type AgentsCommit = {
  readonly min: number;
  readonly ins: number;
  readonly del: number;
  readonly files: number;
  readonly sha: string;
  readonly repo: string;
};

export type AgentsRepoRow = {
  readonly repo: string;
  readonly commitCount: number;
  readonly insertions: number;
  readonly deletions: number;
  readonly firstCommitMin: number;
  readonly lastCommitMin: number;
};

export type AgentsDayModel = {
  readonly day: string;
  /** Overlap-merged attention spans. */
  readonly attention: readonly MinuteSpan[];
  /** Overlap-merged agent wall-clock spans. */
  readonly agent: readonly MinuteSpan[];
  readonly commits: readonly AgentsCommit[];
  readonly repos: readonly AgentsRepoRow[];
  readonly attentionMinutes: number;
  /** Elapsed minutes covered by at least one agent run. */
  readonly wallClockMinutes: number;
  /** Sum of every turn duration; concurrent runs count independently. */
  readonly cumulativeMinutes: number;
  /** Agent minutes with no captured attention over them. */
  readonly unattendedMinutes: number;
  readonly commitCount: number;
  readonly insertions: number;
  readonly deletions: number;
  readonly concurrencyPeak: number;
  /** Cumulative turn minutes over wall-clock minutes; 1 is serial. */
  readonly parallelFactor: number;
  readonly providers: readonly string[];
};

function total(spans: readonly MinuteSpan[]): number {
  return spans.reduce((sum, span) => sum + (span.end - span.start), 0);
}

function toSpans(tuples: readonly (SpanTuple | TurnTuple)[]): MinuteSpan[] {
  return tuples.map(([start, end]) => ({ start, end }));
}

export function buildAgentsDayModel(source: AgentsDaySource): AgentsDayModel {
  const attention = mergeSpans(toSpans(source.attention));
  const turnSpans = toSpans(source.turns);
  const agent = mergeSpans(turnSpans);
  const attentionMinutes = total(attention);
  const wallClockMinutes = total(agent);
  const cumulative = source.turns.reduce((sum, [start, end]) => sum + Math.max(0, end - start), 0);

  const commits: AgentsCommit[] = source.commits
    .map(([min, ins, del, files, sha, repo]) => ({ min, ins, del, files, sha, repo }))
    .sort((a, b) => a.min - b.min);

  const byRepo = new Map<string, { commitCount: number; insertions: number; deletions: number; firstCommitMin: number; lastCommitMin: number }>();
  for (const commit of commits) {
    const row = byRepo.get(commit.repo) ?? { commitCount: 0, insertions: 0, deletions: 0, firstCommitMin: commit.min, lastCommitMin: commit.min };
    row.commitCount += 1;
    row.insertions += commit.ins;
    row.deletions += commit.del;
    row.firstCommitMin = Math.min(row.firstCommitMin, commit.min);
    row.lastCommitMin = Math.max(row.lastCommitMin, commit.min);
    byRepo.set(commit.repo, row);
  }
  const repos: AgentsRepoRow[] = [...byRepo.entries()]
    .map(([repo, row]) => ({ repo, ...row }))
    .sort((a, b) => b.commitCount - a.commitCount);

  const providers = [...new Set(source.turns.map(([, , provider]) => provider))].sort();

  return {
    day: source.day,
    attention,
    agent,
    commits,
    repos,
    attentionMinutes,
    wallClockMinutes,
    cumulativeMinutes: cumulative,
    unattendedMinutes: Math.max(0, wallClockMinutes - overlapMinutes(agent, attention)),
    commitCount: commits.length,
    insertions: commits.reduce((sum, commit) => sum + commit.ins, 0),
    deletions: commits.reduce((sum, commit) => sum + commit.del, 0),
    concurrencyPeak: peakConcurrency(turnSpans),
    parallelFactor: wallClockMinutes > 0 ? Number((cumulative / wallClockMinutes).toFixed(1)) : 0,
    providers,
  };
}

export type AgentsWeekDayColumn = {
  readonly day: string;
  /** Mon, Tue, ... */
  readonly weekdayLabel: string;
  readonly wallClockMinutes: number;
  readonly cumulativeMinutes: number;
  readonly attentionMinutes: number;
  readonly commitCount: number;
};

export type AgentsWeekModel = {
  readonly days: readonly AgentsWeekDayColumn[];
  readonly wallClockMinutes: number;
  readonly cumulativeMinutes: number;
  readonly attentionMinutes: number;
  readonly unattendedMinutes: number;
  readonly commitCount: number;
  readonly insertions: number;
  readonly deletions: number;
  readonly repos: readonly AgentsRepoRow[];
  /** Max per-day cumulative work, for summary statistics. */
  readonly peakDayCumulativeMinutes: number;
};

const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export function weekdayLabelFor(day: string): string {
  // Parse as local calendar date; the day string is already in the user's zone.
  const [year, month, dayOfMonth] = day.split("-").map(Number);
  if (!year || !month || !dayOfMonth) return "";
  return WEEKDAY_LABELS[new Date(year, month - 1, dayOfMonth).getDay()] ?? "";
}

export function buildAgentsWeekModel(models: readonly AgentsDayModel[]): AgentsWeekModel {
  const days: AgentsWeekDayColumn[] = models.map((model) => ({
    day: model.day,
    weekdayLabel: weekdayLabelFor(model.day),
    wallClockMinutes: model.wallClockMinutes,
    cumulativeMinutes: model.cumulativeMinutes,
    attentionMinutes: model.attentionMinutes,
    commitCount: model.commitCount,
  }));

  const byRepo = new Map<string, { commitCount: number; insertions: number; deletions: number; firstCommitMin: number; lastCommitMin: number }>();
  for (const model of models) {
    for (const repo of model.repos) {
      const row = byRepo.get(repo.repo) ?? { commitCount: 0, insertions: 0, deletions: 0, firstCommitMin: repo.firstCommitMin, lastCommitMin: repo.lastCommitMin };
      row.commitCount += repo.commitCount;
      row.insertions += repo.insertions;
      row.deletions += repo.deletions;
      byRepo.set(repo.repo, row);
    }
  }

  return {
    days,
    wallClockMinutes: models.reduce((sum, model) => sum + model.wallClockMinutes, 0),
    cumulativeMinutes: models.reduce((sum, model) => sum + model.cumulativeMinutes, 0),
    attentionMinutes: models.reduce((sum, model) => sum + model.attentionMinutes, 0),
    unattendedMinutes: models.reduce((sum, model) => sum + model.unattendedMinutes, 0),
    commitCount: models.reduce((sum, model) => sum + model.commitCount, 0),
    insertions: models.reduce((sum, model) => sum + model.insertions, 0),
    deletions: models.reduce((sum, model) => sum + model.deletions, 0),
    repos: [...byRepo.entries()].map(([repo, row]) => ({ repo, ...row })).sort((a, b) => b.commitCount - a.commitCount),
    peakDayCumulativeMinutes: Math.max(0, ...days.map((day) => day.cumulativeMinutes)),
  };
}

/* ── flow-grid view: per-cell buckets ──────────────────────────────────── */

export type AgentsGridCell = {
  /** Minute of day at the cell start. */
  readonly minuteOfDay: number;
  /** Peak number of concurrent turns inside the cell. 0 = no agent activity. */
  readonly concurrency: number;
  /** Repo with the most turn-minutes inside the cell, or null. */
  readonly topRepo: string | null;
  /** Wall-clock activity clipped to this cell, excluding gaps and overlap. */
  readonly activeMinutes: number;
  /** Repos ranked by turn-minutes, with only the tools observed on each repo. */
  readonly repos: readonly { readonly repo: string | null; readonly providers: readonly string[] }[];
  readonly models: readonly string[];
  /** Commits authored inside this cell. */
  readonly commitCount: number;
  /** True when any attention span overlaps the cell. */
  readonly attended: boolean;
};

export type AgentsIntensitySlot = "b0" | "b1" | "b2" | "b3" | "b4" | "b5";

export type AgentsIntensityBand = {
  readonly id: AgentsIntensitySlot;
  readonly label: string;
  readonly min: number;
  readonly max: number | null;
  /** Percentage of the focus tone used by the chart cell. */
  readonly tonePercent: number;
};

export const AGENTS_INTENSITY_LOOKBACK_DAYS = 28;
export const AGENTS_INTENSITY_MAX_BANDS = 6;
export const AGENTS_INTENSITY_GROWTH = 1.65;
export const AGENTS_INTENSITY_SHRINK_RATIO = 0.75;
export const AGENTS_INTENSITY_TONE_START = 30;
export const AGENTS_INTENSITY_TONE_END = 94;

const INTENSITY_SLOTS: readonly AgentsIntensitySlot[] = ["b0", "b1", "b2", "b3", "b4", "b5"];

function intensityLabel(min: number, max: number | null): string {
  if (max === null) return `×${min}+`;
  return min === max ? `×${min}` : `×${min}–${max}`;
}

function intensityTonePercent(index: number, count: number): number {
  if (count <= 1) return AGENTS_INTENSITY_TONE_END;
  const t = index / (count - 1);
  return Math.round(AGENTS_INTENSITY_TONE_START + t * (AGENTS_INTENSITY_TONE_END - AGENTS_INTENSITY_TONE_START));
}

function growingWidths(total: number, parts: number): number[] {
  if (parts <= 0 || total <= 0) return [];
  if (total <= parts) return Array.from({ length: total }, () => 1);
  const raw = Array.from({ length: parts }, (_, index) => AGENTS_INTENSITY_GROWTH ** index);
  const sum = raw.reduce((acc, value) => acc + value, 0);
  const exact = raw.map((weight) => (total * weight) / sum);
  const widths = exact.map((value) => Math.floor(value));
  let remain = total - widths.reduce((acc, value) => acc + value, 0);
  const order = exact
    .map((value, index) => ({ index, frac: value - widths[index]! }))
    .sort((left, right) => right.frac - left.frac || left.index - right.index);
  for (let step = 0; step < remain; step += 1) {
    widths[order[step]!.index] += 1;
  }
  for (let index = 0; index < widths.length; index += 1) {
    if (widths[index] !== 0) continue;
    for (let donor = widths.length - 1; donor >= 0; donor -= 1) {
      if (widths[donor]! > 1) {
        widths[donor]! -= 1;
        widths[index] = 1;
        break;
      }
    }
  }
  return widths.filter((width) => width > 0);
}

/**
 * Personal concurrency bands for Day and Week.
 *
 * Color is relative to this person's recent peak; labels keep the actual
 * concurrent-turn numbers. ×1 stays a singleton so serial work never shares a
 * tone with parallelism. Remaining slots grow toward the locked peak so quiet
 * users keep 1-wide steps and a 50-agent day still reads as a log-like ramp.
 */
export function buildAgentsIntensityBands(
  scalePeak: number,
  options: { readonly overflow?: boolean } = {},
): readonly AgentsIntensityBand[] {
  const peak = Math.max(1, Math.floor(scalePeak));
  const overflow = options.overflow === true;
  const closedSlots = Math.min(AGENTS_INTENSITY_MAX_BANDS, peak);
  const ranges: Array<{ min: number; max: number | null }> = [{ min: 1, max: 1 }];
  if (closedSlots > 1) {
    const widths = growingWidths(peak - 1, closedSlots - 1);
    let cursor = 2;
    for (const width of widths) {
      ranges.push({ min: cursor, max: cursor + width - 1 });
      cursor += width;
    }
  }
  if (overflow) {
    const lastClosed = ranges[Math.min(ranges.length, AGENTS_INTENSITY_MAX_BANDS) - 1]!;
    lastClosed.max = null;
    if (ranges.length > AGENTS_INTENSITY_MAX_BANDS) ranges.length = AGENTS_INTENSITY_MAX_BANDS;
  }
  return ranges.map((range, index) => ({
    id: INTENSITY_SLOTS[index]!,
    label: intensityLabel(range.min, range.max),
    min: range.min,
    max: range.max,
    tonePercent: intensityTonePercent(index, ranges.length),
  }));
}

/** Fallback bands used by tests that do not pass a personal scale. */
export const AGENTS_INTENSITY_BANDS: readonly AgentsIntensityBand[] = buildAgentsIntensityBands(50);

export function agentsIntensityBandFor(
  concurrency: number,
  bands: readonly AgentsIntensityBand[] = AGENTS_INTENSITY_BANDS,
): AgentsIntensityBand {
  const safeConcurrency = Math.max(1, Math.floor(concurrency));
  const fallback = bands[bands.length - 1] ?? buildAgentsIntensityBands(1)[0]!;
  return bands.find((band) => band.max === null || safeConcurrency <= band.max) ?? fallback;
}

export function visibleAgentsIntensityBands(
  peakConcurrency: number,
  bands: readonly AgentsIntensityBand[] = AGENTS_INTENSITY_BANDS,
): readonly AgentsIntensityBand[] {
  if (peakConcurrency <= 0 || bands.length === 0) return [];
  return bands;
}

export function lockAgentsIntensityPeak(args: {
  readonly previousPeak: number;
  readonly observedPeak: number;
  readonly previousLockedOnDay?: string | null;
  readonly todayDay: string;
}): { readonly peak: number; readonly lockedOnDay: string } {
  const previousPeak = Math.max(0, Math.floor(args.previousPeak));
  const observedPeak = Math.max(0, Math.floor(args.observedPeak));
  if (observedPeak <= 0 && previousPeak <= 0) {
    return { peak: 0, lockedOnDay: args.todayDay };
  }
  if (observedPeak > previousPeak) {
    return { peak: observedPeak, lockedOnDay: args.todayDay };
  }
  if (args.previousLockedOnDay === args.todayDay) {
    return { peak: previousPeak, lockedOnDay: args.todayDay };
  }
  const shouldShrink = previousPeak > 0 && observedPeak < previousPeak * AGENTS_INTENSITY_SHRINK_RATIO;
  return {
    peak: shouldShrink ? observedPeak : previousPeak,
    lockedOnDay: args.todayDay,
  };
}

export type AgentsTimelineColorMode = "intensity" | "repo";

/**
 * Small gaps between adjacent turns belong to the same visible run. Agent logs
 * are message-shaped, so requiring exact overlap turns one working session
 * into a barcode. The gap is fixed for Day and Week and does not depend on the
 * selected colour mode.
 */
export const AGENTS_RUN_GAP_MINUTES = 5;

export type AgentsRunStretch = {
  readonly start: number;
  readonly end: number;
  /** Overlap-merged wall-clock minutes with an agent actually running. */
  readonly activeMinutes: number;
  readonly peakConcurrency: number;
  readonly topRepo: string | null;
  readonly providers: readonly string[];
  readonly models: readonly string[];
  readonly commitCount: number;
  readonly intensityBand: AgentsIntensityBand;
};

type TimelineTurn = {
  readonly start: number;
  readonly end: number;
  readonly provider: string;
  readonly repo: string;
  readonly model: string;
};

function rankedRepoNames(
  repoMinutes: ReadonlyMap<string, number>,
  repoPriority: ReadonlyMap<string, number>,
): string[] {
  return [...repoMinutes.entries()]
    .sort((left, right) => (
      right[1] - left[1]
      || (repoPriority.get(left[0]) ?? Number.MAX_SAFE_INTEGER) - (repoPriority.get(right[0]) ?? Number.MAX_SAFE_INTEGER)
      || left[0].localeCompare(right[0])
    )).map(([repo]) => repo);
}

function rankedRepo(repoMinutes: ReadonlyMap<string, number>, repoPriority: ReadonlyMap<string, number>): string | null {
  const winner = rankedRepoNames(repoMinutes, repoPriority)[0];
  return winner?.trim() ? winner : null;
}

/**
 * Build the stable run stretches used by both Day and Week.
 *
 * Colour is deliberately absent from this contract. Intensity and Project are
 * two views of the same run, so switching modes must never change its time
 * range or keyboard target. Repository and model values are summaries of the
 * original turns inside the run, not boundaries that split it.
 */
export function buildAgentsRunStretches(
  source: AgentsDaySource,
  repoOrder: readonly string[] = [],
  gapMinutes: number = AGENTS_RUN_GAP_MINUTES,
  bands: readonly AgentsIntensityBand[] = AGENTS_INTENSITY_BANDS,
): AgentsRunStretch[] {
  const turns: TimelineTurn[] = source.turns
    .map((turn) => {
      const [rawStart, rawEnd, provider, repo, model] = turn as readonly [number, number, string, string?, string?];
      return {
        start: Math.max(0, Math.min(24 * 60, rawStart)),
        end: Math.max(0, Math.min(24 * 60, rawEnd)),
        provider,
        repo: (repo ?? "").trim(),
        model: (model ?? "").trim(),
      };
    })
    .filter((turn) => turn.end > turn.start)
    .sort((left, right) => left.start - right.start || left.end - right.end);
  if (turns.length === 0) return [];

  const safeGapMinutes = Number.isFinite(gapMinutes)
    ? Math.max(0, Math.min(60, gapMinutes))
    : AGENTS_RUN_GAP_MINUTES;
  const repoPriority = new Map(repoOrder.map((repo, index) => [repo, index]));
  const groupedTurns: TimelineTurn[][] = [];
  let current: TimelineTurn[] = [];
  let currentEnd = 0;

  for (const turn of turns) {
    if (current.length === 0 || turn.start <= currentEnd + safeGapMinutes) {
      current.push(turn);
      currentEnd = Math.max(currentEnd, turn.end);
      continue;
    }
    groupedTurns.push(current);
    current = [turn];
    currentEnd = turn.end;
  }
  if (current.length > 0) groupedTurns.push(current);

  return groupedTurns.map((group) => {
    const start = Math.min(...group.map((turn) => turn.start));
    const end = Math.max(...group.map((turn) => turn.end));
    const spans = group.map((turn) => ({ start: turn.start, end: turn.end }));
    const repoMinutes = new Map<string, number>();
    for (const turn of group) {
      repoMinutes.set(turn.repo, (repoMinutes.get(turn.repo) ?? 0) + (turn.end - turn.start));
    }
    const peak = peakConcurrency(spans);
    return {
      start,
      end,
      activeMinutes: total(mergeSpans(spans)),
      peakConcurrency: peak,
      topRepo: rankedRepo(repoMinutes, repoPriority),
      providers: [...new Set(group.map((turn) => turn.provider))].sort(),
      models: [...new Set(group.map((turn) => turn.model).filter(Boolean))].sort(),
      commitCount: source.commits.filter(([minute]) => minute >= start && minute < end).length,
      intensityBand: agentsIntensityBandFor(peak, bands),
    };
  });
}

/**
 * Bucket a day's turns into flow-grid cells of `intervalMinutes`.
 *
 * Concurrency is the peak overlap inside the cell (what "intensity" shows);
 * topRepo is the repo with the most turn-minutes in the cell (what the
 * project colour mode shows). Cells with no agent time are omitted — the
 * grid draws its own empty cells, exactly like the flow chart.
 */
export function buildAgentsGridCells(
  source: AgentsDaySource,
  intervalMinutes: number,
  repoOrder: readonly string[] = [],
): Map<number, AgentsGridCell> {
  const cells = new Map<number, {
    concurrency: number;
    activeMinutes: number;
    repoMinutes: Map<string, number>;
    repoProviders: Map<string, Set<string>>;
    models: Set<string>;
    commitCount: number;
    attended: boolean;
  }>();
  const cellCount = Math.ceil((24 * 60) / intervalMinutes);
  const repoPriority = new Map(repoOrder.map((repo, index) => [repo, index]));
  const cellIndexFor = (minute: number) => Math.floor(minute / intervalMinutes);
  const ensure = (index: number) => {
    let cell = cells.get(index);
    if (!cell) {
      cell = { concurrency: 0, activeMinutes: 0, repoMinutes: new Map(), repoProviders: new Map(), models: new Set(), commitCount: 0, attended: false };
      cells.set(index, cell);
    }
    return cell;
  };

  // Peak concurrency per cell: count overlap of each turn with each cell it
  // crosses, taking the max simultaneous count via a per-cell sweep. A simple
  // per-cell counter over turn coverage over-counts serial turns inside one
  // cell, so sweep boundaries per cell instead.
  const eventsByCell = new Map<number, { at: number; delta: number }[]>();
  for (const turn of source.turns) {
    const [start, end, provider, repo, model] = turn as readonly [number, number, string, string?, string?];
    if (end <= start) continue;
    const firstCell = Math.max(0, cellIndexFor(start));
    const lastCell = Math.min(cellCount - 1, cellIndexFor(Math.max(start, end - 0.001)));
    for (let index = firstCell; index <= lastCell; index += 1) {
      const cellStart = index * intervalMinutes;
      const cellEnd = cellStart + intervalMinutes;
      const overlapStart = Math.max(start, cellStart);
      const overlapEnd = Math.min(end, cellEnd);
      if (overlapEnd <= overlapStart) continue;
      const cell = ensure(index);
      const normalizedRepo = repo?.trim() ?? "";
      cell.repoMinutes.set(normalizedRepo, (cell.repoMinutes.get(normalizedRepo) ?? 0) + (overlapEnd - overlapStart));
      const providers = cell.repoProviders.get(normalizedRepo) ?? new Set<string>();
      providers.add(provider);
      cell.repoProviders.set(normalizedRepo, providers);
      if (model?.trim()) cell.models.add(model.trim());
      let boundaries = eventsByCell.get(index);
      if (!boundaries) {
        boundaries = [];
        eventsByCell.set(index, boundaries);
      }
      boundaries.push({ at: overlapStart, delta: 1 }, { at: overlapEnd, delta: -1 });
    }
  }
  for (const [index, boundaries] of eventsByCell) {
    boundaries.sort((a, b) => a.at - b.at || a.delta - b.delta);
    let current = 0;
    let peak = 0;
    let activeMinutes = 0;
    let previousAt = boundaries[0]?.at ?? 0;
    for (const boundary of boundaries) {
      if (current > 0) activeMinutes += boundary.at - previousAt;
      current += boundary.delta;
      peak = Math.max(peak, current);
      previousAt = boundary.at;
    }
    ensure(index).concurrency = peak;
    ensure(index).activeMinutes = activeMinutes;
  }

  for (const [minute] of source.commits) {
    if (minute < 0 || minute >= 24 * 60) continue;
    ensure(cellIndexFor(minute)).commitCount += 1;
  }

  for (const [start, end] of source.attention) {
    if (end <= start) continue;
    const firstCell = Math.max(0, cellIndexFor(start));
    const lastCell = Math.min(cellCount - 1, cellIndexFor(Math.max(start, end - 0.001)));
    for (let index = firstCell; index <= lastCell; index += 1) {
      const cell = cells.get(index);
      if (cell) cell.attended = true;
    }
  }

  const result = new Map<number, AgentsGridCell>();
  for (const [index, cell] of cells) {
    // Commits remain a Breakdown signal. A commit without overlapping agent
    // time must not paint a fake ×1 activity cell in the Day timeline.
    if (cell.concurrency === 0) continue;
    const repoNames = rankedRepoNames(cell.repoMinutes, repoPriority);
    const topRepo = repoNames[0]?.trim() || null;
    result.set(index * intervalMinutes, {
      minuteOfDay: index * intervalMinutes,
      concurrency: cell.concurrency,
      topRepo,
      activeMinutes: cell.activeMinutes,
      repos: repoNames.map((repo) => ({ repo: repo || null, providers: [...(cell.repoProviders.get(repo) ?? [])].sort() })),
      models: [...cell.models].sort(),
      commitCount: cell.commitCount,
      attended: cell.attended,
    });
  }
  return result;
}

export type AgentsDayCellGroup = {
  readonly startMinute: number;
  readonly endMinute: number;
  readonly cells: readonly AgentsGridCell[];
  readonly concurrency: number;
  readonly topRepo: string | null;
  readonly activeMinutes: number;
  readonly repos: readonly { readonly repo: string | null; readonly providers: readonly string[] }[];
  readonly models: readonly string[];
  readonly commitCount: number;
};

/**
 * Equivalence key for merging adjacent Day timeline cells into one hover group.
 *
 * Current criteria:
 * 1. Peak concurrency matches
 * 2. Dominant repo (topRepo) matches (ensures visual color continuity in repo mode)
 * 3. Exact active tools per repo match
 * 4. Active models match
 *
 * NOTE: Model equality is currently required so we start with conservative,
 * fine-grained grouping. In future iterations, model equality may be relaxed
 * or excluded so that model switches within the same continuous agent session
 * do not fracture the hover group.
 */
export function agentsCellEquivalenceKey(cell: AgentsGridCell): string {
  const repoProviders = [...cell.repos]
    .sort((a, b) => (a.repo ?? "").localeCompare(b.repo ?? ""))
    .map(({ repo, providers }) => `${repo ?? ""}:[${[...providers].sort().join(",")}]`)
    .join(";");
  const models = [...cell.models].sort().join(",");
  return `c:${cell.concurrency}|top:${cell.topRepo ?? ""}|rp:${repoProviders}|m:${models}`;
}

/**
 * Merge adjacent Day grid cells that share the exact same active agent state
 * into continuous hover groups.
 */
export function buildAgentsDayCellGroups(
  cells: ReadonlyMap<number, AgentsGridCell>,
  intervalMinutes: number,
): AgentsDayCellGroup[] {
  if (cells.size === 0) return [];
  const safeInterval = Math.max(1, Math.floor(intervalMinutes));
  const orderedCells = [...cells.values()].sort((left, right) => left.minuteOfDay - right.minuteOfDay);

  const cellGroups: AgentsGridCell[][] = [];
  let currentGroup: AgentsGridCell[] = [];
  let currentKey: string | null = null;
  let previousMinute: number | null = null;

  for (const cell of orderedCells) {
    const key = agentsCellEquivalenceKey(cell);
    const isAdjacent = previousMinute !== null && cell.minuteOfDay === previousMinute + safeInterval;
    if (currentGroup.length > 0 && isAdjacent && key === currentKey) {
      currentGroup.push(cell);
      previousMinute = cell.minuteOfDay;
      continue;
    }
    if (currentGroup.length > 0) {
      cellGroups.push(currentGroup);
    }
    currentGroup = [cell];
    currentKey = key;
    previousMinute = cell.minuteOfDay;
  }
  if (currentGroup.length > 0) {
    cellGroups.push(currentGroup);
  }

  return cellGroups.map((group) => {
    const firstCell = group[0]!;
    const lastCell = group[group.length - 1]!;
    const startMinute = firstCell.minuteOfDay;
    const endMinute = lastCell.minuteOfDay + safeInterval;
    const activeMinutes = group.reduce((sum, c) => sum + c.activeMinutes, 0);
    const commitCount = group.reduce((sum, c) => sum + c.commitCount, 0);

    return {
      startMinute,
      endMinute,
      cells: group,
      concurrency: firstCell.concurrency,
      topRepo: firstCell.topRepo,
      activeMinutes: Math.round(activeMinutes * 10) / 10,
      repos: firstCell.repos,
      models: firstCell.models,
      commitCount,
    };
  });
}

/** Cell width that gives a Week run its internal texture. */
export const AGENTS_SEGMENT_MINUTES = 15;

/** One coloured piece of a run: a stretch of adjacent cells that read alike. */
export type AgentsRunSegment = AgentsRunStretch & { readonly attended: boolean };

/**
 * Split one run into the pieces the Week view paints.
 *
 * A day spent on several agents at once merges into a single run, because
 * parallel sessions leave no five-minute gap anywhere; painting that run with
 * its own peak concurrency then turns seventeen hours into one flat block.
 * The pieces come from the same grid cells the Day view already uses, so the
 * run keeps its identity, hover target, and keyboard focus while the cells
 * carry the rhythm of the day.
 *
 * Boundaries do not depend on the colour mode. A piece ends where either the
 * concurrency band or the top repository changes, in both modes, so switching
 * modes recolours the same pieces instead of moving them.
 */
export function buildAgentsRunSegments(
  run: AgentsRunStretch,
  cells: ReadonlyMap<number, AgentsGridCell>,
  intervalMinutes: number = AGENTS_SEGMENT_MINUTES,
  bands: readonly AgentsIntensityBand[] = AGENTS_INTENSITY_BANDS,
): AgentsRunSegment[] {
  const interval = Math.max(1, Math.floor(intervalMinutes));
  const segments: AgentsRunSegment[] = [];
  let key: string | null = null;
  let current: {
    start: number;
    end: number;
    activeMinutes: number;
    peakConcurrency: number;
    topRepo: string | null;
    providers: Set<string>;
    models: Set<string>;
    commitCount: number;
    attended: boolean;
    intensityBand: AgentsIntensityBand;
  } | null = null;

  const flush = () => {
    if (!current) return;
    segments.push({
      start: current.start,
      end: current.end,
      activeMinutes: Math.round(current.activeMinutes * 10) / 10,
      peakConcurrency: current.peakConcurrency,
      topRepo: current.topRepo,
      providers: [...current.providers].sort(),
      models: [...current.models].sort(),
      commitCount: current.commitCount,
      attended: current.attended,
      intensityBand: current.intensityBand,
    });
    current = null;
    key = null;
  };

  const firstCellStart = Math.floor(run.start / interval) * interval;
  for (let cellStart = firstCellStart; cellStart < run.end; cellStart += interval) {
    const cell = cells.get(cellStart);
    const start = Math.max(run.start, cellStart);
    const end = Math.min(run.end, cellStart + interval);
    if (!cell || end <= start) {
      // A cell with no agent time is a real gap inside the run, and drawing
      // it as one keeps the block honest about when nothing was running.
      flush();
      continue;
    }
    const band = agentsIntensityBandFor(cell.concurrency, bands);
    const cellKey = band.id + "|" + (cell.topRepo ?? "");
    if (!current || key !== cellKey) {
      flush();
      current = {
        start,
        end,
        activeMinutes: 0,
        peakConcurrency: 0,
        topRepo: cell.topRepo,
        providers: new Set<string>(),
        models: new Set<string>(),
        commitCount: 0,
        attended: false,
        intensityBand: band,
      };
      key = cellKey;
    }
    current.end = end;
    // The run may start or end mid-cell, so a cell's active minutes are
    // clipped to the part of it the run actually covers.
    current.activeMinutes += Math.min(cell.activeMinutes, end - start);
    current.peakConcurrency = Math.max(current.peakConcurrency, cell.concurrency);
    current.commitCount += cell.commitCount;
    current.attended = current.attended || cell.attended;
    for (const entry of cell.repos) {
      for (const provider of entry.providers) current.providers.add(provider);
    }
    for (const model of cell.models) current.models.add(model);
  }
  flush();
  return segments;
}

/** Distinct repos that appear as a cell's top repo, most cell-time first. */
export function gridRepoLegend(cells: ReadonlyMap<number, AgentsGridCell>): string[] {
  const counts = new Map<string, number>();
  for (const cell of cells.values()) {
    if (cell.topRepo) counts.set(cell.topRepo, (counts.get(cell.topRepo) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([repo]) => repo);
}

/* ── insight aggregations for the proposal panels ──────────────────────── */

function turnFields(turn: TurnTuple): { start: number; end: number; provider: string; repo: string; model: string } {
  const [start, end, provider, repo, model] = turn as readonly [number, number, string, string?, string?, number?];
  return { start, end, provider, repo: repo ?? "", model: model ?? "" };
}

export type AgentToolRow = {
  readonly provider: string;
  /** Cumulative turn minutes (not overlap-merged; this ranks tools, it is not wall-clock). */
  readonly cumulativeMinutes: number;
  readonly turnCount: number;
  readonly topModel: string | null;
  readonly shareOfCumulative: number;
};

/** Per-tool ranking (codex / claude / …) by cumulative turn time. */
export function agentToolRows(sources: readonly AgentsDaySource[]): AgentToolRow[] {
  const byProvider = new Map<string, { minutes: number; turns: number; modelMinutes: Map<string, number> }>();
  let total = 0;
  for (const source of sources) {
    for (const turn of source.turns) {
      const { start, end, provider, model } = turnFields(turn);
      const minutes = Math.max(0, end - start);
      if (minutes <= 0) continue;
      total += minutes;
      let row = byProvider.get(provider);
      if (!row) {
        row = { minutes: 0, turns: 0, modelMinutes: new Map() };
        byProvider.set(provider, row);
      }
      row.minutes += minutes;
      row.turns += 1;
      if (model) row.modelMinutes.set(model, (row.modelMinutes.get(model) ?? 0) + minutes);
    }
  }
  return [...byProvider.entries()]
    .map(([provider, row]) => {
      let topModel: string | null = null;
      let topMinutes = 0;
      for (const [model, minutes] of row.modelMinutes) {
        if (minutes > topMinutes) {
          topModel = model;
          topMinutes = minutes;
        }
      }
      return {
        provider,
        cumulativeMinutes: row.minutes,
        turnCount: row.turns,
        topModel,
        shareOfCumulative: total > 0 ? (row.minutes / total) * 100 : 0,
      };
    })
    .sort((a, b) => b.cumulativeMinutes - a.cumulativeMinutes);
}

export type AgentModelRow = {
  readonly model: string;
  readonly cumulativeMinutes: number;
  readonly turnCount: number;
  readonly shareOfCumulative: number;
};

/** Per-model ranking by cumulative turn time; unlabelled turns are omitted. */
export function agentModelRows(sources: readonly AgentsDaySource[]): AgentModelRow[] {
  const byModel = new Map<string, { minutes: number; turns: number }>();
  let total = 0;
  for (const source of sources) {
    for (const turn of source.turns) {
      const { start, end, model } = turnFields(turn);
      const minutes = Math.max(0, end - start);
      if (minutes <= 0 || !model) continue;
      total += minutes;
      const row = byModel.get(model) ?? { minutes: 0, turns: 0 };
      row.minutes += minutes;
      row.turns += 1;
      byModel.set(model, row);
    }
  }
  return [...byModel.entries()]
    .map(([model, row]) => ({
      model,
      cumulativeMinutes: row.minutes,
      turnCount: row.turns,
      shareOfCumulative: total > 0 ? (row.minutes / total) * 100 : 0,
    }))
    .sort((a, b) => b.cumulativeMinutes - a.cumulativeMinutes);
}

/** repo → agent provider with the most turn-minutes there. */
export function repoDominantProviders(sources: readonly AgentsDaySource[]): Map<string, string> {
  const byRepo = new Map<string, Map<string, number>>();
  for (const source of sources) {
    for (const turn of source.turns) {
      const { start, end, provider, repo } = turnFields(turn);
      const minutes = Math.max(0, end - start);
      if (minutes <= 0 || !repo) continue;
      let providers = byRepo.get(repo);
      if (!providers) {
        providers = new Map();
        byRepo.set(repo, providers);
      }
      providers.set(provider, (providers.get(provider) ?? 0) + minutes);
    }
  }
  const result = new Map<string, string>();
  for (const [repo, providers] of byRepo) {
    let top: string | null = null;
    let topMinutes = 0;
    for (const [provider, minutes] of providers) {
      if (minutes > topMinutes) {
        top = provider;
        topMinutes = minutes;
      }
    }
    if (top) result.set(repo, top);
  }
  return result;
}

/** repo → cumulative agent turn-minutes spent there. */
export function agentMinutesByRepo(sources: readonly AgentsDaySource[]): Map<string, number> {
  const byRepo = new Map<string, number>();
  for (const source of sources) {
    for (const turn of source.turns) {
      const { start, end, repo } = turnFields(turn);
      const minutes = Math.max(0, end - start);
      if (minutes <= 0 || !repo) continue;
      byRepo.set(repo, (byRepo.get(repo) ?? 0) + minutes);
    }
  }
  return byRepo;
}

export type AgentsHourHistogram = {
  /** 24 values: cumulative agent-work minutes in each logical-day hour. */
  readonly agentWorkMinutes: readonly number[];
  /** 24 values: commits authored in that hour. */
  readonly commits: readonly number[];
  readonly peakAgentWorkHour: number;
  readonly peakCommitHour: number;
};

/**
 * Logical-day work rhythm across several days: when do agents run, when do
 * commits land.
 *
 * Every independently timed turn contributes its overlap with the hour. This
 * intentionally differs from timeline placement, which merges overlaps onto
 * one elapsed clock: four agents running for one hour are four agent-hours of
 * work in this chart, matching the page headline and work-volume summaries.
 */
export function agentsHourHistogram(sources: readonly AgentsDaySource[]): AgentsHourHistogram {
  const agentWorkMinutes = new Array<number>(24).fill(0);
  const commits = new Array<number>(24).fill(0);
  for (const source of sources) {
    for (const turn of source.turns) {
      const { start, end } = turnFields(turn);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
      for (let hour = 0; hour < 24; hour += 1) {
        const hourStart = hour * 60;
        const overlap = Math.min(end, hourStart + 60) - Math.max(start, hourStart);
        if (overlap > 0) agentWorkMinutes[hour] += overlap;
      }
    }
    for (const [minute] of source.commits) {
      if (!Number.isFinite(minute)) continue;
      const hour = Math.floor(minute / 60);
      if (hour >= 0 && hour < 24) commits[hour] += 1;
    }
  }
  const peakAgentWorkHour = agentWorkMinutes.indexOf(Math.max(...agentWorkMinutes));
  const peakCommitHour = commits.indexOf(Math.max(...commits));
  return { agentWorkMinutes, commits, peakAgentWorkHour, peakCommitHour };
}

/**
 * Add restrained headroom above the observed work peak and round the chart to
 * duration-friendly steps. The domain stays useful for a quiet serial hour and
 * expands without a fixed ceiling when several agents run in parallel.
 */
export function agentsRhythmScaleMax(observedPeakMinutes: number): number {
  if (!Number.isFinite(observedPeakMinutes) || observedPeakMinutes <= 0) return 60;
  const stepMinutes = observedPeakMinutes <= 30
    ? 5
    : observedPeakMinutes <= 90
      ? 15
      : observedPeakMinutes <= 240
        ? 30
        : observedPeakMinutes <= 720
          ? 60
          : observedPeakMinutes <= 1_440
            ? 120
            : observedPeakMinutes <= 2_880
              ? 240
              : 480;
  const paddedPeak = observedPeakMinutes * 1.08;
  return Math.max(15, Math.ceil(paddedPeak / stepMinutes) * stepMinutes);
}

export type AgentsInsightNumbers = {
  /** Longest unbroken agent stretch (merged spans), minutes, with its start. */
  readonly longestStretchMinutes: number;
  readonly longestStretchStart: number;
  /** Minutes from first agent activity to last, i.e. the agent "workday" span. */
  readonly activeSpanMinutes: number;
  readonly firstActivityMinute: number | null;
  readonly lastActivityMinute: number | null;
  /** Commits per cumulative agent-hour. */
  readonly commitsPerAgentHour: number;
  /** Median merged-turn stretch length, minutes. */
  readonly medianStretchMinutes: number;
  /** Share of agent wall-clock during 0-6h local. */
  readonly nightSharePercent: number;
  readonly tokens: number;
  readonly sessions: number;
  /** Average tokens per session. */
  readonly tokensPerSession: number;
  /** Net line delta across commits. */
  readonly netLines: number;
};

export function agentsInsightNumbers(
  source: AgentsDaySource,
  model: AgentsDayModel,
  startOfDayMinutes = 0,
): AgentsInsightNumbers {
  const merged = model.agent;
  let longest: MinuteSpan | null = null;
  for (const span of merged) {
    if (!longest || span.end - span.start > longest.end - longest.start) longest = span;
  }
  const durations = merged.map((span) => span.end - span.start).sort((a, b) => a - b);
  const median = durations.length > 0 ? durations[Math.floor(durations.length / 2)]! : 0;
  const first = merged[0]?.start ?? null;
  const last = merged[merged.length - 1]?.end ?? null;
  const boundaryMinutes = normalizeStartOfDayMinutes(startOfDayMinutes);
  const nightStart = logicalMinuteOfDay(0, boundaryMinutes);
  const nightEnd = logicalMinuteOfDay(6 * 60, boundaryMinutes);
  const nightWindows: readonly MinuteSpan[] = nightStart < nightEnd
    ? [{ start: nightStart, end: nightEnd }]
    : [{ start: nightStart, end: 24 * 60 }, { start: 0, end: nightEnd }];
  let nightMinutes = 0;
  for (const span of merged) {
    for (const window of nightWindows) {
      nightMinutes += Math.max(0, Math.min(span.end, window.end) - Math.max(span.start, window.start));
    }
  }
  const tokens = source.tokens ?? 0;
  const sessions = source.sessions ?? 0;
  return {
    longestStretchMinutes: longest ? longest.end - longest.start : 0,
    longestStretchStart: longest?.start ?? 0,
    activeSpanMinutes: first !== null && last !== null ? last - first : 0,
    firstActivityMinute: first,
    lastActivityMinute: last,
    commitsPerAgentHour: model.cumulativeMinutes > 0 ? model.commitCount / (model.cumulativeMinutes / 60) : 0,
    medianStretchMinutes: median,
    nightSharePercent: model.wallClockMinutes > 0 ? (nightMinutes / model.wallClockMinutes) * 100 : 0,
    tokens,
    sessions,
    tokensPerSession: sessions > 0 ? tokens / sessions : 0,
    netLines: model.insertions - model.deletions,
  };
}

export function formatTokens(tokens: number): string {
  if (tokens >= 1e9) return `${(tokens / 1e9).toFixed(1)}B`;
  if (tokens >= 1e6) return `${(tokens / 1e6).toFixed(1)}M`;
  if (tokens >= 1e3) return `${(tokens / 1e3).toFixed(0)}K`;
  return String(tokens);
}
