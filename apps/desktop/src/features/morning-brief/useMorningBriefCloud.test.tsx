// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatClient } from "../chat/chatClient";

const cloud = vi.hoisted(() => ({
  status: vi.fn(),
  make: vi.fn(),
}));
vi.mock("../chat/chatCloudClient", () => ({ readChatCloudStatus: cloud.status }));
vi.mock("./briefCloudClient", async (importOriginal) => ({ ...(await importOriginal<object>()), makeBriefWithCloud: cloud.make }));
vi.mock("../../lib/api/trackerClient", () => ({
  trackerClient: {
    getTimeline: vi.fn(async () => [{ id: "n", startedAt: "2026-12-10T10:00:00", endedAt: "2026-12-10T11:30:00", durationSeconds: 5400, appName: "Notes", windowTitle: "Interview notes" }]),
  },
}));

import { MORNING_BRIEF_STORAGE_KEY } from "./briefStore";
import { trackerClient } from "../../lib/api/trackerClient";
import { useMorningBrief } from "./useMorningBrief";

function noCliClient(): ChatClient {
  return {
    kind: "native",
    send: vi.fn(),
    cancel: vi.fn(async () => {}),
    getStatus: vi.fn(async () => ({ providers: [], toolsAvailable: true, toolsMessage: null })),
    runTool: vi.fn(),
  } as unknown as ChatClient;
}

describe("morning brief on Drifty Cloud", () => {
  afterEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it("without a CLI and with a plan that includes it, is offered but stays off until turned on", async () => {
    cloud.status.mockResolvedValue({ kind: "ready", available: true, plan: "trialing", credits: { remaining: 250, granted: 250, renewsAt: null }, defaultModel: "sonnet", models: [{ key: "sonnet", label: "Sonnet 5.5", allowed: true, minimumCredits: 5 }] });
    const client = noCliClient();
    const { result } = renderHook(() => useMorningBrief({ startOfDayMinutes: 240, language: "en", allowed: true, cloudRoute: true, client }));
    await waitFor(() => expect(result.current.provider).toBe("cloud"));
    expect(result.current.available).toBe(true);
    expect(result.current.defaultOn).toBe(false);
    expect(result.current.autoOpen).toBe("intro");
    expect(cloud.make).not.toHaveBeenCalled();
  });

  it("makes the morning only once the briefing is opened, never in the background", async () => {
    localStorage.setItem(MORNING_BRIEF_STORAGE_KEY, JSON.stringify({ consent: "on", introShownOn: "2026-12-01", days: [] }));
    cloud.status.mockResolvedValue({ kind: "ready", available: true, plan: "active", credits: { remaining: 900, granted: 1000, renewsAt: null }, defaultModel: "sonnet", models: [{ key: "sonnet", label: "Sonnet 5.5", allowed: true, minimumCredits: 5 }] });
    cloud.make.mockResolvedValue({ text: "{\"done\":[],\"next\":[]}", charged: 5, remaining: 895 });
    const client = noCliClient();
    const { result } = renderHook(() => useMorningBrief({ startOfDayMinutes: 240, language: "en", allowed: true, cloudRoute: true, client }));
    await waitFor(() => expect(result.current.provider).toBe("cloud"));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(cloud.make).not.toHaveBeenCalled();
    act(() => result.current.markOpened("header"));
    await waitFor(() => expect(cloud.make).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current.brief?.provider).toBe("cloud"));
    expect(client.send).not.toHaveBeenCalled();
  });

  it("with the Cloud route closed, is not offered without a signed-in CLI and never asks the cloud", async () => {
    localStorage.setItem(MORNING_BRIEF_STORAGE_KEY, JSON.stringify({ consent: "on", introShownOn: "2026-12-01", days: [] }));
    const client = noCliClient();
    const { result } = renderHook(() => useMorningBrief({ startOfDayMinutes: 240, language: "en", allowed: true, cloudRoute: false, client }));
    await waitFor(() => expect(client.getStatus).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(result.current.provider).toBeNull();
    expect(result.current.available).toBe(false);
    expect(result.current.autoOpen).toBeNull();
    expect(cloud.status).not.toHaveBeenCalled();
    expect(cloud.make).not.toHaveBeenCalled();
  });

  it("with the beta off, checks, reads and sends nothing even for someone who had turned it on", async () => {
    localStorage.setItem(MORNING_BRIEF_STORAGE_KEY, JSON.stringify({ consent: "on", introShownOn: "2026-12-01", days: [] }));
    localStorage.setItem("drifty.chat.connection", "codex");
    const client = noCliClient();
    const { result } = renderHook(() => useMorningBrief({ startOfDayMinutes: 240, language: "en", allowed: false, cloudRoute: true, client }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(result.current.available).toBe(false);
    expect(result.current.autoOpen).toBeNull();
    expect(client.getStatus).not.toHaveBeenCalled();
    expect(client.send).not.toHaveBeenCalled();
    expect(trackerClient.getTimeline).not.toHaveBeenCalled();
    expect(cloud.status).not.toHaveBeenCalled();
  });

  it("drops a kept morning when the records behind it are deleted", async () => {
    cloud.status.mockResolvedValue({ kind: "sign_in_required", message: null });
    const morning = (day: string, sourceDay: string, recordedSeconds: number[]) => ({ day, sourceDay, generatedAt: day + "T07:00:00Z", provider: "codex", status: "ready", items: [], done: [{ title: "Interview notes", refs: [] }], threadCount: 0, hasActivity: true, dayStartMinutes: 240, recordedSeconds, failedHosts: [], feedback: {}, seenAt: null });
    localStorage.setItem(MORNING_BRIEF_STORAGE_KEY, JSON.stringify({ consent: "off", introShownOn: "2026-12-01", days: [morning("2026-12-11", "2026-12-10", [5400]), morning("2026-12-08", "2026-12-07", [5400])] }));
    const client = noCliClient();
    const { result, rerender } = renderHook(({ historyRevision }) => useMorningBrief({ startOfDayMinutes: 240, language: "en", allowed: true, client, historyRevision }), { initialProps: { historyRevision: 0 } });
    expect(result.current.state.days).toHaveLength(2);
    vi.mocked(trackerClient.getTimeline).mockImplementation(async (range) => ("start" in range && range.start.startsWith("2026-12-10") ? [] : [{ durationSeconds: 5400 }]) as never);
    rerender({ historyRevision: 1 });
    await waitFor(() => expect(result.current.state.days.map((entry) => entry.day)).toEqual(["2026-12-08"]), { timeout: 4000 });
    expect(localStorage.getItem(MORNING_BRIEF_STORAGE_KEY)).not.toContain("2026-12-11");
  });

  it("on by default, reads and sends nothing until the introduction has been left", async () => {
    localStorage.setItem("drifty.chat.connection", "codex");
    cloud.status.mockResolvedValue({ kind: "sign_in_required", message: null });
    const client = {
      ...noCliClient(),
      getStatus: vi.fn(async () => ({ providers: [{ provider: "codex", installed: true, signedIn: true }], toolsAvailable: true, toolsMessage: null })),
      send: vi.fn(async () => ({ code: 1, cancelled: false, stderrTail: "" })),
    } as unknown as ChatClient;
    const { result } = renderHook(() => useMorningBrief({ startOfDayMinutes: 240, language: "en", allowed: true, client, classificationProvider: "codex_cli" }));
    await waitFor(() => expect(result.current.defaultOn).toBe(true));
    expect(result.current.autoOpen).toBe("intro");
    act(() => result.current.markOpened("automatic"));
    expect(result.current.introducing).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(trackerClient.getTimeline).not.toHaveBeenCalled();
    expect(client.send).not.toHaveBeenCalled();
    act(() => result.current.closed());
    await waitFor(() => expect(trackerClient.getTimeline).toHaveBeenCalled());
  });
});
