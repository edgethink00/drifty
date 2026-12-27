// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WatcherWindowApp } from "./WatcherWindowApp";
import type { WatcherPeekEvent } from "./watcherPeekTypes";
import type { CompanionPillWindowEvent } from "./watcherBridge";

function buildEvent(overrides: Partial<WatcherPeekEvent>): WatcherPeekEvent {
  return {
    id: 1,
    productivity: "neutral",
    category: "unknown",
    contextLabel: "your current workspace",
    durationLabel: "a moment",
    durationSeconds: 0,
    slotIndex: 0,
    focusSessionKind: "settled",
    driftPattern: "first",
    driftReminderElapsedSeconds: null,
    recentWatcherResponse: null,
    minutesSinceLastWatcher: null,
    focusSecondsToday: 0,
    currentHourFocusSeconds: 0,
    ...overrides,
  };
}

const bridge = vi.hoisted(() => ({
  dismissNativeWatcherPeek: vi.fn().mockResolvedValue(undefined),
  hideNativeWatcherPeek: vi.fn().mockResolvedValue(undefined),
  listenToNativeWatcherShow: vi.fn().mockResolvedValue(vi.fn()),
  respondNativeWatcherPeek: vi.fn().mockResolvedValue(undefined),
  setNativeWatcherInteractive: vi.fn().mockResolvedValue(undefined),
  triggerNativeEndOfDayReviewAction: vi.fn().mockResolvedValue(undefined),
  triggerNativeExtremeNudgeAction: vi.fn().mockResolvedValue(undefined),
  showHandler: null as ((event: CompanionPillWindowEvent) => void) | null,
}));

vi.mock("./watcherBridge", () => ({
  dismissNativeWatcherPeek: bridge.dismissNativeWatcherPeek,
  hideNativeWatcherPeek: bridge.hideNativeWatcherPeek,
  listenToNativeWatcherShow: bridge.listenToNativeWatcherShow,
  respondNativeWatcherPeek: bridge.respondNativeWatcherPeek,
  setNativeWatcherInteractive: bridge.setNativeWatcherInteractive,
  triggerNativeEndOfDayReviewAction: bridge.triggerNativeEndOfDayReviewAction,
  notifyNativeEndOfDayReviewDisplayed: vi.fn().mockResolvedValue(undefined),
  notifyNativeEndOfDayReviewDropped: vi.fn().mockResolvedValue(undefined),
  triggerNativeExtremeNudgeAction: bridge.triggerNativeExtremeNudgeAction,
}));

const neutralEvent = buildEvent({
  id: 1,
  productivity: "neutral",
  contextLabel: "your current workspace",
  durationLabel: "a moment",
  slotIndex: 0,
});

const milestoneEvent = {
  kind: "milestone" as const,
  id: "weekly-final-rank-3",
  milestoneKind: "rank" as const,
  tier: 3 as const,
  title: "#3 in focus last week",
  subtitle: "Final rank among 14 active people",
  destination: "leaderboard" as const,
  statSeconds: 4 * 3600 + 48 * 60,
  statLabel: "today",
};

describe("WatcherWindowApp", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    bridge.showHandler = null;
    window.localStorage.clear();
    delete document.documentElement.dataset.surface;
    delete document.documentElement.dataset.theme;
    document.documentElement.style.colorScheme = "";
  });

  it("initializes watcher surface theme without the main App", () => {
    window.localStorage.setItem("drifty.theme", "light");

    render(<WatcherWindowApp />);

    expect(document.documentElement.dataset.surface).toBe("watcher");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.style.colorScheme).toBe("light");
  });

  it("renders native watcher events passively", async () => {
    vi.useFakeTimers();
    bridge.listenToNativeWatcherShow.mockImplementation(async (handler: (event: CompanionPillWindowEvent) => void) => {
      bridge.showHandler = handler;
      return vi.fn();
    });

    render(<WatcherWindowApp />);
    await act(async () => undefined);

    act(() => {
      bridge.showHandler?.(neutralEvent);
    });

    expect(screen.queryByLabelText("Drifty watcher check-in")).toBeNull();
    expect(document.querySelector(".watcher-peek")).toBeNull();
    expect(bridge.respondNativeWatcherPeek).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("renders milestone alerts when the resident Companion is off", async () => {
    bridge.listenToNativeWatcherShow.mockImplementation(async (handler: (event: CompanionPillWindowEvent) => void) => {
      bridge.showHandler = handler;
      return vi.fn();
    });

    const { container } = render(<WatcherWindowApp />);
    await act(async () => undefined);
    act(() => bridge.showHandler?.(milestoneEvent));

    expect(container.querySelector(".companion-pill-surface")?.getAttribute("data-state")).toBe("milestone");
    expect(screen.getByText("#3 in focus last week")).toBeTruthy();
    expect(screen.getByText("4:48")).toBeTruthy();
    expect(bridge.setNativeWatcherInteractive).toHaveBeenLastCalledWith(true);

    fireEvent.click(screen.getByRole("button", { name: "Open leaderboard" }));
    expect(bridge.triggerNativeEndOfDayReviewAction).toHaveBeenCalledWith("openLeaderboard", "milestone:weekly-final-rank-3");
  });

  it("opens a weekly first place as the card when the resident Companion is off", async () => {
    bridge.listenToNativeWatcherShow.mockImplementation(async (handler: (event: CompanionPillWindowEvent) => void) => {
      bridge.showHandler = handler;
      return vi.fn();
    });

    const { container } = render(<WatcherWindowApp />);
    await act(async () => undefined);
    act(() => bridge.showHandler?.({
      ...milestoneEvent,
      id: "weekly-final-rank-1",
      title: "#1 in focus last week",
      frame: "card",
      art: { kind: "first" },
      choices: [{ id: "shareWeeklyResult", label: "Share" }],
    }));

    expect(container.querySelector(".companion-pill-surface")?.getAttribute("data-state")).toBe("milestoneCard");
    expect(container.querySelector(".pill")?.getAttribute("data-state")).toBe("milestoneCard");
    expect(container.querySelector('.mart[data-art="first"]')).not.toBeNull();
    expect(container.querySelector(".sparks")).toBeNull();
    expect(screen.getByText("#1 in focus last week")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open leaderboard" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Share" }));
    expect(bridge.triggerNativeEndOfDayReviewAction).toHaveBeenCalledWith("shareWeeklyResult", expect.any(String));
  });

});
