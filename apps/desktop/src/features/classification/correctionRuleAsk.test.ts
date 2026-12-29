import { describe, expect, it } from "vitest";
import type { ActivitySegment, ClassificationRule } from "@drifty/domain";
import { correctionRuleAskFor } from "./correctionRuleAsk";
import { correctionRuleAskCopy } from "./correctionRuleAskCopy";

const none = new Set<string>();
function corrected(appName: string, minutes = 10, extra: Partial<ActivitySegment> = {}) {
  const segment = {
    id: `${appName}-${minutes}`, startedAt: "2026-12-01T00:00:00Z", endedAt: "2026-12-01T00:10:00Z", durationSeconds: minutes * 60,
    appName, bundleId: `com.fixture.${appName.toLowerCase()}`, platform: "macos", source: "accessibility", ...extra,
  } as ActivitySegment;
  return { segment, category: "workspace" as const, productivity: "focus" as const };
}
const rule = (productivity: "focus" | "neutral") => ({
  id: "r", targetKind: "app", targetValue: "com.fixture.orbit", matchScope: "surface", category: "workspace", productivity, enabled: true,
}) as ClassificationRule;

describe("correctionRuleAskFor", () => {
  it("asks about a single-purpose app", () => {
    expect(correctionRuleAskFor([corrected("Orbit")], [], none)).toMatchObject({ name: "Orbit", targetKind: "app", category: "workspace", productivity: "focus" });
  });
  it("asks about the app that fills most of a mixed block, and not otherwise", () => {
    expect(correctionRuleAskFor([corrected("Orbit", 30), corrected("Slack", 5)], [], none)?.name).toBe("Orbit");
    expect(correctionRuleAskFor([corrected("Orbit", 10), corrected("Figma", 9), corrected("Notion", 9)], [], none)).toBeNull();
  });
  it("stays quiet for browsers, messengers, video, social and AI chat", () => {
    expect(correctionRuleAskFor([corrected("Safari", 10, { bundleId: "com.apple.Safari" })], [], none)).toBeNull();
    expect(correctionRuleAskFor([corrected("Slack", 10, { bundleId: "com.tinyspeck.slackmacgap" })], [], none)).toBeNull();
    expect(correctionRuleAskFor([corrected("ChatGPT")], [], none)).toBeNull();
    for (const siteDomain of ["youtube.com", "x.com", "old.reddit.com", "mail.google.com"]) {
      expect(correctionRuleAskFor([corrected("Safari", 10, { siteDomain })], [], none), siteDomain).toBeNull();
    }
  });
  it("asks once: not after a refusal or when the rule already says so", () => {
    expect(correctionRuleAskFor([corrected("Orbit")], [], new Set(["app:com.fixture.orbit"]))).toBeNull();
    expect(correctionRuleAskFor([corrected("Orbit")], [rule("focus")], none)).toBeNull();
    expect(correctionRuleAskFor([corrected("Orbit")], [rule("neutral")], none)?.replacesRule).toBe(true);
  });
  it("picks the Korean particle from the last letter", () => {
    const ask = correctionRuleAskFor([corrected("Orbit")], [], none)!;
    expect(correctionRuleAskCopy(ask, "작업", "집중", 3, true).question).toBe("Orbit 앱을 항상 작업 · 집중으로 분류할까요?");
    expect(correctionRuleAskCopy(ask, "작업", "휴식 시간대", 0, true).question).toContain("휴식 시간대로");
  });
});
