// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ActivityCategory, ActivitySegment } from "@drifty/domain";
import { useStableSegments } from "./useStableSegments";

const record = (id: string, category: ActivityCategory): ActivitySegment => ({
  id, startedAt: "2026-10-03T12:00:00Z", endedAt: "2026-10-03T12:00:30Z", durationSeconds: 30,
  appName: "Synthetic Editor", platform: "macos", source: "accessibility",
  classification: { category, productivity: "focus", source: "manual", confidence: 1 },
});

describe("useStableSegments", () => {
  it("holds the first array across equal rebuilds and adopts a changed one", () => {
    const first = [record("1", "workspace"), record("2", "workspace")];
    const { result, rerender } = renderHook(({ next }) => useStableSegments(next), { initialProps: { next: first } });

    rerender({ next: [record("1", "workspace"), record("2", "workspace")] });
    expect(result.current).toBe(first);

    const changed = [record("1", "workspace"), record("2", "communication")];
    rerender({ next: changed });
    expect(result.current).toBe(changed);
  });
});
