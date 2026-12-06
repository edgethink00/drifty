import { describe, expect, it, vi } from "vitest";
import { classifyActivity, withActivityClassificationCache } from "./aggregation";
import type { ActivitySegment } from "./activity";

describe("withActivityClassificationCache", () => {
  it("reuses an inferred result and respects record revisions and settings", () => {
    const appName = vi.fn(() => "Visual Studio Code");
    const segment: ActivitySegment = {
      id: "same-record",
      revision: 1,
      startedAt: "2026-11-15T12:00:00Z",
      endedAt: "2026-11-15T12:01:00Z",
      durationSeconds: 60,
      get appName() { return appName(); },
      bundleId: "com.microsoft.VSCode",
      platform: "macos",
      source: "nsworkspace",
    };
    const options = withActivityClassificationCache({ includeBuiltInHeuristics: true });

    const first = classifyActivity(segment, options);
    expect(first.productivity).toBe("focus");
    first.productivity = "drift";
    const initialReads = appName.mock.calls.length;
    expect(initialReads).toBeGreaterThan(0);
    expect(classifyActivity(segment, options).productivity).toBe("focus");
    expect(appName).toHaveBeenCalledTimes(initialReads);

    const edited: ActivitySegment = {
      ...segment,
      revision: 2,
      classification: { category: "entertainment", productivity: "drift", source: "manual", confidence: 1 },
    };
    expect(classifyActivity(edited, options)).toEqual({ category: "entertainment", productivity: "drift" });
    expect(classifyActivity(segment, { ...options, includeBuiltInHeuristics: false }))
      .toEqual({ category: "unknown", productivity: "neutral" });
  });
});
