import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { ScreenEvidenceDetail } from "@drifty/domain";
import type { ScreenContextClient } from "./screenContextClient";
import type { ActivityEvidenceSelection } from "./activityEvidenceSelection";
import { decodeScreenDetail } from "./screenContextWire";
import type { ScreenEvidenceRow } from "./useScreenEvidenceRows";

/** A screen's image as read for a replay: its data URL, null when no image was kept, or failed. */
export type ScreenFrame = { readonly url: string | null; readonly failed: boolean };

const BUDGET_CHARACTERS = 32_000_000;
const CONCURRENT_READS = 2;
const FRAME_RETRY_DELAYS_MS = [1_000, 2_000] as const;

type ReplayFrameRequest = Pick<ScreenEvidenceRow, "id" | "expiresAtMs">;
type FrameRetry = { readonly attempt: number; timer: ReturnType<typeof setTimeout> | null };
type AcceptFrame = (value: ScreenEvidenceDetail | null, generation: number) => void;

function canReadFrame(client: ScreenContextClient, frame: ReplayFrameRequest, generation: number): boolean {
  return client.canDisplay(generation) && frame.expiresAtMs > Date.now();
}

function readFrameOnce(client: ScreenContextClient, frame: ReplayFrameRequest, selection: ActivityEvidenceSelection | undefined,
  generation: number, accept: AcceptFrame): Promise<void> {
  return client.consume("screen_context_read_evidence", { recordId: frame.id, includeFrame: true, ...selection }, decodeScreenDetail, (value, readGeneration) => {
    if (readGeneration === generation && canReadFrame(client, frame, generation)) {
      accept(value && value.expiresAtMs > Date.now() ? value : null, generation);
    }
  }, generation);
}

function isTemporaryReadFailure(error: unknown): boolean {
  return error instanceof Error && error.message === "screen_context_unavailable";
}

/** A temporary native read failure can recover while the same frame is still wanted. */
export async function readReplayFrame(client: ScreenContextClient, frame: ReplayFrameRequest, selection: ActivityEvidenceSelection | undefined,
  shouldRetry: () => boolean, accept: AcceptFrame): Promise<void> {
  const generation = client.getSnapshot().generation;
  const canRead = () => canReadFrame(client, frame, generation);
  for (let attempt = 0; canRead(); attempt += 1) {
    if (attempt > 0 && !shouldRetry()) return;
    try {
      await readFrameOnce(client, frame, selection, generation, accept);
      return;
    } catch (error) {
      const delay = FRAME_RETRY_DELAYS_MS[attempt];
      if (delay === undefined || !isTemporaryReadFailure(error)) throw error;
      if (!canRead() || !shouldRetry()) return;
      await new Promise<void>((resolve) => setTimeout(resolve, delay));
    }
  }
}

/**
 * Reads the images of one replay ahead of time, most wanted first, two at a time, and keeps the
 * most recent ones within a memory budget. Everything belongs to the account generation it was
 * read under; a changed or expired account connection hides and drops it.
 */
export class ScreenFrameCache {
  private readonly entries = new Map<string, ScreenFrame>();
  private readonly pending = new Map<string, number>();
  private readonly retries = new Map<string, FrameRetry>();
  private readonly listeners = new Set<() => void>();
  private queue: ReplayFrameRequest[] = [];
  private wanted = new Set<string>();
  private active = 0;
  private characters = 0;
  private version = 0;
  private disposed = false;
  private generation: number;

  constructor(private readonly client: ScreenContextClient, private readonly selection?: ActivityEvidenceSelection) {
    this.generation = client.getSnapshot().generation;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  getVersion = (): number => this.version;

  /** The generation the cached screens were read under; displaying them requires canDisplay(). */
  displayGeneration(): number {
    this.syncGeneration();
    return this.generation;
  }

  /** A screen already read, or undefined while it is not (or may no longer be shown). */
  get(id: string): ScreenFrame | undefined {
    this.syncGeneration();
    if (!this.client.canDisplay(this.generation)) return undefined;
    return this.entries.get(id);
  }

  /** Asks for screens, most wanted first; replaces earlier asks that have not started. */
  want(frames: readonly ReplayFrameRequest[]): void {
    if (this.disposed) return;
    this.syncGeneration();
    const unique = new Map(frames.map((frame) => [frame.id, frame]));
    this.wanted = new Set(unique.keys());
    for (const id of this.retries.keys()) {
      if (!this.wanted.has(id)) this.clearRetry(id);
    }
    this.queue = [...unique.values()].filter(({ id }) => !this.entries.has(id)
      && this.pending.get(id) !== this.generation && this.retries.get(id)?.timer == null);
    this.pump();
  }

  /** Starts (or restarts, after a development remount) taking asks. */
  activate(): void {
    this.disposed = false;
  }

  dispose(): void {
    this.disposed = true;
    this.queue = [];
    this.wanted.clear();
    for (const id of this.retries.keys()) this.clearRetry(id);
    this.entries.clear();
    this.characters = 0;
  }

  private syncGeneration(): void {
    const current = this.client.getSnapshot().generation;
    if (current === this.generation) return;
    this.generation = current;
    this.entries.clear();
    this.characters = 0;
    this.queue = [];
    this.wanted.clear();
    for (const id of this.retries.keys()) this.clearRetry(id);
  }

  private clearRetry(id: string): void {
    const timer = this.retries.get(id)?.timer;
    if (timer != null) clearTimeout(timer);
    this.retries.delete(id);
  }

  private scheduleRetry(frame: ReplayFrameRequest, generation: number, attempt: number, delay: number): void {
    const retry: FrameRetry = { attempt, timer: null };
    retry.timer = setTimeout(() => {
      if (this.retries.get(frame.id) !== retry) return;
      if (!canReadFrame(this.client, frame, generation)) {
        this.clearRetry(frame.id);
        return;
      }
      retry.timer = null;
      // A sleeping retry uses no native read slot. Put it behind wanted work
      // when its delay ends, so a newly selected image can load immediately.
      this.queue.push(frame);
      this.pump();
    }, delay);
    this.retries.set(frame.id, retry);
  }

  private pump(): void {
    while (!this.disposed && this.active < CONCURRENT_READS && this.queue.length > 0) {
      const frame = this.queue.shift();
      if (frame !== undefined) void this.load(frame);
    }
  }

  private async load(frame: ReplayFrameRequest): Promise<void> {
    const { id } = frame;
    const generation = this.generation;
    if (!canReadFrame(this.client, frame, generation)) {
      this.clearRetry(id);
      return;
    }
    const attempt = this.retries.get(id)?.attempt ?? 0;
    this.retries.delete(id);
    this.pending.set(id, generation);
    this.active += 1;
    try {
      await readFrameOnce(this.client, frame, this.selection, generation, (value) => {
        if (generation === this.generation) {
          this.store(id, { url: value?.frameUrl ?? null, failed: false });
        }
      });
    } catch (error) {
      if (this.disposed || generation !== this.generation || !canReadFrame(this.client, frame, generation)) return;
      const delay = FRAME_RETRY_DELAYS_MS[attempt];
      if (delay !== undefined && isTemporaryReadFailure(error)) {
        if (this.wanted.has(id)) this.scheduleRetry(frame, generation, attempt + 1, delay);
      } else {
        this.store(id, { url: null, failed: true });
      }
    } finally {
      if (this.pending.get(id) === generation) this.pending.delete(id);
      this.active -= 1;
      this.syncGeneration();
      this.pump();
    }
  }

  private store(id: string, frame: ScreenFrame): void {
    if (this.disposed) return;
    const prior = this.entries.get(id);
    if (prior) this.characters -= prior.url?.length ?? 0;
    this.entries.delete(id);
    this.entries.set(id, frame);
    this.characters += frame.url?.length ?? 0;
    for (const [key, entry] of this.entries) {
      if (this.characters <= BUDGET_CHARACTERS || key === id) break;
      this.entries.delete(key);
      this.characters -= entry.url?.length ?? 0;
    }
    this.version += 1;
    for (const listener of this.listeners) listener();
  }
}

/** One frame cache for the life of a replay surface; re-renders as screens arrive. */
export function useScreenFrameCache(client: ScreenContextClient, selection?: ActivityEvidenceSelection): ScreenFrameCache {
  const key = JSON.stringify(selection ?? null);
  const cache = useMemo(() => new ScreenFrameCache(client, JSON.parse(key) ?? undefined), [client, key]);
  useSyncExternalStore(cache.subscribe, cache.getVersion);
  useEffect(() => {
    cache.activate();
    return () => cache.dispose();
  }, [cache]);
  return cache;
}
