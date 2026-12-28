// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { acknowledgeSharedFocusSession, fetchSharedFocusSession, putSharedFocusSession } from "../device-sync/deviceSyncApi";
import {
  adoptSharedFocusSession,
  endFocusSession,
  focusPhaseAt,
  readFocusSessionState,
  resetFocusSessionForTests,
  skipFocusBreak,
  startFocusSession,
} from "./focusSession";
import {
  SHARED_FOCUS_IDLE_POLL_MS,
  SHARED_FOCUS_POLL_MS,
  SHARED_FOCUS_RECHECK_MS,
  fromSharedWire,
  sharedFocusPollDelay,
  toSharedWire,
  useSharedFocusDevices,
  useSharedFocusSession,
} from "./useSharedFocusSession";

vi.mock("../../lib/api/previewData", () => ({ shouldUsePreviewData: () => false }));
vi.mock("../device-sync/deviceSyncApi", () => ({
  fetchSharedFocusSession: vi.fn(), putSharedFocusSession: vi.fn(), acknowledgeSharedFocusSession: vi.fn(),
}));

const MINUTE = 60_000;
const SHARED_ID = "71111111-1111-4111-8111-111111111111";
const plan = { focusMinutes: 25, breakMinutes: 5, rounds: 4 };
const now = () => Math.floor(Date.now() / 1000) * 1000;

function phoneSession(startedAt: number, revision: number, extra: Record<string, unknown> = {}) {
  return {
    id: SHARED_ID, mode: "pomodoro" as const, startedAt: new Date(startedAt).toISOString(),
    anchorAt: new Date(startedAt).toISOString(), endsAt: new Date(startedAt + 115 * MINUTE).toISOString(),
    plan, revision, updatedBy: "iphone", ...extra,
  };
}

beforeEach(() => {
  window.localStorage.clear();
  resetFocusSessionForTests();
  vi.mocked(fetchSharedFocusSession).mockReset().mockResolvedValue({ session: null, receipts: [] });
  vi.mocked(putSharedFocusSession).mockReset().mockImplementation(async (_account, session) => ({ accepted: true, session: { ...session, revision: 1 } }));
  vi.mocked(acknowledgeSharedFocusSession).mockReset().mockResolvedValue({ recorded: true });
});
afterEach(() => vi.restoreAllMocks());

describe("sharing a focus session", () => {
  it("gives every session a shared id and round-trips it in the account's form", () => {
    const session = startFocusSession({ mode: "pomodoro", minutes: 25, plan, now: now() });
    expect(session.sharedId).toMatch(/^[0-9a-f-]{36}$/);
    const wire = toSharedWire(session)!;
    expect(wire).toMatchObject({ id: session.sharedId, mode: "pomodoro", plan });
    expect(fromSharedWire({ ...wire, revision: 3 })).toMatchObject({ startedAt: session.startedAt, endsAt: session.endsAt, revision: 3 });
  });

  it("follows a pomodoro the iPhone started, its skipped break and its end", () => {
    const start = now() - 27 * MINUTE;
    expect(adoptSharedFocusSession(fromSharedWire(phoneSession(start, 1))!)).toBe(true);
    let active = readFocusSessionState().active!;
    expect(active.sharedId).toBe(SHARED_ID);
    expect(focusPhaseAt(active, Date.now())?.kind).toBe("break");

    // The iPhone skipped the break 3 minutes early.
    const skipped = phoneSession(start, 2, { anchorAt: new Date(start - 3 * MINUTE).toISOString(), endsAt: new Date(start + 112 * MINUTE).toISOString() });
    expect(adoptSharedFocusSession(fromSharedWire(skipped)!)).toBe(true);
    active = readFocusSessionState().active!;
    expect(focusPhaseAt(active, Date.now())).toMatchObject({ kind: "focus", round: 2 });
    expect(active.sharedRevision).toBe(2);

    // An older revision changes nothing.
    expect(adoptSharedFocusSession(fromSharedWire(phoneSession(start, 1))!)).toBe(true);
    expect(readFocusSessionState().active!.endsAt).toBe(start + 112 * MINUTE);

    expect(adoptSharedFocusSession(fromSharedWire({ ...skipped, revision: 3, endedAt: new Date().toISOString() })!)).toBe(true);
    expect(readFocusSessionState().active).toBeNull();
    expect(readFocusSessionState().summary).toMatchObject({ mode: "pomodoro", endedEarly: true });
  });

  it("ignores another device's end for a session that is not running here", () => {
    startFocusSession({ mode: "single", minutes: 30, now: now() });
    const before = readFocusSessionState().active;
    expect(adoptSharedFocusSession(fromSharedWire(phoneSession(now() - 10 * MINUTE, 4, { endedAt: new Date().toISOString() }))!)).toBe(false);
    expect(readFocusSessionState().active).toEqual(before);
  });

  it("keeps a session started here over one that started earlier elsewhere", () => {
    const mine = startFocusSession({ mode: "single", minutes: 30, now: now() });
    expect(adoptSharedFocusSession(fromSharedWire(phoneSession(now() - 10 * MINUTE, 1))!)).toBe(false);
    expect(readFocusSessionState().active?.sharedId).toBe(mine.sharedId);
    expect(adoptSharedFocusSession(fromSharedWire({ ...phoneSession(now() + 1000, 1) })!)).toBe(true);
    expect(readFocusSessionState().active?.sharedId).toBe(SHARED_ID);
  });

  it("ends a session the account replaced while this computer was away, even when the new one is over", () => {
    expect(adoptSharedFocusSession(fromSharedWire(phoneSession(now() - 5 * MINUTE, 11))!)).toBe(true);
    const later = { id: "82222222-2222-4222-8222-222222222222", endedAt: new Date().toISOString() };
    // An older revision says nothing about the session running here.
    expect(adoptSharedFocusSession(fromSharedWire(phoneSession(now() - 9 * MINUTE, 10, later))!)).toBe(false);
    expect(readFocusSessionState().active?.sharedId).toBe(SHARED_ID);
    expect(adoptSharedFocusSession(fromSharedWire(phoneSession(now() - 2 * MINUTE, 15, later))!)).toBe(true);
    expect(readFocusSessionState().active).toBeNull();
  });

  it("follows the account's running session once it replaced the one known here", () => {
    expect(adoptSharedFocusSession(fromSharedWire(phoneSession(now() - 5 * MINUTE, 11))!)).toBe(true);
    const next = "82222222-2222-4222-8222-222222222222";
    expect(adoptSharedFocusSession(fromSharedWire(phoneSession(now() - 6 * MINUTE, 14, { id: next }))!)).toBe(true);
    expect(readFocusSessionState().active).toMatchObject({ sharedId: next, sharedRevision: 14 });
  });

  it("applies the account's session on the first read and reports it applied", async () => {
    vi.mocked(fetchSharedFocusSession).mockResolvedValue({ session: phoneSession(now() - 5 * MINUTE, 2), receipts: [] });
    renderHook(() => useSharedFocusSession({ active: true, accountId: "a", deviceKind: "mac" }));
    await waitFor(() => expect(acknowledgeSharedFocusSession).toHaveBeenCalled());
    expect(vi.mocked(acknowledgeSharedFocusSession).mock.calls[0]).toEqual(["a", expect.objectContaining({ deviceKind: "mac", sessionId: SHARED_ID, revision: 2 })]);
    expect(readFocusSessionState().active?.sharedId).toBe(SHARED_ID);
    expect(putSharedFocusSession).not.toHaveBeenCalled();
  });

  it("sends a start, a skipped break with its base revision, and an end, once each", async () => {
    renderHook(() => useSharedFocusSession({ active: true, accountId: "a", deviceKind: "mac" }));
    await waitFor(() => expect(fetchSharedFocusSession).toHaveBeenCalled());
    await act(async () => { startFocusSession({ mode: "pomodoro", minutes: 25, plan: { ...plan, focusMinutes: 5, breakMinutes: 1 }, now: Date.now() - 5.5 * MINUTE }); });
    await waitFor(() => expect(putSharedFocusSession).toHaveBeenCalledTimes(1));
    expect(vi.mocked(putSharedFocusSession).mock.calls[0]).toEqual(["a", expect.objectContaining({ mode: "pomodoro" }), "mac", null]);
    await waitFor(() => expect(readFocusSessionState().active?.sharedRevision).toBe(1));

    vi.mocked(putSharedFocusSession).mockImplementation(async (_account, session) => ({ accepted: true, session: { ...session, revision: 2 } }));
    await act(async () => { expect(skipFocusBreak()).toBe(2); });
    await waitFor(() => expect(putSharedFocusSession).toHaveBeenCalledTimes(2));
    expect(vi.mocked(putSharedFocusSession).mock.calls[1][3]).toBe(1);

    await act(async () => { endFocusSession(); });
    await waitFor(() => expect(putSharedFocusSession).toHaveBeenCalledTimes(3));
    expect(vi.mocked(putSharedFocusSession).mock.calls[2][1]).toHaveProperty("endedAt");
  });

  it("follows the account when it refuses a stale change", async () => {
    renderHook(() => useSharedFocusSession({ active: true, accountId: "a", deviceKind: "mac" }));
    await waitFor(() => expect(fetchSharedFocusSession).toHaveBeenCalled());
    const started = startFocusSession({ mode: "single", minutes: 30, now: now() });
    const ended = { ...toSharedWire(started, Date.now())!, revision: 5 };
    vi.mocked(putSharedFocusSession).mockResolvedValue({ accepted: false, session: ended });
    await act(async () => {});
    await waitFor(() => expect(readFocusSessionState().active).toBeNull());
  });

  it("shows the iPhone holding the session only at the latest revision", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const start = now() - 5 * MINUTE;
      vi.mocked(fetchSharedFocusSession).mockResolvedValue({
        session: phoneSession(start, 2), receipts: [{ deviceKind: "iphone", revision: 2, receivedAt: new Date().toISOString() }],
      });
      const devices = renderHook(() => useSharedFocusDevices());
      renderHook(() => useSharedFocusSession({ active: true, accountId: "a", deviceKind: "mac" }));
      await waitFor(() => expect(devices.result.current).toEqual({ sharedId: SHARED_ID, onIPhone: true }));

      // A change from this computer: the iPhone has not applied it yet.
      vi.mocked(putSharedFocusSession).mockImplementation(async (_account, session) => ({ accepted: true, session: { ...session, revision: 3 } }));
      vi.mocked(fetchSharedFocusSession).mockResolvedValue({
        session: phoneSession(start, 3), receipts: [{ deviceKind: "iphone", revision: 2, receivedAt: new Date().toISOString() }],
      });
      await act(async () => { endFocusSession(); startFocusSession({ mode: "single", minutes: 30, now: now() }); });
      await waitFor(() => expect(devices.result.current.onIPhone).toBe(false));

      // It applies it; the next look shortly after shows it again.
      const mine = readFocusSessionState().active!;
      vi.mocked(fetchSharedFocusSession).mockResolvedValue({
        session: { ...toSharedWire(mine)!, revision: 3 }, receipts: [{ deviceKind: "iphone", revision: 3, receivedAt: new Date().toISOString() }],
      });
      const calls = vi.mocked(fetchSharedFocusSession).mock.calls.length;
      await act(async () => { await vi.advanceTimersByTimeAsync(SHARED_FOCUS_RECHECK_MS + 100); });
      expect(vi.mocked(fetchSharedFocusSession).mock.calls.length).toBeGreaterThan(calls);
      await waitFor(() => expect(devices.result.current).toEqual({ sharedId: mine.sharedId, onIPhone: true }));
    } finally {
      vi.useRealTimers();
    }
  });

  it("stays quiet without Pro access or an account", async () => {
    renderHook(() => useSharedFocusSession({ active: false, accountId: "a", deviceKind: "mac" }));
    startFocusSession({ mode: "single", minutes: 30 });
    await act(async () => {});
    expect(fetchSharedFocusSession).not.toHaveBeenCalled();
    expect(putSharedFocusSession).not.toHaveBeenCalled();
  });

  it("looks every half minute only while a session runs or Drifty is in front", () => {
    expect(sharedFocusPollDelay(true, false)).toBe(SHARED_FOCUS_POLL_MS);
    expect(sharedFocusPollDelay(false, true)).toBe(SHARED_FOCUS_POLL_MS);
    expect(sharedFocusPollDelay(false, false)).toBe(SHARED_FOCUS_IDLE_POLL_MS);
  });

  it("waits two minutes in the background without a session and looks at once on coming forward", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(false);
    try {
      renderHook(() => useSharedFocusSession({ active: true, accountId: "a", deviceKind: "mac" }));
      await waitFor(() => expect(fetchSharedFocusSession).toHaveBeenCalledTimes(1));
      await act(async () => { await vi.advanceTimersByTimeAsync(SHARED_FOCUS_POLL_MS + 1_000); });
      expect(fetchSharedFocusSession).toHaveBeenCalledTimes(1);
      await act(async () => { await vi.advanceTimersByTimeAsync(SHARED_FOCUS_IDLE_POLL_MS - SHARED_FOCUS_POLL_MS); });
      expect(fetchSharedFocusSession).toHaveBeenCalledTimes(2);

      hasFocus.mockReturnValue(true);
      await act(async () => { window.dispatchEvent(new Event("focus")); });
      await waitFor(() => expect(fetchSharedFocusSession).toHaveBeenCalledTimes(3));
      // In front, it looks again after half a minute.
      await act(async () => { await vi.advanceTimersByTimeAsync(SHARED_FOCUS_POLL_MS + 100); });
      expect(fetchSharedFocusSession).toHaveBeenCalledTimes(4);
    } finally {
      hasFocus.mockRestore();
      vi.useRealTimers();
    }
  });

  it("switches the next background poll to match a session just applied or ended", async () => {
    vi.useFakeTimers();
    const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(false);
    try {
      const fetch = vi.mocked(fetchSharedFocusSession);
      renderHook(() => useSharedFocusSession({ active: true, accountId: "a", deviceKind: "mac" }));
      await act(async () => {});
      expect(fetch).toHaveBeenCalledTimes(1);

      const session = phoneSession(now(), 1);
      fetch.mockResolvedValue({ session, receipts: [] });
      await act(async () => { await vi.advanceTimersByTimeAsync(SHARED_FOCUS_IDLE_POLL_MS); });
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(readFocusSessionState().active?.sharedId).toBe(SHARED_ID);

      fetch.mockResolvedValue({ session: { ...session, revision: 2, endedAt: new Date().toISOString() }, receipts: [] });
      await act(async () => { await vi.advanceTimersByTimeAsync(SHARED_FOCUS_POLL_MS); });
      expect(fetch).toHaveBeenCalledTimes(3);
      expect(readFocusSessionState().active).toBeNull();

      await act(async () => { await vi.advanceTimersByTimeAsync(SHARED_FOCUS_IDLE_POLL_MS - 1); });
      expect(fetch).toHaveBeenCalledTimes(3);
      await act(async () => { await vi.advanceTimersByTimeAsync(1); });
      expect(fetch).toHaveBeenCalledTimes(4);
    } finally {
      hasFocus.mockRestore();
      vi.useRealTimers();
    }
  });

  it("keeps the half-minute look while a session runs here in the background", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(false);
    try {
      startFocusSession({ mode: "pomodoro", minutes: 25, plan, now: now() });
      renderHook(() => useSharedFocusSession({ active: true, accountId: "a", deviceKind: "mac" }));
      await waitFor(() => expect(fetchSharedFocusSession).toHaveBeenCalledTimes(1));
      await act(async () => { await vi.advanceTimersByTimeAsync(SHARED_FOCUS_POLL_MS + 1_000); });
      expect(vi.mocked(fetchSharedFocusSession).mock.calls.length).toBeGreaterThanOrEqual(2);
    } finally {
      hasFocus.mockRestore();
      vi.useRealTimers();
    }
  });
});
