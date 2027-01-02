import { isExternalHistoryImportSegment } from "@drifty/domain";
import {
  buildProjectPassPrompt,
  buildProjectPassSegmentUnits,
  formatProjectPassAnalysisWindowLine,
  isFailedForegroundCaptureSegment,
  CATEGORY_ORDER,
  PRODUCTIVITY_ORDER,
  PROJECT_ASSIGNMENT_MIN_CONFIDENCE,
  PROJECT_PASS_PROMPT_VERSION,
  type ActivityCategory,
  type ActivitySegment,
  type ActivityClassificationRecord,
  type AiReviewEventInput,
  type Project,
  type ProjectWindowAssignmentRecord,
  type ProjectPassAnalysisWindow,
  type ProjectPassContextPolicy,
  type ProjectPassPromptInput,
  type ProjectPassPromptProject,
  type ProjectPassTrigger,
  type ProductivityLabel,
  type TrackerApi,
} from "@drifty/domain";

import { ManagedLocalAiChatTimeoutError } from "./managedLocalAiChat";
import { LocalProjectPassPacing } from "./localProjectPassPacing";

export { parseProjectPassOutput } from "./projectPassOutputParser";

export const PROJECT_CORRECTION_MIN_CONFIDENCE = 0.8;
export const PROJECT_PASS_MAX_CHUNK_WINDOWS = 128;
export const PROJECT_PASS_CONTEXT_WINDOW_OVERLAP = 4;
export const PROJECT_PASS_MAX_PARALLEL_CHUNKS = 3;
export const PROJECT_PASS_STALE_MS = 3 * 60 * 60 * 1000;

const VALID_CATEGORIES = new Set<string>(CATEGORY_ORDER);
const VALID_PRODUCTIVITY = new Set<string>(PRODUCTIVITY_ORDER);

export interface ProjectPassAssignment {
  readonly id: string;
  readonly projectId: string | null;
  readonly confidence: number;
  readonly reason?: string;
}

export interface ProjectPassCorrection {
  readonly id: string;
  readonly category: string | null;
  readonly productivity: string | null;
  readonly confidence: number;
  readonly reason?: string;
}

export interface ProjectPassOutput {
  readonly assignments: ProjectPassAssignment[];
  readonly corrections: ProjectPassCorrection[];
}

export interface ProjectPassInferenceUsage {
  readonly model?: string | null;
  readonly provider?: string | null;
  readonly tokensIn?: number | null;
  readonly tokensOut?: number | null;
  readonly latencyMs?: number | null;
}

export type ProjectPassFailureKind = "transport" | "content";

export interface ProjectPassInferenceResult {
  /** Local requests may retry smaller evidence sets after context/output exhaustion. */
  readonly retrySmallerInput?: boolean;
  /** Why output is null: the request failed, or the model answered with nothing usable. */
  readonly failureKind?: ProjectPassFailureKind;
  readonly unavailableReason?: import("../settings/intelligenceRouting").AnalysisUnavailableReason;
  readonly output: ProjectPassOutput | null;
  readonly usage: ProjectPassInferenceUsage;
}

/**
 * Provider-agnostic inference. Concrete wiring (OpenRouter / Cloud) is injected.
 * `promptInput` carries the structured chunk so the Drifty Cloud path can send
 * structure and let the edge build the prompt server-side (Option D); local /
 * BYO-key providers ignore it and use the pre-built `prompt`.
 */
export type ProjectPassInference = (prompt: string, promptInput?: ProjectPassPromptInput) => Promise<ProjectPassInferenceResult>;

export function projectPassOutputComplete(output: ProjectPassOutput, input: ProjectPassPromptInput): boolean {
  const ids = new Set(input.coreWindows.map(unit => unit.id));
  const projects = new Set(input.projects.map(project => project.id));
  const seen = new Set<string>();
  for (const assignment of output.assignments) {
    if (!ids.has(assignment.id) || seen.has(assignment.id)
      || !Number.isFinite(assignment.confidence) || assignment.confidence < 0 || assignment.confidence > 1
      || (assignment.projectId !== null && !projects.has(assignment.projectId))) return false;
    seen.add(assignment.id);
  }
  if (seen.size !== ids.size && !(projects.size === 0 && seen.size === 0)) return false;
  const corrected = new Set<string>();
  for (const correction of output.corrections) {
    if (!ids.has(correction.id) || corrected.has(correction.id)
      || !Number.isFinite(correction.confidence) || correction.confidence < 0 || correction.confidence > 1) return false;
    corrected.add(correction.id);
  }
  return true;
}

/** Small models also answer for the read-only neighbours. Drop those; any other unknown id stays and fails the answer. */
function withoutContextDecisions(output: ProjectPassOutput, input: ProjectPassPromptInput): ProjectPassOutput {
  const context = new Set([...input.beforeContextWindows, ...input.afterContextWindows].map(unit => unit.id));
  for (const unit of input.coreWindows) context.delete(unit.id);
  return { assignments: output.assignments.filter(item => !context.has(item.id)), corrections: output.corrections.filter(item => !context.has(item.id)) };
}

/** Retry only incomplete model answers, at most128 ->64 ->32 targets. */
async function inferCompleteProjectChunk(
  inference: ProjectPassInference, prompt: string, input: ProjectPassPromptInput,
  assertCurrent: () => void, depth = 0,
): Promise<ProjectPassInferenceResult> {
  assertCurrent();
  const answer = await inference(prompt, input);
  assertCurrent();
  const result = answer.output ? { ...answer, output: withoutContextDecisions(answer.output, input) } : answer;
  if (result.output && projectPassOutputComplete(result.output, input)) return result;
  if (depth >= 2 || input.coreWindows.length < 2 || (!result.output && !result.retrySmallerInput)) return { ...result, output: null, failureKind: result.output ? "content" : result.failureKind };
  const middle = Math.ceil(input.coreWindows.length / 2);
  const left = input.coreWindows.slice(0, middle), right = input.coreWindows.slice(middle);
  const part = (coreWindows: ProjectPassAnalysisWindow[], before: readonly ProjectPassAnalysisWindow[], after: readonly ProjectPassAnalysisWindow[]): ProjectPassPromptInput => {
    const start = Date.parse(coreWindows[0]!.startedAt), end = Math.max(...coreWindows.map(unit => Date.parse(unit.endedAt)));
    return { ...input, coreWindows,
      beforeContextWindows: before.flatMap(unit => clipContextUnit(unit, start - 720_000, start)).slice(-128),
      afterContextWindows: after.flatMap(unit => clipContextUnit(unit, end, end + 720_000)).slice(0, 128) };
  };
  const parts = [part(left, input.beforeContextWindows, [...right, ...input.afterContextWindows]),
    part(right, [...input.beforeContextWindows, ...left], input.afterContextWindows)];
  const outputs: ProjectPassOutput[] = [];
  let usage = result.usage;
  let complete = true;
  let failureKind: ProjectPassFailureKind | undefined;
  for (const part of parts) {
    const next = await inferCompleteProjectChunk(inference, buildProjectPassPrompt(part), part, assertCurrent, depth + 1);
    usage = { model: next.usage.model ?? usage.model, provider: next.usage.provider ?? usage.provider,
      tokensIn: (usage.tokensIn ?? 0) + (next.usage.tokensIn ?? 0),
      tokensOut: (usage.tokensOut ?? 0) + (next.usage.tokensOut ?? 0),
      latencyMs: (usage.latencyMs ?? 0) + (next.usage.latencyMs ?? 0) };
    if (next.output) outputs.push(next.output); else { complete = false; failureKind = next.failureKind ?? failureKind; }
  }
  return { output: complete ? { assignments: outputs.flatMap(output => output.assignments),
    corrections: outputs.flatMap(output => output.corrections) } : null, failureKind, usage };
}

export function chunkProjectPassWindows(windows: ProjectPassAnalysisWindow[], maxWindows = PROJECT_PASS_MAX_CHUNK_WINDOWS): ProjectPassAnalysisWindow[][] {
  if (windows.length <= maxWindows) return windows.length ? [windows] : [];
  const chunks: ProjectPassAnalysisWindow[][] = [];
  for (let index = 0; index < windows.length; index += maxWindows) {
    chunks.push(windows.slice(index, index + maxWindows));
  }
  return chunks;
}

interface ProjectPassChunkPlan {
  readonly coreWindows: ProjectPassAnalysisWindow[];
  readonly beforeContextWindows: ProjectPassAnalysisWindow[];
  readonly afterContextWindows: ProjectPassAnalysisWindow[];
}

export function planProjectPassChunks(
  windows: ProjectPassAnalysisWindow[],
  maxWindows = PROJECT_PASS_MAX_CHUNK_WINDOWS,
  contextWindowOverlap = PROJECT_PASS_CONTEXT_WINDOW_OVERLAP,
  maxContextWindows = PROJECT_PASS_MAX_CHUNK_WINDOWS,
): ProjectPassChunkPlan[] {
  const chunks = chunkProjectPassWindows(windows, maxWindows);
  return chunks.map((coreWindows, index) => {
    const coreStart = index * maxWindows;
    const coreEnd = coreStart + coreWindows.length;
    if (coreWindows[0]?.decisionUnit === "segment") {
      const start = Date.parse(coreWindows[0].startedAt);
      const end = Math.max(...coreWindows.map(unit => Date.parse(unit.endedAt)));
      return {
        coreWindows,
        beforeContextWindows: windows.slice(0, coreStart).flatMap(unit => clipContextUnit(unit, start - 720_000, start)).slice(-maxContextWindows),
        afterContextWindows: windows.slice(coreEnd).flatMap(unit => clipContextUnit(unit, end, end + 720_000)).slice(0, maxContextWindows),
      };
    }
    return {
      coreWindows,
      beforeContextWindows: windows.slice(Math.max(0, coreStart - contextWindowOverlap), coreStart),
      afterContextWindows: windows.slice(coreEnd, coreEnd + contextWindowOverlap),
    };
  });
}

function clipContextUnit(unit: ProjectPassAnalysisWindow, start: number, end: number): ProjectPassAnalysisWindow[] {
  const a = Math.max(start, Date.parse(unit.startedAt)), b = Math.min(end, Date.parse(unit.endedAt));
  if (b <= a) return [];
  const ratio = (b - a) / (Date.parse(unit.endedAt) - Date.parse(unit.startedAt));
  return [{ ...unit, startedAt: new Date(a).toISOString(), endedAt: new Date(b).toISOString(),
    durationSeconds: unit.durationSeconds * ratio,
    contributors: unit.contributors.map(contributor => ({ ...contributor, durationSeconds: contributor.durationSeconds * ratio,
      contexts: contributor.contexts.map(context => ({ ...context, durationSeconds: context.durationSeconds * ratio })) })) }];
}

function toPromptProject(project: Project): ProjectPassPromptProject {
  return {
    id: project.id,
    name: project.name,
    description: project.description,
    anchors: project.anchors,
  };
}

function projectSignatureOf(projects: readonly ProjectPassPromptProject[]): string {
  return projects
    .map((project) => `${project.id}:${project.name}:${project.description}:${project.anchors.map((a) => `${a.kind}=${a.value}`).join(",")}`)
    .join("|");
}

async function fingerprintOf(canonical: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * What one activity's stored decision depends on, for a model on this computer.
 *
 * Its position in the day, its neighbours and an automatic label are left out:
 * each of those changes by itself during the day (this pass even relabels
 * activities), and asking again costs such a model minutes per batch. A label the
 * person chose still counts, and so does the first label, because a correction
 * cannot apply to an activity that has none.
 */
export function projectPassActivityFingerprint(
  unit: ProjectPassAnalysisWindow,
  projects: readonly ProjectPassPromptProject[],
  workProfile: string | null = null,
): Promise<string> {
  const label = !unit.category ? "none"
    : unit.source && UNTOUCHABLE_SOURCES.has(unit.source) ? `${unit.category}/${unit.productivity}` : "automatic";
  return fingerprintOf([
    PROJECT_PASS_PROMPT_VERSION,
    JSON.stringify(unit.segmentIds),
    `workProfile=${workProfile?.trim() ?? ""}`,
    projectSignatureOf(projects),
    `label=${label}`,
    formatProjectPassAnalysisWindowLine({ ...unit, id: "activity", category: null }),
  ].join("\n")).then((hex) => `pa-${hex}`);
}

export async function projectPassChunkFingerprint(
  windows: ProjectPassAnalysisWindow[],
  projects: ProjectPassPromptProject[],
  workProfile: string | null = null,
  surroundingContext: {
    readonly beforeContextWindows: readonly ProjectPassAnalysisWindow[];
    readonly afterContextWindows: readonly ProjectPassAnalysisWindow[];
  } = { beforeContextWindows: [], afterContextWindows: [] },
): Promise<string> {
  const canonical = [
    PROJECT_PASS_PROMPT_VERSION,
    JSON.stringify(windows.map(unit => [unit.decisionUnit ?? "window", unit.segmentIds])),
    `workProfile=${workProfile?.trim() ?? ""}`,
    projectSignatureOf(projects),
    "before:",
    surroundingContext.beforeContextWindows.map(formatProjectPassAnalysisWindowLine).join("\n"),
    "core:",
    windows.map(formatProjectPassAnalysisWindowLine).join("\n"),
    "after:",
    surroundingContext.afterContextWindows.map(formatProjectPassAnalysisWindowLine).join("\n"),
  ].join("\n");
  return `pp-${await fingerprintOf(canonical)}`;
}

export interface ResolvedProjectApply {
  readonly windowAssignments: ProjectWindowAssignmentRecord[];
  readonly correctionClassifications: ActivityClassificationRecord[];
  readonly correctionEvents: Array<Omit<AiReviewEventInput, "passId">>;
}

export interface ResolveProjectApplyArgs {
  readonly output: ProjectPassOutput;
  readonly windows: ProjectPassAnalysisWindow[];
  readonly segmentsById: Map<string, ActivitySegment>;
  readonly validProjectIds: Set<string>;
  readonly revertedSegmentIds: Set<string>;
  /** One value for the batch, or one per window id. */
  readonly chunkFingerprint: string | ReadonlyMap<string, string>;
  readonly now: string;
  readonly assignMinConfidence?: number;
  readonly correctMinConfidence?: number;
}

const UNTOUCHABLE_SOURCES = new Set(["manual", "rule"]);

/**
 * Pure resolution of a model's chunk output into DB writes. Enforces the trust
 * invariants: assignments below threshold collapse to null, corrections require
 * the high-confidence gate, and manual/rule/reverted classifications are never
 * overwritten.
 */
export function resolveProjectPassApply(args: ResolveProjectApplyArgs): ResolvedProjectApply {
  const assignMin = args.assignMinConfidence ?? PROJECT_ASSIGNMENT_MIN_CONFIDENCE;
  const correctMin = args.correctMinConfidence ?? PROJECT_CORRECTION_MIN_CONFIDENCE;
  const windowsById = new Map(args.windows.map((window) => [window.id, window]));

  const outputAssignmentByWindowId = new Map(args.output.assignments.map((assignment) => [assignment.id, assignment]));
  const windowAssignments: ProjectWindowAssignmentRecord[] = [];
  for (const window of args.windows) {
    const assignment = outputAssignmentByWindowId.get(window.id);
    if (!assignment) continue;
    const confident = typeof assignment?.confidence === "number" && assignment.confidence >= assignMin;
    const projectId =
      confident && assignment?.projectId && args.validProjectIds.has(assignment.projectId) ? assignment.projectId : null;
    windowAssignments.push({
      ...(window.decisionUnit ? { decisionUnit: window.decisionUnit } : {}),
      windowId: window.id,
      windowStartedAt: window.startedAt,
      windowEndedAt: window.endedAt,
      durationSeconds: window.durationSeconds,
      segmentOverlaps: [...window.segmentOverlaps],
      projectId,
      teamProjectId: null,
      source: "ai",
      confidence: typeof assignment?.confidence === "number" ? assignment.confidence : null,
      reason: assignment?.reason ?? null,
      chunkFingerprint: typeof args.chunkFingerprint === "string" ? args.chunkFingerprint : args.chunkFingerprint.get(window.id) ?? null,
      assignedAt: args.now,
    });
  }

  const correctionClassifications: ActivityClassificationRecord[] = [];
  const correctionEvents: Array<Omit<AiReviewEventInput, "passId">> = [];
  for (const correction of args.output.corrections) {
    const window = windowsById.get(correction.id);
    if (!window) continue;
    if (typeof correction.confidence !== "number" || correction.confidence < correctMin) continue;

    for (const segmentId of window.correctionSegmentIds) {
      if (args.revertedSegmentIds.has(segmentId)) continue;
      const segment = args.segmentsById.get(segmentId);
      const current = segment?.classification;
      if (!current) continue;
      if (UNTOUCHABLE_SOURCES.has(current.source)) continue;

      const nextCategory = (correction.category ?? current.category) as ActivityCategory;
      const nextProductivity = (correction.productivity ?? current.productivity) as ProductivityLabel;
      if (!VALID_CATEGORIES.has(nextCategory) || !VALID_PRODUCTIVITY.has(nextProductivity)) continue;
      if (nextCategory === current.category && nextProductivity === current.productivity) continue;

      correctionClassifications.push({
        segmentId,
        category: nextCategory,
        productivity: nextProductivity,
        source: "ai_review",
        confidence: correction.confidence,
        reason: correction.reason ?? null,
        inputFingerprint: current.inputFingerprint ?? `segment:${segmentId}`,
        model: null,
      });
      correctionEvents.push({
        segmentId,
        prevCategory: current.category,
        prevProductivity: current.productivity,
        prevSource: current.source,
        newCategory: nextCategory,
        newProductivity: nextProductivity,
        confidence: correction.confidence,
        reason: correction.reason ?? null,
      });
    }
  }

  return { windowAssignments, correctionClassifications, correctionEvents };
}

export interface ProjectPassBatchLimits {
  readonly maxParallelChunks?: number;
  /** Activities decided in one batch. */
  readonly maxChunkWindows?: number;
  /** Read-only activities shown on each side of a batch. */
  readonly maxContextWindows?: number;
  /**
   * For a model on this computer, where a day can take hours: store each batch as
   * soon as it is answered, ask only about undecided activities, and limit how long
   * automatic passes keep the computer busy.
   */
  readonly saveEachBatch?: boolean;
}

export interface RunProjectPassOptions extends ProjectPassBatchLimits {
  readonly range: { readonly start: string; readonly end: string };
  readonly trigger: ProjectPassTrigger;
  readonly tracker: TrackerApi;
  readonly inference: ProjectPassInference;
  readonly now: () => string;
  readonly startOfDayMinutes?: number;
  readonly contextPolicy: ProjectPassContextPolicy;
  /** User work profile for prompt grounding (privacy-gated by the caller). Null when opted out. */
  readonly workProfile?: string | null;
  /** Reports chunk progress: (completed, total). Fired once with (0, total) up front. */
  readonly onProgress?: (done: number, total: number) => void;
  readonly requestScopeKey?: string;
  readonly persistenceAllowed?: () => boolean;
}

export interface ProjectPassSummary {
  readonly ran: boolean;
  readonly skippedReason?: string;
  readonly chunks: number;
  readonly assignments: number;
  readonly corrections: number;
  /** Corrections rejected by current user choices or disappeared local data. */
  readonly skippedCorrections?: number;
  readonly tokensIn: number;
  readonly tokensOut: number;
  /**
   * Chunks whose inference produced no usable output (HTTP error, unparseable
   * body). These are failures, not "nothing matched", so callers must not
   * present them as a completed empty result.
   */
  readonly failedChunks: number;
  /** Cause of the last failed chunk, when the provider path knows it. */
  readonly failureKind?: ProjectPassFailureKind;
  /** An automatic pass ran out of time or made room for a requested one; batches are left. */
  readonly incomplete?: boolean;
}

interface ProjectPassChunkResult {
  readonly usage: ProjectPassInferenceUsage;
  readonly windowAssignments: ProjectWindowAssignmentRecord[];
  readonly correctionClassifications: ActivityClassificationRecord[];
  readonly correctionEvents: Array<Omit<AiReviewEventInput, "passId">>;
  readonly cached: boolean;
  readonly failed?: boolean;
  readonly failureKind?: ProjectPassFailureKind;
}

class ProjectPassChunksError extends Error {
  constructor(readonly original: unknown, readonly completed: ProjectPassChunkResult[]) {
    super("Project analysis stopped before all batches completed.");
  }
}

let inFlight: Promise<ProjectPassSummary> | null = null;
let inFlightRangeKey: string | null = null;
let queuedTail: Promise<unknown> | null = null;
let requestedPassesWaiting = 0;
const localPacing = new LocalProjectPassPacing();

function askedByPerson(trigger: ProjectPassTrigger): boolean {
  return trigger === "manual" || trigger === "backfill";
}

function projectPassRangeKey(range: { readonly start: string; readonly end: string }): string {
  return `${range.start}..${range.end}`;
}

/**
 * Serialize passes so scheduled + on-open + manual triggers never overlap.
 *
 * Coalescing is keyed on the analyzed range: a caller asking for a WIDER window
 * (project creation backfills the latest 7 days) must not be handed the running
 * today-only pass's promise and told its window is complete. Different ranges
 * queue behind the current run instead of sharing its result.
 */
export function runProjectPass(options: RunProjectPassOptions): Promise<ProjectPassSummary> {
  const rangeKey = JSON.stringify([projectPassRangeKey(options.range), options.requestScopeKey ?? "legacy",
    // An automatic local pass stops early, so a requested one must not settle for its result.
    ...(options.saveEachBatch && askedByPerson(options.trigger) ? ["requested"] : [])]);
  if (inFlight && inFlightRangeKey === rangeKey) return inFlight;

  const waits = queuedTail !== null && askedByPerson(options.trigger);
  if (waits) requestedPassesWaiting += 1;
  const start = (): Promise<ProjectPassSummary> => {
    if (waits) requestedPassesWaiting -= 1;
    inFlightRangeKey = rangeKey;
    inFlight = runProjectPassInner(options).finally(() => {
      inFlight = null;
      inFlightRangeKey = null;
    });
    return inFlight;
  };

  // Include the first pass in the queue tail. A resolved initial tail lets
  // the next range start while that first pass is still doing inference or
  // persistence. Keep the tail until the entire queue drains, including the
  // brief gap between a completed pass and the next one starting.
  const queued = queuedTail ? queuedTail.then(start, start) : start();
  const settled = queued.then(() => undefined, () => undefined);
  queuedTail = settled;
  void settled.then(() => {
    if (queuedTail === settled) queuedTail = null;
  });
  return queued;
}

async function runProjectPassInner(options: RunProjectPassOptions): Promise<ProjectPassSummary> {
  const { tracker, inference, range, trigger } = options;
  const automatic = !askedByPerson(trigger);
  if (options.saveEachBatch) {
    localPacing.useScope(options.requestScopeKey ?? "");
    if (automatic && localPacing.resting(Date.now())) return emptySummary("resting after a long pass");
  }
  const runAt = options.now();
  const [fetchedSegments, projects, teamProjects] = await Promise.all([
    tracker.getTimeline({ start: range.start, end: range.end }),
    tracker.getProjects(),
    tracker.getTeamProjects(),
  ]);
  // Older Windows builds stored failed foreground reads as activity. They
  // cannot contribute to an AI analysis window or a project assignment.
  const segments = fetchedSegments.filter((segment) => !isFailedForegroundCaptureSegment(segment) && !isExternalHistoryImportSegment(segment));
  const activeProjects = projects.filter((project) => project.status === "active");
  // Classify once against the union of personal + subscribed team projects; team
  // assignments route to the local team mirror (below) and never touch the personal
  // project table's FK.
  const activeTeamProjects = teamProjects.filter((project) => project.status === "active");
  const teamProjectIds = new Set(activeTeamProjects.map((project) => project.id));
  const validProjectIds = new Set([
    ...activeProjects.map((project) => project.id),
    ...teamProjectIds,
  ]);

  const promptProjects = [
    ...activeProjects.map((project) => toPromptProject(project)),
    ...activeTeamProjects.map((project) => toPromptProject(project)),
  ];
  const segmentsById = new Map(segments.map((segment) => [segment.id, segment]));
  const windows = buildProjectPassSegmentUnits(segments, {
    range,
    startOfDayMinutes: options.startOfDayMinutes ?? 0,
    completedThrough: runAt,
    contextPolicy: options.contextPolicy,
  });
  if (windows.length === 0) {
    return emptySummary(segments.length === 0 ? "no activity in range" : "no completed activity windows");
  }

  // An unreadable review history cannot establish that a correction was never reverted.
  const reviewEvents = await tracker.getAiReviewEvents({ start: range.start, end: range.end });
  const revertedSegmentIds = new Set(reviewEvents.filter((event) => event.revertedAt).map((event) => event.segmentId));

  // Skip re-analyzing chunks whose fingerprint (core windows + project defs +
  // prompt version) already has fresh fixed-window assignments.
  const cachedWindowsByFingerprint = await tracker
    .getProjectWindowAssignments({ start: range.start, end: range.end })
    .then((rows) => {
      const grouped = new Map<string, Set<string>>();
      for (const row of rows) {
        if (row.stale || !row.chunkFingerprint || row.decisionUnit !== "segment") continue;
        const starts = grouped.get(row.chunkFingerprint) ?? new Set<string>();
        for (const overlap of row.segmentOverlaps) starts.add(overlap.segmentId);
        grouped.set(row.chunkFingerprint, starts);
      }
      return grouped;
    })
    .catch((error: unknown) => {
      // Asking a local model about a whole stored day again can take hours; wait for a readable database.
      if (options.saveEachBatch) throw error;
      return new Map<string, Set<string>>();
    });

  const activityFingerprints = new Map<string, string>();
  let chunks: ProjectPassChunkPlan[];
  if (options.saveEachBatch) {
    const undecided: ProjectPassAnalysisWindow[] = [];
    for (const unit of windows) {
      const fingerprint = await projectPassActivityFingerprint(unit, promptProjects, options.workProfile ?? null);
      activityFingerprints.set(unit.id, fingerprint);
      const decided = cachedWindowsByFingerprint.get(fingerprint);
      if (!decided || !unit.segmentIds.every((id) => decided.has(id))) undecided.push(unit);
    }
    chunks = localPacing
      .batches(undecided, (unit) => activityFingerprints.get(unit.id)!, options.maxChunkWindows ?? PROJECT_PASS_MAX_CHUNK_WINDOWS, automatic)
      .map((coreWindows) => withNeighbours(coreWindows, windows, options.maxContextWindows ?? PROJECT_PASS_MAX_CHUNK_WINDOWS));
    if (chunks.length === 0) return emptySummary("already analyzed");
  } else {
    chunks = planProjectPassChunks(windows, options.maxChunkWindows, undefined, options.maxContextWindows);
  }
  options.onProgress?.(0, chunks.length);
  let tokensIn = 0;
  let tokensOut = 0;
  let model: string | null = null;
  let provider: string | null = null;
  let passId: number | undefined;
  let savedAssignments = 0;
  let proposedCorrections = 0;
  let persistedCorrections = 0;

  /** Store answered batches under this pass. A later call adds to the same pass. */
  const persist = async (answered: readonly ProjectPassChunkResult[]): Promise<void> => {
    for (const { usage } of answered) {
      tokensIn += usage.tokensIn ?? 0;
      tokensOut += usage.tokensOut ?? 0;
      model = usage.model ?? model;
      provider = usage.provider ?? provider;
    }
    assertProjectPassCurrent(options);
    const passRecord = await tracker.recordProjectPass({
      ...(passId === undefined ? {} : { id: passId }),
      rangeStart: range.start,
      rangeEnd: range.end,
      trigger,
      model,
      provider,
      runsCount: windows.length,
      tokensIn,
      tokensOut,
      // Storage counts accepted rows in the same transaction as their decisions.
      assignmentsCount: 0,
      // Accepted corrections increment this atomically when they are persisted.
      correctionsCount: 0,
      promptVersion: PROJECT_PASS_PROMPT_VERSION,
    });
    passId = passRecord.id;

    // One local row owns each fixed window. Personal/team ids are mutually
    // exclusive, which prevents stale attribution from surviving a scope change.
    const assignments = answered.flatMap((result) => result.windowAssignments).map((assignment) => {
      const isTeam = Boolean(assignment.projectId && teamProjectIds.has(assignment.projectId));
      return {
        ...assignment,
        projectId: isTeam ? null : assignment.projectId,
        teamProjectId: isTeam ? assignment.projectId : null,
        passId: passRecord.id,
      } satisfies ProjectWindowAssignmentRecord;
    });
    assertProjectPassCurrent(options);
    if (assignments.length) savedAssignments += (await tracker.saveProjectWindowAssignments(assignments)).saved;
    const corrections = answered.flatMap((result) => result.correctionClassifications);
    if (corrections.length) {
      assertProjectPassCurrent(options);
      const result = await tracker.saveClassifications(corrections.map((record) => ({ ...record, reviewPassId: passRecord.id })));
      proposedCorrections += corrections.length;
      persistedCorrections += result.saved;
    }
  };

  let stopped = false;
  let stopError: unknown;
  const askChunk = async (chunk: ProjectPassChunkPlan): Promise<ProjectPassChunkResult> => {
    const fingerprint = options.saveEachBatch ? activityFingerprints : await projectPassChunkFingerprint(
      chunk.coreWindows,
      promptProjects,
      options.workProfile ?? null,
      {
        beforeContextWindows: chunk.beforeContextWindows,
        afterContextWindows: chunk.afterContextWindows,
      },
    );
    const cachedWindowStarts = typeof fingerprint === "string" ? cachedWindowsByFingerprint.get(fingerprint) : undefined;
    if (cachedWindowStarts && chunk.coreWindows.every((window) => window.segmentIds.every(id => cachedWindowStarts.has(id)))) {
      // Identical prompt already analyzed; reuse the stored assignments untouched.
      return { usage: {}, windowAssignments: [], correctionClassifications: [], correctionEvents: [], cached: true };
    }
    const promptInput: ProjectPassPromptInput = {
      beforeContextWindows: chunk.beforeContextWindows,
      coreWindows: chunk.coreWindows,
      afterContextWindows: chunk.afterContextWindows,
      workProfile: options.workProfile ?? null,
      projects: promptProjects,
    };
    assertProjectPassCurrent(options);
    const prompt = buildProjectPassPrompt(promptInput);
    const { output, usage, failureKind } = await inferCompleteProjectChunk(inference, prompt, promptInput, () => assertProjectPassCurrent(options));
    // A null output means the provider call failed or returned something we
    // could not parse. Recording it as an ordinary empty chunk would make a
    // transport failure indistinguishable from "no project matched".
    if (!output) return { usage, windowAssignments: [], correctionClassifications: [], correctionEvents: [], cached: false, failed: true, failureKind };
    const resolved = resolveProjectPassApply({
      output,
      windows: chunk.coreWindows,
      segmentsById,
      validProjectIds,
      revertedSegmentIds,
      chunkFingerprint: fingerprint,
      now: runAt,
    });
    return { usage, ...resolved, cached: false };
  };
  const askAndStoreChunk = async (chunk: ProjectPassChunkPlan): Promise<ProjectPassChunkResult> => {
    const keys = chunk.coreWindows.map((unit) => activityFingerprints.get(unit.id)!);
    try {
      const result = await askChunk(chunk);
      // Only the model's own failure counts against an activity, not an unreachable runtime.
      if (!result.failed) localPacing.answered(keys);
      else if (result.failureKind === "content") localPacing.unanswered(keys);
      await persist([result]);
      return result;
    } catch (error) {
      if (error instanceof ManagedLocalAiChatTimeoutError) localPacing.unanswered(keys);
      throw error;
    }
  };
  const startedAt = Date.now();
  const leaveRest = () => Boolean(options.saveEachBatch) && automatic
    && (requestedPassesWaiting > 0 || localPacing.outOfTime(startedAt, Date.now()));
  const results = await runProjectPassChunks(chunks, options.saveEachBatch ? askAndStoreChunk : askChunk,
    (done) => options.onProgress?.(done, chunks.length), options.maxParallelChunks, leaveRest).finally(() => {
    if (options.saveEachBatch) localPacing.finished(startedAt, Date.now());
  }).catch(error => {
    if (!(error instanceof ProjectPassChunksError)) throw error;
    stopped = true;
    stopError = error.original;
    // Complete batches survive a quota/transport failure. Settings/account
    // invalidation still fails closed at the persistence checks below.
    if (!error.completed.some(result => !result.cached)) throw error.original;
    return error.completed;
  });

  const failureKind = results.filter(result => result.failed && result.failureKind).pop()?.failureKind;
  const failedChunks = results.reduce((count, result) => (result.failed ? count + 1 : count), 0);

  if (results.length > 0 && results.every((result) => result.cached)) {
    if (stopped) throw stopError;
    return { ...emptySummary("already analyzed"), chunks: chunks.length };
  }

  if (!options.saveEachBatch) await persist(results);

  if (stopped) throw stopError;

  return {
    ran: true,
    chunks: chunks.length,
    assignments: savedAssignments,
    corrections: persistedCorrections,
    skippedCorrections: proposedCorrections - persistedCorrections,
    tokensIn,
    tokensOut,
    failedChunks,
    ...(failureKind ? { failureKind } : {}),
    ...(results.length < chunks.length ? { incomplete: true } : {}),
  };
}

function emptySummary(skippedReason: string): ProjectPassSummary {
  return { ran: false, skippedReason, chunks: 0, assignments: 0, corrections: 0, tokensIn: 0, tokensOut: 0, failedChunks: 0 };
}

/** A batch of undecided activities with the day's real neighbours around it, decided or not. */
function withNeighbours(coreWindows: ProjectPassAnalysisWindow[], windows: ProjectPassAnalysisWindow[], maxContextWindows: number): ProjectPassChunkPlan {
  const start = Date.parse(coreWindows[0]!.startedAt);
  const end = Math.max(...coreWindows.map((unit) => Date.parse(unit.endedAt)));
  return {
    coreWindows,
    beforeContextWindows: windows.slice(0, windows.indexOf(coreWindows[0]!)).flatMap((unit) => clipContextUnit(unit, start - 720_000, start)).slice(-maxContextWindows),
    afterContextWindows: windows.slice(windows.indexOf(coreWindows[coreWindows.length - 1]!) + 1).flatMap((unit) => clipContextUnit(unit, end, end + 720_000)).slice(0, maxContextWindows),
  };
}

async function runProjectPassChunks(
  chunks: readonly ProjectPassChunkPlan[],
  runChunk: (chunk: ProjectPassChunkPlan) => Promise<ProjectPassChunkResult>,
  onChunkComplete: (done: number) => void,
  maxParallelChunks = PROJECT_PASS_MAX_PARALLEL_CHUNKS,
  shouldStop: () => boolean = () => false,
): Promise<ProjectPassChunkResult[]> {
  const results = new Map<number, ProjectPassChunkResult>();
  let nextIndex = 0;
  let completed = 0;
  let failed = false;
  let failure: unknown;
  const workerCount = Math.min(Math.max(1, Math.floor(maxParallelChunks)), PROJECT_PASS_MAX_PARALLEL_CHUNKS, chunks.length);
  const runWorker = async () => {
    for (;;) {
      if (failed || shouldStop()) return;
      const index = nextIndex;
      nextIndex += 1;
      const chunk = chunks[index];
      if (!chunk) return;
      try {
        results.set(index, await runChunk(chunk));
      } catch (error) {
        if (!failed) failure = error;
        failed = true;
        return;
      }
      completed += 1;
      onChunkComplete(completed);
    }
  };
  // A rejected chunk must not release the pass queue while sibling provider
  // requests are still active. Stop new chunks and drain those already started.
  await Promise.all(Array.from({ length: workerCount }, runWorker));
  const completedResults = chunks.flatMap((_, index) => {
    const result = results.get(index);
    return result ? [result] : [];
  });
  if (failed) throw new ProjectPassChunksError(failure, completedResults);
  return completedResults;
}

function assertProjectPassCurrent(options: RunProjectPassOptions): void {
  if (options.persistenceAllowed && !options.persistenceAllowed()) throw new Error("Intelligence settings changed during analysis.");
}
