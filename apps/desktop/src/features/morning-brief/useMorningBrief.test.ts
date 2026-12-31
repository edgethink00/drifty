import { describe, expect, it } from "vitest";
import { CHAT_CONNECTION_STORAGE_KEY } from "../chat/ChatPage";
import type { ChatCloudStatus } from "../chat/chatCloudClient";
import { CHAT_CONNECTION_KEY, cloudBriefAvailable, countBucket, introductionPending, pickBriefProvider, planMorningBrief } from "./useMorningBrief";

const status = (codex: { installed: boolean; signedIn?: boolean }, claude: { installed: boolean; signedIn?: boolean }) => ({
  providers: [{ provider: "codex" as const, version: null, ...codex }, { provider: "claude" as const, version: null, ...claude }],
  toolsAvailable: true,
  toolsMessage: null,
});

describe("morning brief provider", () => {
  it("reads the connection Chat remembers", () => {
    expect(CHAT_CONNECTION_KEY).toBe(CHAT_CONNECTION_STORAGE_KEY);
  });

  it("uses Chat's CLI when it is ready, else Codex, else Claude Code, and nothing signed out", () => {
    expect(pickBriefProvider(status({ installed: true }, { installed: true }), "claude")).toBe("claude");
    expect(pickBriefProvider(status({ installed: true }, { installed: true }), "cloud")).toBe("codex");
    expect(pickBriefProvider(status({ installed: true, signedIn: false }, { installed: true }), null)).toBe("claude");
    expect(pickBriefProvider(status({ installed: false }, { installed: true, signedIn: false }), "codex")).toBeNull();
    expect(pickBriefProvider(null, "codex")).toBeNull();
  });

  it("uses Drifty Cloud only without a signed-in CLI, and only once turned on", () => {
    const noCli = status({ installed: false }, { installed: true, signedIn: false });
    expect(planMorningBrief(null, noCli, "cloud", null, true)).toEqual({ provider: "cloud", enabled: false });
    expect(planMorningBrief("on", noCli, null, null, true)).toEqual({ provider: "cloud", enabled: true });
    expect(planMorningBrief("on", noCli, null, null, false)).toEqual({ provider: null, enabled: false });
    // A signed-in CLI keeps the briefing on the person's own account.
    expect(planMorningBrief("on", status({ installed: true }, { installed: false }), null, null, true)).toEqual({ provider: "codex", enabled: true });
  });

  it("offers Drifty Cloud when the plan includes its default model", () => {
    const ready = (allowed: boolean, available = true): ChatCloudStatus => ({
      kind: "ready", available, plan: "active", credits: { remaining: 0, granted: 0, renewsAt: null }, defaultModel: "sonnet",
      models: [{ key: "sonnet", label: "Sonnet 5.5", allowed, minimumCredits: 5 }],
    });
    expect(cloudBriefAvailable(ready(true))).toBe(true);
    expect(cloudBriefAvailable(ready(false))).toBe(false);
    expect(cloudBriefAvailable(ready(true, false))).toBe(false);
    expect(cloudBriefAvailable({ kind: "sign_in_required", message: null })).toBe(false);
    expect(cloudBriefAvailable(null)).toBe(false);
  });

  it("buckets counts like other events", () => {
    expect([0, 1, 4, 12, 30, 80].map(countBucket)).toEqual(["none", "1", "2_5", "6_20", "21_50", "50_plus"]);
  });

  it("stays off until turned on, also with a CLI connected in Drifty, which only picks the CLI", () => {
    const both = status({ installed: true }, { installed: true });
    expect(planMorningBrief(null, both, "claude", null)).toEqual({ provider: "claude", enabled: false });
    expect(planMorningBrief(null, both, "cloud", "codex_cli")).toEqual({ provider: "codex", enabled: false });
    // Installed but never connected in Drifty: the introduction asks first.
    expect(planMorningBrief(null, both, "cloud", "managed_local")).toEqual({ provider: "codex", enabled: false });
    // Connected, but that CLI is signed out: the other one is offered.
    expect(planMorningBrief(null, status({ installed: true }, { installed: true, signedIn: false }), "claude", null)).toEqual({ provider: "codex", enabled: false });
    // A choice always wins.
    expect(planMorningBrief("off", both, "codex", null)).toEqual({ provider: "codex", enabled: false });
    expect(planMorningBrief("on", both, "cloud", null)).toEqual({ provider: "codex", enabled: true });
  });

  it("introduces itself once, before any choice", () => {
    const fresh = { consent: null, introShownOn: null, days: [], attempts: null };
    expect(introductionPending(fresh)).toBe(true);
    expect(introductionPending({ ...fresh, introShownOn: "2026-12-10" })).toBe(false);
    expect(introductionPending({ ...fresh, consent: "off" })).toBe(false);
  });
});
