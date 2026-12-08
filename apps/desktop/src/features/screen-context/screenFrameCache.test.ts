import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ScreenFrameCache } from "./screenFrameCache";
import { ScreenContextClient } from "./screenContextClient";

const lease = "a9db1b29-80fb-4104-9272-46e0845a4774";
const ids = ["c65b878f-5e63-40c6-9b2d-8a5c444026f0", "c65b878f-5e63-40c6-9b2d-8a5c444026f1", "c65b878f-5e63-40c6-9b2d-8a5c444026f2"];
const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
it.each([false, true])("starts the healthy frame immediately while two prefetches wait, keep old prefetches=%s", async (retain) => {
  const start = Date.now();
  const reads: Array<[string, number]> = [];
  const client = new ScreenContextClient(async (command, args) => {
    if (command === "screen_context_revoke_account") return;
    if (command === "screen_context_bind_account") return { leaseId: lease, value: { mode: "local", expiresAtMs: start + 900000 } };
    if (command !== "screen_context_read_evidence") throw new Error(command);
    const id = String(args?.recordId);
    reads.push([id, Date.now() - start]);
    if (id !== ids[2]) throw "screen_context_unavailable";
    return { leaseId: lease, value: { id, observedAtMs: start, expiresAtMs: start + 60000, frameUrl: png,
      textEvidence: { source: "none", state: "not_requested", text: "" } } };
  }, true);
  client.setAccount(null);
  await client.connect();
  const cache = new ScreenFrameCache(client);
  const queue = (items: string[]) => cache.want(items.map((id) => ({ id, expiresAtMs: start + 60000 })));
  try {
    queue(ids.slice(0, 2));
    await vi.advanceTimersByTimeAsync(0);
    expect(reads).toHaveLength(2);
    queue(retain ? [ids[2], ...ids.slice(0, 2)] : [ids[2]]);
    await vi.advanceTimersByTimeAsync(0);
    expect(cache.get(ids[2])?.url).toBe(png);
    expect(reads.find(([id]) => id === ids[2])?.[1]).toBe(0);
    await vi.advanceTimersByTimeAsync(3100);
    for (const id of ids.slice(0, 2)) {
      expect(reads.filter(([record]) => record === id).map(([, time]) => time))
        .toEqual(retain ? [0, 1000, 3000] : [0]);
    }
  } finally {
    cache.dispose();
    client.dispose();
  }
});
