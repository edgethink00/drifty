// QA-only receive coordinator. No default registration/handshake occurs in
// the installed desktop. A native owner supplies the private checkpoint and
// bounded screen cleanup bridge before this can run.
export type BoundedScope = Readonly<{ account: string; device: string; generation: number }>;
export type BoundedPageRequest = "bounded-cut-pull" | "bounded-repair-pull";

export type BoundedQaDeps = {
  scope: BoundedScope;
  isCurrent: () => boolean;
  fetchPage: (action: BoundedPageRequest, cursor: string | null) => Promise<unknown>;
  checkpoint: (payload: Record<string, unknown>) => Promise<unknown>;
  // No cursor acknowledgement until the tracker receipt and all screen/memory
  // cleanup have completed for this scope. A rejection leaves the cut pending.
  applyCut: (intent: Readonly<{ scope: BoundedScope; receiptUid: string; start: string; end: string }>) => Promise<void>;
};

function object(input: unknown): Record<string, unknown> {
  if (input === null || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid bounded sync response");
  return input as Record<string, unknown>;
}
function text(input: unknown): string {
  if (typeof input !== "string" || !input || input.length > 128) throw new Error("Invalid bounded sync response");
  return input;
}
function cursor(input: unknown): string | null {
  return input === null ? null : text(input);
}

export async function receiveBoundedHistoryQa(deps: BoundedQaDeps): Promise<boolean> {
  const { scope } = deps;
  const current = async <T>(run: () => Promise<T>): Promise<T> => {
    if (!deps.isCurrent()) throw new Error("Bounded sync scope changed");
    const value = await run();
    if (!deps.isCurrent()) throw new Error("Bounded sync scope changed");
    return value;
  };
  const checkpoint = async (payload: Record<string, unknown>) => object(await current(() => deps.checkpoint({ ...payload, scope })));
  const pull = async (action: BoundedPageRequest, after: string | null) => {
    const envelope = object(await current(() => deps.fetchPage(action, after)));
    if (envelope.accountId !== scope.account || envelope.deviceId !== scope.device || envelope.syncGeneration !== scope.generation) {
      throw new Error("Bounded sync scope changed");
    }
    const page = object(envelope.result);
    if (page.syncGeneration !== scope.generation || !Array.isArray(page.rows) || page.rows.length > 1 || typeof page.hasMore !== "boolean") {
      throw new Error("Invalid bounded sync page");
    }
    if (page.rows.length === 0 ? page.hasMore || page.nextCursor !== null : cursor(page.nextCursor) === after || page.nextCursor === null) {
      throw new Error("Bounded sync page did not advance");
    }
    return { page, row: page.rows.length ? object(page.rows[0]) : null };
  };
  const load = await checkpoint({ operation: "load" });
  let cutCursor = cursor(load.cutCursor);
  let repairCursor = cursor(load.repairCursor);
  for (let i = 0; i < 100; i++) {
    const { page, row } = await pull("bounded-cut-pull", cutCursor);
    if (!row) break;
    const uid = text(row.deletion_uid);
    const start = text(row.start_at);
    const end = text(row.end_at);
    const next = text(page.nextCursor);
    const prepared = await checkpoint({ operation: "stage-cut", expected: cutCursor, delivery: { uid, start, end, cursor: next } });
    const receiptUid = text(prepared.receiptUid);
    await current(() => deps.applyCut({ scope, receiptUid, start, end }));
    const finished = await checkpoint({ operation: "finish-cut", uid });
    if (finished.cursor !== next) throw new Error("Bounded cut checkpoint did not match");
    cutCursor = next;
    if (!page.hasMore) break;
    if (i === 99) return false; // Don't send old activity while a cut remains.
  }
  for (let i = 0; i < 100; i++) {
    const { page, row } = await pull("bounded-repair-pull", repairCursor);
    if (!row) return true;
    const head = object(page.cutHead);
    if (head.cursor !== cutCursor) throw new Error("Bounded history received a newer cut; refresh before repair");
    const event = { event: row, cutHead: head };
    await checkpoint({ operation: "stage-repair", expected: repairCursor, ...event });
    const finished = await checkpoint({ operation: "commit-repair", ...event });
    if (finished.cursor !== page.nextCursor) throw new Error("Bounded repair checkpoint did not match");
    repairCursor = text(finished.cursor);
    if (!page.hasMore) return true;
  }
  return false;
}
