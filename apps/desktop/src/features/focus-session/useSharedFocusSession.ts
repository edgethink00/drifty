import { useEffect, useRef, useState } from "react";
import { shouldUsePreviewData } from "../../lib/api/previewData";
import {
  acknowledgeSharedFocusSession,
  fetchSharedFocusSession,
  putSharedFocusSession,
  type SharedFocusSessionWire,
} from "../device-sync/deviceSyncApi";
import {
  adoptSharedFocusSession,
  noteSharedFocusRevision,
  readFocusSessionState,
  useFocusSessionState,
  validPomodoroPlan,
  type FocusSession,
  type SharedFocusSession,
} from "./focusSession";

export const SHARED_FOCUS_POLL_MS = 30_000;
const DEVICE_KEY_STORAGE = "drifty.focusShare.deviceKey.v1";

type Options = {
  /** Signed in with Pro access and online; sharing is a Pro feature. */
  readonly active: boolean;
  readonly accountId: string | null;
  readonly deviceKind: "mac" | "windows";
};

const iso = (ms: number) => new Date(Math.floor(ms / 1000) * 1000).toISOString();

/** The account's form of a local session, or null for one it cannot carry. */
export function toSharedWire(session: FocusSession, endedAt?: number): SharedFocusSessionWire | null {
  if (!session.sharedId) return null;
  return {
    id: session.sharedId.toLowerCase(),
    mode: session.mode,
    startedAt: iso(session.startedAt),
    anchorAt: iso(session.anchorAt ?? session.startedAt),
    endsAt: iso(session.endsAt),
    ...(session.mode === "pomodoro" && session.plan ? { plan: session.plan } : {}),
    ...(endedAt !== undefined ? { endedAt: iso(Math.max(endedAt, session.startedAt)) } : {}),
  };
}

export function fromSharedWire(wire: SharedFocusSessionWire | null | undefined): SharedFocusSession | null {
  if (!wire || typeof wire.revision !== "number") return null;
  const startedAt = Date.parse(wire.startedAt);
  const anchorAt = Date.parse(wire.anchorAt);
  const endsAt = Date.parse(wire.endsAt);
  const endedAt = wire.endedAt ? Date.parse(wire.endedAt) : undefined;
  if (![startedAt, anchorAt, endsAt].every(Number.isFinite) || endsAt <= startedAt) return null;
  if (endedAt !== undefined && !Number.isFinite(endedAt)) return null;
  const plan = wire.mode === "pomodoro" && wire.plan ? validPomodoroPlan(wire.plan) ?? undefined : undefined;
  if (wire.mode === "pomodoro" && !plan) return null;
  return { id: wire.id, mode: wire.mode, startedAt, anchorAt, endsAt, ...(plan ? { plan } : {}), ...(endedAt !== undefined ? { endedAt } : {}), revision: wire.revision };
}

/** What has to match the account: the session and its schedule, not local counters. */
function syncKey(session: FocusSession | null): string | null {
  if (!session?.sharedId) return null;
  return `${session.sharedId}|${session.anchorAt ?? session.startedAt}|${session.endsAt}`;
}

function deviceKey(): string {
  try {
    const stored = window.localStorage.getItem(DEVICE_KEY_STORAGE);
    if (stored && /^[A-Za-z0-9-]{8,64}$/.test(stored)) return stored;
    const key = crypto.randomUUID();
    window.localStorage.setItem(DEVICE_KEY_STORAGE, key);
    return key;
  } catch {
    return "unsaved-device";
  }
}

/**
 * Keeps this computer's focus session and the account's shared one in step:
 * a start, a skipped break or an end here is sent at once, and every
 * half minute (and when the app comes back online) a session the iPhone or
 * another computer started, changed or ended is applied here.
 */
export function useSharedFocusSession({ active, accountId, deviceKind }: Options): void {
  const { active: session } = useFocusSessionState();
  // The session as the account last had it: sent from here or applied here.
  const synced = useRef<{ key: string | null; session: FocusSession | null }>({ key: null, session: null });
  // Changes go up only after the first read, so a relaunch does not resend.
  const [ready, setReady] = useState(false);
  const busy = useRef(Promise.resolve());
  const enabled = active && accountId !== null && !shouldUsePreviewData();

  const serial = (task: () => Promise<void>) => {
    busy.current = busy.current.then(task).catch(() => undefined);
    return busy.current;
  };

  const markSynced = () => {
    const current = readFocusSessionState().active;
    synced.current = { key: syncKey(current), session: current };
  };

  // Pull: apply the account's session, then report that this computer has it.
  useEffect(() => {
    if (!enabled || !accountId) {
      setReady(false);
      return undefined;
    }
    let disposed = false;
    let first = true;
    const pull = () => serial(async () => {
      if (disposed) return;
      const response = await fetchSharedFocusSession(accountId).catch(() => null);
      if (disposed || !response) return;
      const shared = fromSharedWire(response.session ?? null);
      const matches = shared ? adoptSharedFocusSession(shared) : false;
      if (shared && matches && shared.endedAt === undefined && shared.endsAt > Date.now()) {
        void acknowledgeSharedFocusSession(accountId, { deviceKind, deviceKey: deviceKey(), sessionId: shared.id, revision: shared.revision })
          .catch(() => undefined);
      }
      if (matches) {
        markSynced();
      } else if (first) {
        // The account has another session or none: one running here goes up.
        synced.current = { key: null, session: null };
      }
      first = false;
      setReady(true);
    });
    void pull();
    const timer = window.setInterval(() => void pull(), SHARED_FOCUS_POLL_MS);
    const onOnline = () => void pull();
    window.addEventListener("online", onOnline);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      window.removeEventListener("online", onOnline);
    };
  }, [enabled, accountId, deviceKind]);

  // Push: send a change made on this computer.
  useEffect(() => {
    if (!enabled || !accountId || !ready) return;
    const key = syncKey(session);
    if (key === synced.current.key) return;
    const previous = synced.current.session;
    const now = Date.now();
    void serial(async () => {
      // The previous session ended here (or gave way to a new one).
      if (previous?.sharedId && previous.sharedId !== session?.sharedId) {
        const ended = toSharedWire(previous, Math.min(now, previous.endsAt));
        if (ended) await putSharedFocusSession(accountId, ended, deviceKind, null).catch(() => null);
      }
      if (session?.sharedId) {
        const wire = toSharedWire(session);
        const sameSession = previous?.sharedId === session.sharedId;
        const result = wire
          ? await putSharedFocusSession(accountId, wire, deviceKind, sameSession ? session.sharedRevision ?? null : null).catch(() => null)
          : null;
        const stored = fromSharedWire(result?.session);
        if (result?.accepted && stored) noteSharedFocusRevision(stored.id, stored.revision);
        else if (result && result.accepted === false && stored) adoptSharedFocusSession(stored);
      }
      markSynced();
    });
    // Mark at once so a re-render before the request returns sends nothing twice.
    synced.current = { key, session };
  }, [enabled, accountId, deviceKind, session, ready]);
}
