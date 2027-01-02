import { describe, expect, it } from "vitest";
import type { ActivitySegment } from "@drifty/domain";
import { activitySecondsWithinInterval } from "@drifty/domain";

import { mergeResolvedAppIcons, selectEndOfDayReviewDaySegments, sumEndOfDayReviewTrackedSeconds } from "./endOfDayReviewData";

describe("end-of-day review icons", () => {
  it("does not give an app named after a built-in property an icon", () => {
    const merged = mergeResolvedAppIcons({}, [{ appName: "constructor", bundleId: null }, { appName: "Code", bundleId: null }], { Code: "data:image/png;base64,code" });
    expect(merged.constructor).toBeUndefined();
    expect(merged.Code).toBe("data:image/png;base64,code");
  });
});

describe("end-of-day review readiness", () => {
  it("counts observed tracking but excludes estimated browser-history imports", () => {
    const observed = segment({ id: "observed", durationSeconds: 45 * 60, source: "nsworkspace" });
    const imported = segment({
      id: "imported",
      durationSeconds: 4 * 60 * 60,
      source: "browser-history-import",
      siteSource: "browser-history-import",
    });

    expect(sumEndOfDayReviewTrackedSeconds([observed, imported], "2026-08-23")).toBe(45 * 60);
  });

  it("does not count a historical failed Windows foreground capture as tracked time", () => {
    const observed = segment({ id: "observed", durationSeconds: 45 * 60, source: "win32-foreground", platform: "windows" });
    const failed = segment({
      id: "failed",
      durationSeconds: 4 * 60 * 60,
      source: "unknown",
      platform: "windows",
      appName: "Unavailable",
      bundleId: null,
    });

    expect(sumEndOfDayReviewTrackedSeconds([observed, failed], "2026-08-23")).toBe(45 * 60);
  });

  it("does not let malformed durations lower or instantly satisfy the observed total", () => {
    expect(sumEndOfDayReviewTrackedSeconds([
      segment({ id: "valid", durationSeconds: 60, source: "manual" }),
      segment({ id: "negative", durationSeconds: -30, source: "accessibility" }),
      segment({ id: "nan", durationSeconds: Number.NaN, source: "accessibility" }),
      segment({ id: "infinite", durationSeconds: Number.POSITIVE_INFINITY, source: "accessibility" }),
    ], "2026-08-23")).toBe(60);
  });

  it.each([false, true])("excludes redacted activity before device allocation (remote=%s)", (remote) => {
    const observed = segment({ id: "observed", source: "nsworkspace", durationSeconds: 60 });
    const excluded = segment({ id: "excluded", source: "nsworkspace", durationSeconds: 10800, exclusionSource: "user", ...(remote ? { deviceId: "pc" } : {}) });
    const input = [observed, excluded];
    const original = JSON.stringify(input);
    const selected = selectEndOfDayReviewDaySegments(input, "2026-08-23");
    // Window projections carry in-memory allocation metadata. All serialized
    // activity fields and the observed record's full minute must stay intact.
    expect(JSON.parse(JSON.stringify(selected))).toEqual([observed]);
    expect(activitySecondsWithinInterval(selected[0]!, Date.parse(observed.startedAt), Date.parse(observed.endedAt))).toBe(60);
    expect(sumEndOfDayReviewTrackedSeconds(input, "2026-08-23")).toBe(60);
    expect(JSON.stringify(input)).toBe(original);
  });
});

function segment(overrides: Partial<ActivitySegment> & Pick<ActivitySegment, "id" | "durationSeconds" | "source">): ActivitySegment {
  return {
    startedAt: "2026-08-23T00:00:00.000Z",
    endedAt: "2026-08-23T00:01:00.000Z",
    appName: "Code",
    platform: "macos",
    ...overrides,
  };
}


it.each([0, 240])("counts only the observed side of the logical boundary at %i minutes", (startOfDayMinutes) => {
  const day = "2026-10-15";
  const boundary = new Date(2026, 9, 15, 0, startOfDayMinutes).getTime();
  const crossing = segment({ id: "crossing", source: "nsworkspace", durationSeconds: 14400,
    startedAt: new Date(boundary - 10800000).toISOString(), endedAt: new Date(boundary + 3600000).toISOString() });
  const records = [crossing, { ...crossing, id: "remote", deviceId: "pc" }];
  const original = JSON.stringify(records);
  expect(sumEndOfDayReviewTrackedSeconds([crossing], day, startOfDayMinutes)).toBe(3600);
  expect(sumEndOfDayReviewTrackedSeconds(records, day, startOfDayMinutes)).toBe(3600);
  expect(selectEndOfDayReviewDaySegments(records, day, startOfDayMinutes).map(row => row.durationSeconds)).toEqual([1800, 1800]);
  expect(JSON.stringify(records)).toBe(original);
});
