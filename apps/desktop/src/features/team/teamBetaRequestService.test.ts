// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const capture = vi.hoisted(() => vi.fn());
vi.mock("../../lib/analytics/posthogClient", () => ({ capturePostHogEvent: capture }));
vi.mock("../../lib/supabase/client", () => ({ supabase: null }));

import { readTeamBetaRequest, requestTeamBeta, type TeamBetaClient } from "./teamBetaRequestService";

function server(answer: () => Promise<unknown>) {
  const invoke = vi.fn(answer);
  return { invoke, client: { functions: { invoke } } as unknown as TeamBetaClient };
}

describe("requestTeamBeta", () => {
  beforeEach(() => { window.localStorage.clear(); capture.mockClear(); });

  it("sends the address to the Teams list and remembers it", async () => {
    const { client, invoke } = server(async () => ({ data: { ok: true }, error: null }));
    expect(await requestTeamBeta("mina@studio.example", "ko", client)).toBe(true);
    expect(invoke).toHaveBeenCalledWith("join-launch-list", expect.objectContaining({ body: { email: "mina@studio.example", source: "drifty.so-teams-waitlist-ko" } }));
    expect(readTeamBetaRequest()).toBe("mina@studio.example");
    expect(capture).toHaveBeenCalledWith("team_beta_request", { outcome: "kept" });
  });

  it("answers every other language in English", async () => {
    const { client, invoke } = server(async () => ({ data: { ok: true }, error: null }));
    await requestTeamBeta("mina@studio.example", "ja", client);
    expect(invoke).toHaveBeenCalledWith("join-launch-list", expect.objectContaining({ body: { email: "mina@studio.example", source: "drifty.so-teams-waitlist-en" } }));
  });

  it.each([
    ["the server refuses", async () => ({ data: null, error: new Error("429") })],
    ["the answer is not a yes", async () => ({ data: {}, error: null })],
    ["the computer is offline", async () => { throw new Error("offline"); }],
  ])("keeps nothing when %s", async (_name, answer) => {
    expect(await requestTeamBeta("mina@studio.example", "en", server(answer).client)).toBe(false);
    expect(readTeamBetaRequest()).toBeNull();
    expect(capture).toHaveBeenCalledWith("team_beta_request", { outcome: "failed" });
  });

  it("fails in a build without a server", async () => {
    expect(await requestTeamBeta("mina@studio.example", "en")).toBe(false);
  });
});
