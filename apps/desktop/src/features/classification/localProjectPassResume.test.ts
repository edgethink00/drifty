import { afterEach, describe, expect, it, vi } from "vitest";
import type { ActivitySegment, Project, ProjectPassRunInput, ProjectWindowAssignmentRecord, TrackerApi } from "@drifty/domain";
import { runProjectPass, type ProjectPassInference, type RunProjectPassOptions } from "./aiProjectReviewService";
import { ManagedLocalAiChatTimeoutError } from "./managedLocalAiChat";
import { projectPassBatchLimits } from "./projectPassInference";

const DAY = Date.parse("2026-04-06T09:00:00Z");
const MINUTE = 60_000;

function activity(index: number, minute = index): ActivitySegment {
  return { id: String(index), platform: "windows", source: "win32-foreground", appName: index % 3 ? "Code" : "Slack",
    startedAt: new Date(DAY + minute * MINUTE).toISOString(), endedAt: new Date(DAY + (minute + 1) * MINUTE).toISOString(), durationSeconds: 60,
    classification: { category: "workspace", productivity: "focus", source: "llm", confidence: 0.8, inputFingerprint: `f${index}` } } as unknown as ActivitySegment;
}

const project = (name = "Atlas") => ({ id: "p1", name, description: "web", color: "#000", status: "active", anchors: [], createdAt: "", updatedAt: "" }) as Project;

/** Keeps rows the way the tracker does: one decision per activity, one row per pass. */
function createStore(segments: ActivitySegment[]) {
  const rows = new Map<string, ProjectWindowAssignmentRecord>();
  const passes = new Map<number, ProjectPassRunInput>();
  const store = { segments, rows, passes, projects: [project()], saves: 0 };
  const tracker = {
    getTimeline: async () => store.segments,
    getProjects: async () => store.projects,
    getTeamProjects: async () => [],
    getAiReviewEvents: async () => [],
    getProjectWindowAssignments: vi.fn(async () => [...rows.values()]),
    recordProjectPass: async (input: ProjectPassRunInput) => {
      const id = input.id ?? passes.size + 1;
      passes.set(id, input);
      return { id, ranAt: "" };
    },
    saveProjectWindowAssignments: async (items: ProjectWindowAssignmentRecord[]) => {
      store.saves += 1;
      for (const row of items) {
        expect(passes.has(row.passId!)).toBe(true);
        rows.set(row.segmentOverlaps[0]!.segmentId, row);
      }
      return { saved: items.length, skippedManual: 0 };
    },
    saveClassifications: async (items: { segmentId: string; category: string; source: string }[]) => {
      store.segments = store.segments.map(segment => {
        const item = items.find(candidate => candidate.segmentId === segment.id);
        return item ? { ...segment, classification: { ...segment.classification, ...item } } as unknown as ActivitySegment : segment;
      });
      return { saved: items.length };
    },
  } as unknown as TrackerApi;
  return { store, tracker };
}

const asked: string[] = [];
const answerAll = (corrections = false): ProjectPassInference => async (_prompt, input) => {
  const ids = input!.coreWindows.map(unit => unit.segmentIds[0]!);
  asked.push(...ids);
  return { output: { assignments: input!.coreWindows.map(unit => ({ id: unit.id, projectId: "p1", confidence: 0.9 })),
    corrections: corrections ? input!.coreWindows.slice(0, 1).map(unit => ({ id: unit.id, category: "communication", productivity: "focus", confidence: 0.95 })) : [] },
  usage: { model: "local", provider: "managed_local", tokensIn: 10, tokensOut: 2 } };
};

function options(tracker: TrackerApi, inference: ProjectPassInference, extra: Partial<RunProjectPassOptions> = {}): RunProjectPassOptions {
  return { ...projectPassBatchLimits("managed_local"), range: { start: "2026-04-06T00:00:00Z", end: "2026-04-07T00:00:00Z" }, tracker, inference,
    trigger: "schedule", contextPolicy: { siteUrl: true, windowTitle: true, contentContext: true }, now: () => "2026-04-07T00:00:00Z", ...extra };
}

const many = (count: number) => Array.from({ length: count }, (_, index) => activity(index));
const relabel = (segment: ActivitySegment, category: string, source: string) =>
  ({ ...segment, classification: { ...segment.classification, category, source } }) as unknown as ActivitySegment;

afterEach(() => { asked.length = 0; vi.useRealTimers(); });

describe("finished local batches", () => {
  it("are stored before the next one is asked, under one pass", async () => {
    const { store, tracker } = createStore(many(24));
    const savedBefore: number[] = [];
    const answer = answerAll();
    await runProjectPass(options(tracker, async (prompt, input) => { savedBefore.push(store.rows.size); return answer(prompt, input); }));
    expect(savedBefore).toEqual([0, 8, 16]);
    expect(store.rows.size).toBe(24);
    expect(store.passes.size).toBe(1);
    expect(store.passes.get(1)).toMatchObject({ tokensIn: 30, tokensOut: 6, model: "local" });
  });

  it("survive the app closing midway, and the next run asks only for the rest", async () => {
    const { store, tracker } = createStore(many(24));
    const answer = answerAll();
    let calls = 0;
    // The closed app never gets an answer to its second request.
    vi.resetModules();
    const closed = await import("./aiProjectReviewService");
    void closed.runProjectPass(options(tracker, async (prompt, input) => (++calls > 1 ? new Promise(() => {}) : answer(prompt, input))));
    await vi.waitFor(() => expect(calls).toBe(2));
    expect(store.rows.size).toBe(8);

    asked.length = 0;
    vi.resetModules();
    const reopened = await import("./aiProjectReviewService");
    expect(await reopened.runProjectPass(options(tracker, answer))).toMatchObject({ assignments: 16, failedChunks: 0 });
    expect(asked).toEqual(many(24).slice(8).map(segment => segment.id));
  });

  it("are not stored once settings or the account changed", async () => {
    const { store, tracker } = createStore(many(24));
    const answer = answerAll();
    let current = true, calls = 0;
    await expect(runProjectPass(options(tracker, async (prompt, input) => { if (++calls === 2) current = false; return answer(prompt, input); },
      { persistenceAllowed: () => current }))).rejects.toThrow("Intelligence settings changed");
    expect(store.rows.size).toBe(8);
    expect(calls).toBe(2);
  });
});

describe("activities a local pass already decided", () => {
  it("are not asked again after the pass corrects a label itself", async () => {
    const { store, tracker } = createStore(many(24));
    await runProjectPass(options(tracker, answerAll(true)));
    expect(store.segments.filter(segment => segment.classification?.source === "ai_review")).toHaveLength(3);
    asked.length = 0;
    expect(await runProjectPass(options(tracker, answerAll(true)))).toMatchObject({ ran: false, skippedReason: "already analyzed" });
    expect(asked).toEqual([]);
  });

  it("are not asked again when automatic classification relabels them or an earlier activity appears", async () => {
    const { store, tracker } = createStore(many(24));
    await runProjectPass(options(tracker, answerAll()));
    asked.length = 0;
    store.segments = [activity(100, -30), ...store.segments.map((segment, index) => (index === 10 ? relabel(segment, "communication", "app-db") : segment))];
    await runProjectPass(options(tracker, answerAll()));
    expect(asked).toEqual(["100"]);
  });

  it("are asked again, alone, after the person labels one or a label first arrives", async () => {
    const { store, tracker } = createStore(many(24).map((segment, index) => (index === 3 ? { ...segment, classification: null } as unknown as ActivitySegment : segment)));
    await runProjectPass(options(tracker, answerAll()));
    asked.length = 0;
    store.segments = store.segments.map((segment, index) => (index === 3 ? activity(3) : index === 10 ? relabel(segment, "learning", "manual") : segment));
    await runProjectPass(options(tracker, answerAll()));
    expect(asked).toEqual(["3", "10"]);
  });

  it("are all asked again after a project is edited", async () => {
    const { store, tracker } = createStore(many(24));
    await runProjectPass(options(tracker, answerAll()));
    asked.length = 0;
    store.projects = [project("Atlas relaunch")];
    await runProjectPass(options(tracker, answerAll()));
    expect(asked).toHaveLength(24);
  });

  it("are not asked again because the saved decisions could not be read", async () => {
    const { tracker } = createStore(many(8));
    vi.mocked(tracker.getProjectWindowAssignments).mockRejectedValueOnce(new Error("database is locked"));
    await expect(runProjectPass(options(tracker, answerAll()))).rejects.toThrow("database is locked");
    expect(asked).toEqual([]);
  });
});

describe("automatic local passes", () => {
  const taking = (minutes: number): ProjectPassInference => {
    const answer = answerAll();
    return async (prompt, input) => { vi.setSystemTime(Date.now() + minutes * MINUTE); return answer(prompt, input); };
  };

  it("stop after twenty minutes and continue where they left off, unlike a pass the person asks for", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { store, tracker } = createStore(many(80));
    const scope = { requestScopeKey: "long" };
    expect(await runProjectPass(options(tracker, taking(7), scope))).toMatchObject({ ran: true, assignments: 24, incomplete: true });
    vi.setSystemTime(Date.now() + 40 * MINUTE);
    expect(await runProjectPass(options(tracker, taking(7), scope))).toMatchObject({ assignments: 24, incomplete: true });
    const requested = await runProjectPass(options(tracker, taking(7), { ...scope, trigger: "manual" }));
    expect(requested).toMatchObject({ assignments: 32 });
    expect(requested.incomplete).toBeUndefined();
    expect(asked).toEqual(many(80).map(segment => segment.id));
    expect(store.rows.size).toBe(80);
  });

  it("rest as long as the last pass took, but never block one the person asks for", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { store, tracker } = createStore(many(8));
    const scope = { requestScopeKey: "slow" };
    await runProjectPass(options(tracker, taking(45), scope));
    store.segments = many(9);
    vi.setSystemTime(Date.now() + 44 * MINUTE);
    expect(await runProjectPass(options(tracker, answerAll(), scope))).toMatchObject({ ran: false });
    expect(await runProjectPass(options(tracker, answerAll(), { ...scope, trigger: "manual" }))).toMatchObject({ assignments: 1 });
    store.segments = many(10);
    vi.setSystemTime(Date.now() + 1 * MINUTE);
    expect(await runProjectPass(options(tracker, answerAll(), scope))).toMatchObject({ assignments: 1 });
  });

  it("do not rest once the model or account changed", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { tracker, store } = createStore(many(8));
    await runProjectPass(options(tracker, taking(45), { requestScopeKey: "a" }));
    store.segments = many(9);
    expect(await runProjectPass(options(tracker, answerAll(), { requestScopeKey: "b" }))).toMatchObject({ assignments: 1 });
  });

  it.each(["2026-04-05T00:00:00Z", "2026-04-06T00:00:00Z"])("make room after the current batch for a pass the person asks for from %s", async (start) => {
    const { store, tracker } = createStore(many(24));
    const answer = answerAll();
    const order: string[] = [];
    let requested: Promise<unknown> | undefined;
    const scope = { requestScopeKey: "room" };
    const first = await runProjectPass(options(tracker, async (prompt, input) => {
      order.push("automatic");
      requested ??= runProjectPass(options(tracker, async (p, i) => { order.push("requested"); return answer(p, i); },
        { ...scope, trigger: "manual", range: { start, end: "2026-04-07T00:00:00Z" } }));
      return answer(prompt, input);
    }, scope));
    expect(first).toMatchObject({ ran: true, assignments: 8, incomplete: true });
    await requested;
    expect(order).toEqual(["automatic", "requested", "requested"]);
    expect(store.rows.size).toBe(24);
  });

  it("do not give up on activities while the model cannot be reached", async () => {
    const { store, tracker } = createStore(many(8));
    for (let tick = 0; tick < 6; tick += 1) {
      await runProjectPass(options(tracker, async () => { throw new Error("connection refused"); }, { requestScopeKey: "down" })).catch(() => undefined);
    }
    await runProjectPass(options(tracker, answerAll(), { requestScopeKey: "down" }));
    expect(store.rows.size).toBe(8);
  });

  it("get past an activity the model cannot answer and stop asking about it", async () => {
    const { store, tracker } = createStore(many(24));
    const answer = answerAll();
    const inference: ProjectPassInference = vi.fn<ProjectPassInference>(async (prompt, input) => {
      if (input!.coreWindows.some(unit => unit.segmentIds.includes("2"))) throw new ManagedLocalAiChatTimeoutError();
      return answer(prompt, input);
    });
    for (let tick = 0; tick < 5; tick += 1) await runProjectPass(options(tracker, inference)).catch(() => undefined);
    expect(store.rows.size).toBe(23);
    const settled = vi.mocked(inference).mock.calls.length;
    expect(await runProjectPass(options(tracker, inference))).toMatchObject({ ran: false });
    expect(inference).toHaveBeenCalledTimes(settled);
    // A run the person asks for tries it again.
    await runProjectPass(options(tracker, answer, { trigger: "manual" }));
    expect(store.rows.size).toBe(24);
  });
});

describe("Cloud, own-key and own-server passes", () => {
  it.each([["cloud", 1], ["openrouter", 1], ["openai", 1], ["anthropic", 1], ["self_hosted", 2]] as const)("keep one save per pass and the same requests for %s", async (provider, requests) => {
    const { store, tracker } = createStore(many(24));
    const inference = vi.fn(answerAll());
    const { saveEachBatch: _save, maxChunkWindows: _chunk, maxContextWindows: _context, maxParallelChunks: _parallel, ...common } = options(tracker, inference);
    const run = () => runProjectPass({ ...common, ...projectPassBatchLimits(provider) });
    await run();
    expect(inference).toHaveBeenCalledTimes(requests);
    expect(store.saves).toBe(1);
    expect(store.passes.size).toBe(1);
    await run();
    expect(inference).toHaveBeenCalledTimes(requests);
    // A changed label still reviews its batch again on these connections.
    store.segments = store.segments.map((segment, index) => (index === 10 ? relabel(segment, "communication", "app-db") : segment));
    await run();
    expect(inference).toHaveBeenCalledTimes(requests + 1);
  });
});
