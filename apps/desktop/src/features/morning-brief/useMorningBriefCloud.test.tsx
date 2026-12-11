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
    const { result } = renderHook(() => useMorningBrief({ startOfDayMinutes: 240, language: "en", allowed: true, client }));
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
    const { result } = renderHook(() => useMorningBrief({ startOfDayMinutes: 240, language: "en", allowed: true, client }));
    await waitFor(() => expect(result.current.provider).toBe("cloud"));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(cloud.make).not.toHaveBeenCalled();
    act(() => result.current.markOpened("header"));
    await waitFor(() => expect(cloud.make).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current.brief?.provider).toBe("cloud"));
    expect(client.send).not.toHaveBeenCalled();
  });
});
