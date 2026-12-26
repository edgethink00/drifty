import { useEffect, useState, useSyncExternalStore } from "react";
import type { ScreenContextClient } from "../screen-context/screenContextClient";
import { decodeMemoryStatus } from "../screen-context/memoryWire";

const subscribeNone = () => () => {};
const snapshotNone = () => null;

type MemoryTaskState = { readonly client: ScreenContextClient; readonly generation: number; readonly enabled: boolean };

// The last answer, so reopening Chat places the memory task at once instead of
// inserting it ahead of the other tasks a moment later. Memory only.
let rememberedState: MemoryTaskState | null = null;
// How long the suggested tasks wait for a first answer before showing without it.
const FIRST_READ_WAIT_MS = 1500;

/** Read only account-bound preferences; never fetch screen content for a menu.
 * Undefined while the first read is pending, so the task list can hold its place. */
export function useMemoryTaskAvailable(client?: ScreenContextClient): boolean | undefined {
  const snapshot = useSyncExternalStore(client?.subscribe ?? subscribeNone, client?.getSnapshot ?? snapshotNone);
  const [available, setAvailable] = useState<MemoryTaskState | null>(() => rememberedState && rememberedState.client === client ? rememberedState : null);
  const [settled, setSettled] = useState(() => Boolean(rememberedState && rememberedState.client === client));
  useEffect(() => {
    if (!client?.isDesktop()) return;
    let live = true;
    let pending = false;
    const read = () => {
      if (pending) return;
      pending = true;
      void client.consume("memory_get_status", {}, decodeMemoryStatus, (value, generation) => {
        if (!live) return;
        const next = { client, generation, enabled: value.supported && value.preferences.enabled };
        rememberedState = next;
        setAvailable(next);
        setSettled(true);
      }).catch(() => { if (live) { setAvailable(null); setSettled(true); } }).finally(() => { pending = false; });
    };
    read();
    const timer = setInterval(read, 5000);
    const giveUp = setTimeout(() => { if (live) setSettled(true); }, FIRST_READ_WAIT_MS);
    return () => { live = false; clearInterval(timer); clearTimeout(giveUp); };
  }, [client, snapshot?.generation]);
  if (!client?.isDesktop()) return false;
  if (!settled) return undefined;
  return Boolean(available?.enabled && available.client === client && client?.canDisplay(available.generation));
}
