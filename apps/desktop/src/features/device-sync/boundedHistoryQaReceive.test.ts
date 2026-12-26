import { describe, expect, it, vi } from "vitest";
import { receiveBoundedHistoryQa, type BoundedQaDeps, type BoundedPageRequest } from "./boundedHistoryQaReceive";

const scope = { account: "owner", device: "registered-installation", generation: 4 };
const bounds = { start_at: "2026-12-26T10:10:00Z", end_at: "2026-12-26T10:20:00Z" };
const cut = { ...bounds, deletion_uid: "cut-1" };
const repair = { requestUid: "repair-1" };
const page = (row: unknown | null, nextCursor: string | null, head?: string) => ({
  accountId: scope.account, deviceId: scope.device, syncGeneration: scope.generation,
  result: { rows: row ? [row] : [], nextCursor, hasMore: false, syncGeneration: scope.generation,
    ...(head === undefined ? {} : { cutHead: { cursor: head } }) },
});

function fixture() {
  let cutCursor: string | null = null;
  let repairCursor: string | null = null;
  let active = true;
  let calls: string[] = [];
  const fetchPage = vi.fn(async (action: BoundedPageRequest, after: string | null) => action === "bounded-cut-pull"
    ? after === null ? page(cut, "after-cut") : page(null, null)
    : after === null ? page(repair, "after-repair", "after-cut") : page(null, null));
  const checkpoint = vi.fn(async (payload: Record<string, unknown>) => {
    expect(payload.scope).toEqual(scope);
    calls.push(String(payload.operation));
    switch (payload.operation) {
      case "load": return { cutCursor, repairCursor };
      case "stage-cut":
        expect(payload.expected).toBe(cutCursor);
        return { receiptUid: "cut-local-receipt" };
      case "finish-cut":
        cutCursor = "after-cut";
        return { cursor: cutCursor };
      case "stage-repair":
        expect(payload.expected).toBe(repairCursor);
        return {};
      case "commit-repair":
        repairCursor = "after-repair";
        return { cursor: repairCursor };
      default: throw new Error("Unexpected fixture operation");
    }
  });
  const applyCut = vi.fn<BoundedQaDeps["applyCut"]>(async () => { calls.push("apply-cut"); });
  return { deps: { scope, isCurrent: () => active, fetchPage, checkpoint, applyCut }, calls: () => calls,
    switchAccount: () => { active = false; }, resetTrace: () => { calls = []; } };
}

describe("isolated bounded receive", () => {
  it("retries the same cut after a lost local response and only then writes repair", async () => {
    const qa = fixture();
    qa.deps.applyCut.mockImplementationOnce(async () => { throw new Error("local response interrupted"); });
    await expect(receiveBoundedHistoryQa(qa.deps)).rejects.toThrow("interrupted");
    expect(qa.calls()).toEqual(["load", "stage-cut"]);
    qa.resetTrace();
    await receiveBoundedHistoryQa(qa.deps);
    expect(qa.calls()).toEqual(["load", "stage-cut", "apply-cut", "finish-cut", "stage-repair", "commit-repair"]);
    const intent = { scope, receiptUid: "cut-local-receipt", start: bounds.start_at, end: bounds.end_at };
    expect(qa.deps.applyCut.mock.calls).toEqual([[intent], [intent]]);
    qa.resetTrace();
    await receiveBoundedHistoryQa(qa.deps);
    expect(qa.calls()).toEqual(["load"]);
  });

  it("does not stage a reply for a different installation or an account that just switched", async () => {
    const qa = fixture();
    qa.deps.fetchPage.mockResolvedValueOnce({ ...page(cut, "after-cut"), deviceId: "other" });
    await expect(receiveBoundedHistoryQa(qa.deps)).rejects.toThrow("scope changed");
    qa.deps.fetchPage.mockImplementationOnce(async () => { qa.switchAccount(); return page(cut, "after-cut"); });
    await expect(receiveBoundedHistoryQa(qa.deps)).rejects.toThrow("scope changed");
    expect(qa.calls()).toEqual(["load", "load"]);
  });

  it("does not stage a repair if another cut appeared during the pull", async () => {
    const qa = fixture();
    qa.deps.fetchPage.mockResolvedValueOnce(page(cut, "after-cut"));
    qa.deps.fetchPage.mockResolvedValueOnce(page(repair, "after-repair", "newer-cut"));
    await expect(receiveBoundedHistoryQa(qa.deps)).rejects.toThrow("newer cut");
    expect(qa.calls()).toEqual(["load", "stage-cut", "apply-cut", "finish-cut"]);
  });
});
