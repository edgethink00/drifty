// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CAPTURE_STARTUP_GRACE_MS, CAPTURE_STARTUP_RECHECK_MS, useCaptureStartupGrace } from "./useCaptureStartupGrace";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const setup = (starting: boolean) => {
  const recheck = vi.fn();
  const view = renderHook(({ value }) => useCaptureStartupGrace(value, recheck), { initialProps: { value: starting } });
  return { ...view, recheck };
};

it("re-reads a starting tracker soon and stops once it records", () => {
  const { result, rerender, recheck } = setup(true);
  expect(result.current).toBe(true);
  act(() => { vi.advanceTimersByTime(CAPTURE_STARTUP_RECHECK_MS); });
  expect(recheck).toHaveBeenCalledTimes(1);
  rerender({ value: false });
  act(() => { vi.advanceTimersByTime(60_000); });
  expect(result.current).toBe(false);
  expect(recheck).toHaveBeenCalledTimes(1);
});

it("stops excusing a tracker that never saves its first sample", () => {
  const { result, recheck } = setup(true);
  act(() => { vi.advanceTimersByTime(CAPTURE_STARTUP_GRACE_MS); });
  expect(result.current).toBe(false);
  const calls = recheck.mock.calls.length;
  act(() => { vi.advanceTimersByTime(60_000); });
  expect(recheck).toHaveBeenCalledTimes(calls);
});

it("gives a later restart its own grace", () => {
  const { result, rerender } = setup(true);
  act(() => { vi.advanceTimersByTime(CAPTURE_STARTUP_GRACE_MS); });
  rerender({ value: false });
  rerender({ value: true });
  expect(result.current).toBe(true);
});

it("does nothing for a tracker that is not starting", () => {
  const { result, recheck } = setup(false);
  act(() => { vi.advanceTimersByTime(60_000); });
  expect(result.current).toBe(false);
  expect(recheck).not.toHaveBeenCalled();
});
