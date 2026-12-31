// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatClient } from "../chat/chatClient";

const threads = vi.hoisted(() => ({ read: vi.fn(async () => ({ threads: [], sources: [] })) }));
vi.mock("./agentThreadsClient", () => ({ readRecentAgentThreads: threads.read }));
vi.mock("../../lib/api/trackerClient", () => ({
  trackerClient: {
    getTimeline: vi.fn(async () => [{ id: "n", startedAt: "2026-12-10T10:00:00", endedAt: "2026-12-10T11:30:00", durationSeconds: 5400, appName: "Notes", windowTitle: "Interview notes" }]),
  },
}));

import { trackerClient } from "../../lib/api/trackerClient";
import { LocalizationTestProvider } from "../localization/LocalizationContext";
import { MORNING_BRIEF_STORAGE_KEY, loadBriefState } from "./briefStore";
import { MorningBriefDialog } from "./MorningBriefDialog";
import { useMorningBrief } from "./useMorningBrief";

function codexClient(): ChatClient {
  return {
    kind: "native",
    send: vi.fn(async () => ({ code: 1, cancelled: false, stderrTail: "" })),
    cancel: vi.fn(async () => {}),
    getStatus: vi.fn(async () => ({ providers: [{ provider: "codex", installed: true, signedIn: true }], toolsAvailable: true, toolsMessage: null })),
    runTool: vi.fn(),
  } as unknown as ChatClient;
}

const start = (client: ChatClient, options: { classificationProvider?: string | null; allowed?: boolean } = {}) => renderHook(
  (props: { classificationProvider?: string | null; allowed?: boolean }) => useMorningBrief({ startOfDayMinutes: 240, language: "en", client, ...props }),
  { initialProps: { classificationProvider: "codex_cli", allowed: true, ...options } },
);
const settle = () => act(() => new Promise<void>((resolve) => { setTimeout(resolve, 50); }));

function expectNothingReadOrSent(client: ChatClient) {
  expect(trackerClient.getTimeline).not.toHaveBeenCalled();
  expect(threads.read).not.toHaveBeenCalled();
  expect(client.send).not.toHaveBeenCalled();
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.clearAllMocks();
});

/** Codex is connected in Drifty for both Chat and classification throughout: that is not consent. */
describe("morning brief consent", () => {
  it.each([
    ["Escape on the last page", () => { fireEvent.keyDown(window, { key: "Escape" }); }],
    ["Turned off on the last page", () => { fireEvent.click(screen.getByRole("button", { name: "Keep off" })); }],
    ["Leaving the Calendar", () => { cleanup(); }],
  ])("%s reads and sends nothing, then or at the next launch", async (_, leave) => {
    localStorage.setItem("drifty.chat.connection", "codex");
    const client = codexClient();
    const { result, unmount } = start(client);
    await waitFor(() => expect(result.current.autoOpen).toBe("intro"));
    act(() => result.current.markOpened("automatic"));
    render(<LocalizationTestProvider language="en"><MorningBriefDialog controller={result.current} onClose={vi.fn()} /></LocalizationTestProvider>);
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(screen.getByRole("button", { name: "Turn on" })).toBeTruthy();
    act(leave);
    await settle();
    expect(result.current.switchedOn).toBe(false);
    expect(result.current.autoOpen).toBeNull();
    expect(result.current.available).toBe(true);
    unmount();
    const next = start(client);
    await waitFor(() => expect(next.result.current.available).toBe(true));
    await settle();
    expect(next.result.current.autoOpen).toBeNull();
    expectNothingReadOrSent(client);
  });

  it("Turn on in the introduction reads and sends", async () => {
    const client = codexClient();
    const { result } = start(client);
    await waitFor(() => expect(result.current.autoOpen).toBe("intro"));
    render(<LocalizationTestProvider language="en"><MorningBriefDialog controller={result.current} onClose={vi.fn()} /></LocalizationTestProvider>);
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
    await waitFor(() => expect(client.send).toHaveBeenCalled());
    expect(threads.read).toHaveBeenCalled();
  });

  it("put off, it can still be turned on in Settings", async () => {
    localStorage.setItem(MORNING_BRIEF_STORAGE_KEY, JSON.stringify({ consent: null, introShownOn: "2026-12-10", days: [] }));
    const client = codexClient();
    const { result } = start(client);
    await waitFor(() => expect(result.current.available).toBe(true));
    await settle();
    expectNothingReadOrSent(client);
    act(() => result.current.setEnabled(true));
    await waitFor(() => expect(client.send).toHaveBeenCalled());
  });
});

describe("morning brief choices from the Dev mode beta", () => {
  const stored = (brief: object, beta: string | null, devMode: string) => {
    localStorage.setItem(MORNING_BRIEF_STORAGE_KEY, JSON.stringify({ introShownOn: "2026-12-28", days: [], ...brief }));
    if (beta !== null) localStorage.setItem("drifty.dev.morningBriefBeta", beta);
    localStorage.setItem("drifty.dev.mode", devMode);
  };
  it.each([
    ["on, beta running", { consent: "on" }, "1", "1", "on"],
    ["off, beta running", { consent: "off" }, "1", "1", "off"],
    ["on without a click and opened, beta running", { consent: null, firstOpened: true }, "1", "1", "on"],
    ["put off, beta running", { consent: null }, "1", "1", null],
    ["on, beta switched off again", { consent: "on" }, "0", "1", null],
    ["on, Dev mode switched off", { consent: "on" }, "1", "0", null],
    ["on, chosen after the beta", { consent: "on" }, null, "0", "on"],
  ] as const)("%s", (_, brief, beta, devMode, expected) => {
    stored(brief, beta, devMode);
    const { result } = start(codexClient(), { allowed: false });
    expect(result.current.state.consent).toBe(expected);
    expect(loadBriefState().consent).toBe(expected);
    expect(localStorage.getItem("drifty.dev.morningBriefBeta")).toBeNull();
  });

  it("introduces itself again where an earlier choice was not taken up", async () => {
    stored({ consent: "on" }, "0", "0");
    const client = codexClient();
    const { result } = start(client);
    await waitFor(() => expect(result.current.autoOpen).toBe("intro"));
    await settle();
    expectNothingReadOrSent(client);
  });
});

describe("morning brief look for a CLI", () => {
  it("does not look before setup is done", async () => {
    const client = codexClient();
    const { result } = start(client, { allowed: false });
    await settle();
    expect(result.current.autoOpen).toBeNull();
    expect(client.getStatus).not.toHaveBeenCalled();
  });

  it("looks only for a CLI used here until one is connected or the briefing is on", async () => {
    const client = codexClient();
    const { rerender } = start(client, { classificationProvider: "managed_local" });
    await waitFor(() => expect(client.getStatus).toHaveBeenCalledTimes(1));
    expect(client.getStatus).toHaveBeenLastCalledWith({ usedOnly: true });
    // Coming back to the window does not look again.
    act(() => { window.dispatchEvent(new Event("focus")); });
    expect(client.getStatus).toHaveBeenCalledTimes(1);
    rerender({ classificationProvider: "codex_cli", allowed: true });
    await waitFor(() => expect(client.getStatus).toHaveBeenCalledTimes(2));
    expect(client.getStatus).toHaveBeenLastCalledWith({ usedOnly: false });
  });
});

describe("morning brief records", () => {
  it("reads a morning once, and again after this computer's records changed", async () => {
    const client = codexClient();
    const { result, rerender } = renderHook(
      ({ historyRevision }) => useMorningBrief({ startOfDayMinutes: 240, language: "en", client, historyRevision }),
      { initialProps: { historyRevision: 0 } },
    );
    act(() => result.current.readRecord("2026-12-11"));
    await waitFor(() => expect(result.current.recordFor("2026-12-11")).not.toBeNull());
    const reads = vi.mocked(trackerClient.getTimeline).mock.calls.length;
    act(() => result.current.readRecord("2026-12-11"));
    await settle();
    expect(trackerClient.getTimeline).toHaveBeenCalledTimes(reads);
    rerender({ historyRevision: 1 });
    act(() => result.current.readRecord("2026-12-11"));
    await settle();
    expect(vi.mocked(trackerClient.getTimeline).mock.calls.length).toBeGreaterThan(reads);
    expect(result.current.recordFor("2026-12-11")).not.toBeNull();
  });
});
