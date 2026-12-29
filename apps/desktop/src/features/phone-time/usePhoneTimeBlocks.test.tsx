// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { PhoneTimeBlock } from "./phoneFlowCells";
import { usePhoneTimeBlocks } from "./usePhoneTimeBlocks";

const { fetchBlocks } = vi.hoisted(() => ({ fetchBlocks: vi.fn() }));
vi.mock("../../lib/api/previewData", () => ({ shouldUsePreviewData: () => false }));
vi.mock("../device-sync/deviceSyncApi", () => ({ DeviceSyncHttpError: class extends Error {}, fetchPhoneTimeBlocks: fetchBlocks }));
afterEach(() => { cleanup(); fetchBlocks.mockReset(); });

const block: PhoneTimeBlock = { device: "iphone", startedAt: "2026-10-16T09:00:00Z", endedAt: "2026-10-16T09:30:00Z", minutes: 30, label: "" };

it("keeps the iPhone column while the next day is read, then follows that day", async () => {
  let answer: (blocks: PhoneTimeBlock[]) => void = () => {};
  fetchBlocks.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
  const { result, rerender } = renderHook((props: { day: string; accountId: string }) => (
    usePhoneTimeBlocks({ active: true, startOfDayMinutes: 0, ...props })
  ), { initialProps: { day: "2026-10-16", accountId: "account-a" } });
  expect(result.current).toEqual({ blocks: [], devices: [] });
  await act(async () => answer([block]));
  expect(result.current).toEqual({ blocks: [block], devices: ["iphone"] });

  rerender({ day: "2026-10-15", accountId: "account-a" });
  // The new day shows none of the last day's blocks.
  expect(result.current).toEqual({ blocks: [], devices: ["iphone"] });
  await act(async () => answer([]));
  expect(result.current).toEqual({ blocks: [], devices: [] });
});

it("does not carry the column to another account", async () => {
  let answer: (blocks: PhoneTimeBlock[]) => void = () => {};
  fetchBlocks.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
  const { result, rerender } = renderHook((props: { accountId: string }) => (
    usePhoneTimeBlocks({ active: true, startOfDayMinutes: 0, day: "2026-10-16", ...props })
  ), { initialProps: { accountId: "account-a" } });
  await act(async () => answer([block]));
  rerender({ accountId: "account-b" });
  expect(result.current).toEqual({ blocks: [], devices: [] });
});
