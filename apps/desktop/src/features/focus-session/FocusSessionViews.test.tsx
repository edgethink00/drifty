// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocalizationTestProvider } from "../localization/LocalizationContext";
import { FOCUS_SESSION_STORAGE_KEY, resetFocusSessionForTests, startFocusSession } from "./focusSession";
import { FocusSessionTitlebarTimer } from "./FocusSessionViews";

const NOW = Date.UTC(2026, 11, 4, 6, 0, 0);
const MINUTE = 60_000;

function renderTimer() {
  return render(<LocalizationTestProvider language="en">
    <FocusSessionTitlebarTimer focusSecondsToday={0} />
  </LocalizationTestProvider>);
}

describe("the running focus timer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    resetFocusSessionForTests();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    window.localStorage.removeItem(FOCUS_SESSION_STORAGE_KEY);
    resetFocusSessionForTests();
  });

  // The open sidebar and title bar read the whole line; the collapsed rail
  // shows only the time part, under the ring.
  it("reads the round and time left in a pomodoro, with the time as its own part", () => {
    startFocusSession({ mode: "pomodoro", minutes: 25, now: NOW - (77 * MINUTE + 37_000) });
    const { container } = renderTimer();
    expect(container.querySelector(".fs-titlebar__time")?.textContent).toBe("3/4 · 7:23");
    expect(container.querySelector(".fs-titlebar__left")?.textContent).toBe("7:23");
    expect(container.querySelector(".fs-titlebar__ring .fs-ring")).not.toBeNull();
  });

  it("names a break or a plain session before its time", () => {
    startFocusSession({ mode: "pomodoro", minutes: 25, now: NOW - 26 * MINUTE });
    const breakView = renderTimer();
    expect(breakView.container.querySelector(".fs-titlebar__time")?.textContent).toBe("Break 4:00");
    expect(breakView.container.querySelector(".fs-titlebar__left")?.textContent).toBe("4:00");
    cleanup();

    startFocusSession({ mode: "single", minutes: 120, now: NOW - (36 * MINUTE + 15_000) });
    const plainView = renderTimer();
    expect(plainView.container.querySelector(".fs-titlebar__time")?.textContent).toBe("Focusing 1:23:45");
    expect(plainView.container.querySelector(".fs-titlebar__left")?.textContent).toBe("1:23:45");
  });
});

