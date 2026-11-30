import { describe, expect, it } from "vitest";
import type { ActivitySegment } from "./activity";
import { classifyActivityDetailed } from "./aggregation";

function imported(overrides: Partial<ActivitySegment> = {}): ActivitySegment {
  return {
    id: "imported-1",
    startedAt: "2025-11-16T00:00:00.000Z",
    endedAt: "2025-11-16T00:30:00.000Z",
    durationSeconds: 1800,
    appName: "Example Notes",
    platform: "macos",
    source: "external-history-import",
    ...overrides,
  };
}

const mapped = { category: "learning" as const, productivity: "focus" as const, source: "import" as const, confidence: 0.6 };

describe("imported activity classification", () => {
  it("classifies apps Drifty knows with its own registry", () => {
    expect(classifyActivityDetailed(imported({ appName: "Xcode", bundleId: "com.apple.dt.Xcode" })))
      .toMatchObject({ category: "workspace", productivity: "focus", source: "app-db" });
  });

  it("lets the registry decide a known app over a category read from another tracker", () => {
    expect(classifyActivityDetailed(imported({ appName: "Xcode", classification: mapped })))
      .toMatchObject({ category: "workspace", source: "app-db" });
  });

  it("keeps the other tracker's category for an app the registry cannot decide", () => {
    expect(classifyActivityDetailed(imported({ appName: "Notion", classification: mapped })))
      .toMatchObject({ category: "learning", productivity: "focus" });
    expect(classifyActivityDetailed(imported({ classification: mapped })))
      .toMatchObject({ category: "learning", productivity: "focus" });
  });

  it("keeps an exact classification from a Drifty export over the registry", () => {
    const exact = { category: "entertainment" as const, productivity: "drift" as const, source: "import" as const, confidence: 1 };
    expect(classifyActivityDetailed(imported({ appName: "Xcode", classification: exact })))
      .toMatchObject({ category: "entertainment", productivity: "drift" });
  });

  it("still puts a saved rule first", () => {
    expect(classifyActivityDetailed(imported({ appName: "Xcode", classification: mapped }), {
      rules: [{ targetKind: "app", targetValue: "Xcode", category: "learning", productivity: "neutral" }],
    })).toMatchObject({ source: "rule", category: "learning", productivity: "neutral" });
  });

  it("leaves an unknown app without a file category unclassified", () => {
    expect(classifyActivityDetailed(imported())).toMatchObject({ category: "unknown" });
  });
});
