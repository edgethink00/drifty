// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ChatClient } from "../chat/chatClient";
import { useMorningBrief } from "./useMorningBrief";

function fakeClient(): ChatClient {
  return {
    kind: "native",
    send: vi.fn(),
    cancel: vi.fn(async () => {}),
    getStatus: vi.fn(async () => ({ providers: [], toolsAvailable: true, toolsMessage: null })),
    runTool: vi.fn(),
  } as unknown as ChatClient;
}

describe("morning brief as a Dev mode beta", () => {
  it("off, it neither checks the CLI nor makes or opens anything", () => {
    const client = fakeClient();
    const { result } = renderHook(() => useMorningBrief({ startOfDayMinutes: 240, language: "en", classificationProvider: "codex_cli", allowed: false, client }));
    expect(result.current.allowed).toBe(false);
    expect(result.current.available).toBe(false);
    expect(result.current.autoOpen).toBeNull();
    expect(client.getStatus).not.toHaveBeenCalled();
    expect(client.send).not.toHaveBeenCalled();
  });

  it("on, it checks which CLI is signed in", async () => {
    const client = fakeClient();
    const { result } = renderHook(() => useMorningBrief({ startOfDayMinutes: 240, language: "en", classificationProvider: "codex_cli", allowed: true, client }));
    expect(result.current.allowed).toBe(true);
    await waitFor(() => expect(client.getStatus).toHaveBeenCalledTimes(1));
  });
});

