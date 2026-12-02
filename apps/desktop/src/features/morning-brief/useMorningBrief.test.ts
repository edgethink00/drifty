import { describe, expect, it } from "vitest";
import { CHAT_CONNECTION_STORAGE_KEY } from "../chat/ChatPage";
import { CHAT_CONNECTION_KEY, countBucket, pickBriefProvider, planMorningBrief } from "./useMorningBrief";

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

  it("buckets counts like other events", () => {
    expect([0, 1, 4, 12, 30, 80].map(countBucket)).toEqual(["none", "1", "2_5", "6_20", "21_50", "50_plus"]);
  });

  it("is on by default only for someone who connected that CLI in Drifty", () => {
    const both = status({ installed: true }, { installed: true });
    expect(planMorningBrief(null, both, "claude", null)).toEqual({ provider: "claude", defaultOn: true, enabled: true });
    expect(planMorningBrief(null, both, "cloud", "codex_cli")).toEqual({ provider: "codex", defaultOn: true, enabled: true });
    // Installed but never connected in Drifty: the introduction asks first.
    expect(planMorningBrief(null, both, "cloud", "managed_local")).toEqual({ provider: "codex", defaultOn: false, enabled: false });
    // Connected, but that CLI is signed out: nothing runs by itself on the other one.
    expect(planMorningBrief(null, status({ installed: true }, { installed: true, signedIn: false }), "claude", null)).toEqual({ provider: "codex", defaultOn: false, enabled: false });
    // A choice always wins.
    expect(planMorningBrief("off", both, "codex", null)).toEqual({ provider: "codex", defaultOn: false, enabled: false });
    expect(planMorningBrief("on", both, "cloud", null)).toEqual({ provider: "codex", defaultOn: false, enabled: true });
  });
});

