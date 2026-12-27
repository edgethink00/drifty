// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ActivitySegment } from "@drifty/domain";
import { useCompanionDailyFocusMilestones } from "./useCompanionDailyFocusMilestones";

const bridge = vi.hoisted(() => ({
  showMilestone: vi.fn().mockResolvedValue(true),
}));

vi.mock("./watcherBridge", () => ({
  isTauriRuntime: () => true,
  showNativeCompanionMilestone: bridge.showMilestone,
}));

const tracker = vi.hoisted(() => ({ getTimeline: vi.fn().mockResolvedValue([]) }));
vi.mock("../../lib/api/trackerClient", () => ({ trackerClient: tracker }));

describe("useCompanionDailyFocusMilestones", () => {
  afterEach(() => {
    cleanup();
    bridge.showMilestone.mockClear();
    window.localStorage.clear();
  });

  it("sends a newly crossed live milestone to the native Companion", async () => {
    const { rerender } = renderHook(
      (props: { focusSecondsToday: number }) => useCompanionDailyFocusMilestones({
        ready: true,
        day: "2026-08-03",
        focusSecondsToday: props.focusSecondsToday,
        startOfDayMinutes: 0,
        announcementsEnabled: true,
      }),
      { initialProps: { focusSecondsToday: 10_799 } },
    );

    rerender({ focusSecondsToday: 10_800 });

    await waitFor(() => expect(bridge.showMilestone).toHaveBeenCalledOnce());
    expect(bridge.showMilestone).toHaveBeenCalledWith(expect.objectContaining({
      id: "companion-daily-focus:2026-08-03:day3h",
      statSeconds: 10_800,
    }));
  });

  it("does not catch up after a crossing that was muted because tracking was stopped", () => {
    const { rerender } = renderHook(
      (props: { focusSecondsToday: number; announcementsEnabled: boolean }) => (
        useCompanionDailyFocusMilestones({
          ready: true,
          day: "2026-08-03",
          focusSecondsToday: props.focusSecondsToday,
          startOfDayMinutes: 0,
          announcementsEnabled: props.announcementsEnabled,
        })
      ),
      { initialProps: { focusSecondsToday: 10_799, announcementsEnabled: false } },
    );

    rerender({ focusSecondsToday: 10_800, announcementsEnabled: false });
    rerender({ focusSecondsToday: 10_801, announcementsEnabled: true });

    expect(bridge.showMilestone).not.toHaveBeenCalled();
  });

  /* A stale-day total that arrives under an unchanged day reads as a live
     crossing: the baseline was taken while today was still empty, and the
     same-day path has no rollover reset to absorb the jump. This is the shape
     behind a "3 hours of focus" alert on a day that never had one. */
  it("announces a stale-day total when the caller keeps vouching for it", async () => {
    const { rerender } = renderHook(
      (props: { focusSecondsToday: number }) => (
        useCompanionDailyFocusMilestones({
          ready: true,
          day: "2026-08-15",
          focusSecondsToday: props.focusSecondsToday,
          startOfDayMinutes: 0,
          announcementsEnabled: true,
        })
      ),
      { initialProps: { focusSecondsToday: 0 } },
    );

    // The loaded segments still describe the previous day (3h06m of focus).
    rerender({ focusSecondsToday: 11_160 });

    await waitFor(() => expect(bridge.showMilestone).toHaveBeenCalledOnce());
  });

  /* Readiness is the caller's promise that the figure describes the evaluated
     day. Withdrawing it for the mismatched window must discard the baseline
     rather than bridge across the gap, so the stale total is never announced
     and the correct, much smaller total does not read as a crossing either. */
  it("does not announce a stale-day total once the caller withdraws readiness", () => {
    const { rerender } = renderHook(
      (props: { ready: boolean; focusSecondsToday: number }) => (
        useCompanionDailyFocusMilestones({
          ready: props.ready,
          day: "2026-08-15",
          focusSecondsToday: props.focusSecondsToday,
          startOfDayMinutes: 0,
          announcementsEnabled: true,
        })
      ),
      // Launch: today is empty, so the baseline records zero.
      { initialProps: { ready: true, focusSecondsToday: 0 } },
    );

    // The loaded segments now describe the *previous* day (3h06m of focus). The
    // caller detects the mismatch and withdraws readiness for that window.
    rerender({ ready: false, focusSecondsToday: 11_160 });
    expect(bridge.showMilestone).not.toHaveBeenCalled();

    // Today's real segments land: only a few minutes of focus.
    rerender({ ready: true, focusSecondsToday: 180 });
    rerender({ ready: true, focusSecondsToday: 240 });

    expect(bridge.showMilestone).not.toHaveBeenCalled();
  });

  it("still announces a genuine crossing after readiness returns", async () => {
    const { rerender } = renderHook(
      (props: { ready: boolean; focusSecondsToday: number }) => (
        useCompanionDailyFocusMilestones({
          ready: props.ready,
          day: "2026-08-15",
          focusSecondsToday: props.focusSecondsToday,
          startOfDayMinutes: 0,
          announcementsEnabled: true,
        })
      ),
      { initialProps: { ready: false, focusSecondsToday: 0 } },
    );

    rerender({ ready: true, focusSecondsToday: 10_740 });
    rerender({ ready: true, focusSecondsToday: 10_800 });

    await waitFor(() => expect(bridge.showMilestone).toHaveBeenCalledOnce());
    expect(bridge.showMilestone).toHaveBeenCalledWith(expect.objectContaining({
      id: "companion-daily-focus:2026-08-15:day3h",
    }));
  });

  it("draws the day it read, and still shows the card when the read fails", async () => {
    const at = (hour: number) => new Date(2026, 7, 3, hour).toISOString();
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 7, 3, 13) });
    tracker.getTimeline.mockResolvedValueOnce([{
      id: "code", startedAt: at(9), endedAt: at(12), durationSeconds: 10_800, platform: "macos", source: "app",
      appName: "Visual Studio Code", bundleId: "com.microsoft.VSCode", windowTitle: "notes.ts", siteDomain: null, siteTitle: null,
      category: "work", productivity: "focus",
    } as unknown as ActivitySegment]);
    const cross = (day: string) => {
      const { rerender } = renderHook(
        (props: { focusSecondsToday: number }) => useCompanionDailyFocusMilestones({ ready: true, day, startOfDayMinutes: 0, announcementsEnabled: true, ...props }),
        { initialProps: { focusSecondsToday: 10_799 } },
      );
      rerender({ focusSecondsToday: 10_800 });
    };

    cross("2026-08-03");
    await waitFor(() => expect(bridge.showMilestone).toHaveBeenCalledWith(expect.objectContaining({
      frame: "card", subtitle: "3h · since 9:00 AM", art: expect.objectContaining({ kind: "hours" }),
    })));

    bridge.showMilestone.mockClear();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    tracker.getTimeline.mockRejectedValueOnce(new Error("busy"));
    cross("2026-08-04");
    await waitFor(() => expect(bridge.showMilestone).toHaveBeenCalledWith(expect.objectContaining({ frame: "card", subtitle: "3h" })));
    expect(bridge.showMilestone.mock.calls[0][0].art ?? null).toBeNull();
    warn.mockRestore();
    vi.useRealTimers();
  });
});
