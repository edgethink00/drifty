import type { ActivityCategory, ActivitySegment, ProductivityLabel } from "@drifty/domain";
import { describe, expect, it } from "vitest";
import { buildInsightEvidence } from "./insightEvidence";
import { buildInsightSourceLists, listFocusDriftTransitions } from "./insightData";
import { selectInsightSegments } from "./insightSegments";

type SegmentInput = {
  readonly id: string;
  readonly start: string;
  readonly minutes: number;
  readonly app?: string;
  readonly bundleId?: string | null;
  readonly domain?: string | null;
  readonly siteTitle?: string | null;
  readonly title?: string;
  readonly category?: ActivityCategory;
  readonly productivity?: ProductivityLabel;
  readonly deviceId?: string;
  readonly seconds?: number;
};

function segment(input: SegmentInput): ActivitySegment {
  const startedAt = `2026-10-${input.start}:00.000`;
  const endMs = new Date(startedAt).getTime() + (input.seconds ?? input.minutes * 60) * 1000;
  return {
    id: input.id,
    startedAt,
    endedAt: new Date(endMs).toISOString(),
    durationSeconds: input.seconds ?? input.minutes * 60,
    appName: input.app ?? "Safari",
    bundleId: input.bundleId === undefined ? "com.apple.Safari" : input.bundleId,
    windowTitle: input.title ?? "Window",
    siteDomain: input.domain ?? null,
    siteTitle: input.siteTitle ?? null,
    platform: "macos",
    source: "nsworkspace",
    ...(input.deviceId ? { deviceId: input.deviceId } : {}),
    classification: {
      category: input.category ?? "entertainment",
      productivity: input.productivity ?? "drift",
      source: "manual",
      confidence: 1,
      reason: "test",
    },
  };
}

const code = { app: "Code", bundleId: "com.example.code", category: "workspace", productivity: "focus" } as const;

const segments: ActivitySegment[] = [
  segment({ id: "code-1", start: "12T09:00", minutes: 40, ...code, title: "a.ts" }),
  segment({ id: "yt-1", start: "12T09:40", minutes: 12, domain: "youtube.com", siteTitle: "Talk" }),
  // A capture gap under the merge window: still the same stretch.
  segment({ id: "yt-2", start: "12T09:52", minutes: 3, seconds: 170, domain: "YouTube.com", siteTitle: "Talk" }),
  segment({ id: "code-2", start: "12T10:00", minutes: 30, ...code, title: "b.ts" }),
  segment({ id: "x-1", start: "12T10:30", minutes: 9, domain: "x.com", siteTitle: "Home", category: "social_media" }),
  segment({ id: "yt-3", start: "13T21:00", minutes: 25, domain: "youtube.com", siteTitle: "Review" }),
  // The same minutes seen on another Mac count once.
  segment({ id: "yt-3-mini", start: "13T21:00", minutes: 25, domain: "youtube.com", siteTitle: "Review", deviceId: "mini" }),
  // A page with no domain groups by its title, case-insensitively.
  segment({ id: "title-1", start: "13T22:00", minutes: 7, siteTitle: "Local Notes" }),
  segment({ id: "title-2", start: "14T08:00", minutes: 4, siteTitle: "local notes" }),
  // Excluded apps never show up as evidence.
  segment({ id: "secret", start: "14T08:10", minutes: 6, app: "1Password", bundleId: "com.1password.1password" }),
];
segments[segments.length - 1] = { ...segments[segments.length - 1]!, exclusionSource: "default" };

describe("insight evidence", () => {
  it("adds every app row's records up to the number on the row", () => {
    const lists = buildInsightSourceLists(segments).drift;
    expect(lists.apps.length).toBeGreaterThan(2);
    for (const item of lists.apps) {
      const evidence = buildInsightEvidence(segments, { variant: "drift", list: "apps", itemId: item.id }, item, undefined);
      expect(evidence.kind).toBe("records");
      expect({ id: item.id, seconds: evidence.totalSeconds }).toEqual({ id: item.id, seconds: item.seconds });
    }
  });

  it("counts every switch behind a transition row", () => {
    const lists = buildInsightSourceLists(segments);
    for (const variant of ["drift", "focus"] as const) {
      expect(lists[variant].topics.length).toBeGreaterThan(0);
      for (const item of lists[variant].topics) {
        const evidence = buildInsightEvidence(segments, { variant, list: "topics", itemId: item.id }, item, undefined);
        expect(evidence.kind === "switches" ? evidence.count : -1).toBe(item.count);
        expect(evidence.totalSeconds).toBe(item.seconds);
      }
    }
  });

  it("orders transitions by absolute time and keeps input order for simultaneous records", () => {
    const focus = { ...segments[0]!, startedAt: "2026-10-12T13:00:00+09:00" };
    const drift = { ...segments[1]!, startedAt: "2026-10-12T04:00:00Z" };
    const later = { ...segments[3]!, startedAt: "2026-10-12T05:00:00Z" };

    expect(listFocusDriftTransitions([later, focus, drift])).toEqual([{ focus, drift }]);
    expect(listFocusDriftTransitions([later, drift, focus])).toEqual([]);
  });

  it("uses the same category preference for app totals and transition rows", () => {
    const [code, drift] = segments;
    const neutral = { ...code, classification: { ...code.classification!, source: "llm", productivity: "neutral" } } as const;
    const input = [drift, neutral];
    expect(buildInsightSourceLists(input).focus).toEqual({ topics: [], apps: [] });

    const options = { categoryProductivity: { workspace: "focus" } } as const;
    const lists = buildInsightSourceLists(input, options);
    expect(lists.focus.apps).toMatchObject([{ label: "Code", seconds: code.durationSeconds }]);
    expect(lists.focus.topics).toMatchObject([{ label: "Code", count: 1 }]);
    expect(lists.drift.topics).toMatchObject([{ label: "youtube.com", count: 1 }]);
    expect(listFocusDriftTransitions(input, options)).toEqual([{ focus: neutral, drift }]);
  });

  it("merges a stretch on one page, lists newest first and groups by day", () => {
    const item = buildInsightSourceLists(segments).drift.apps.find((entry) => entry.label === "youtube.com")!;
    const evidence = buildInsightEvidence(segments, { variant: "drift", list: "apps", itemId: item.id }, item, undefined);
    if (evidence.kind !== "records") throw new Error("expected records");
    expect(evidence.days.map((day) => day.dayKey)).toEqual(["2026-10-13", "2026-10-12"]);
    expect(evidence.days[1]!.entries).toHaveLength(1);
    expect(evidence.days[1]!.entries[0]).toMatchObject({ title: "Talk", durationSeconds: 12 * 60 + 170, segmentIds: ["yt-1", "yt-2"] });
    expect(evidence.recordCount).toBe(2);
  });

  it("starts a day at the user's start of day", () => {
    const item = buildInsightSourceLists(segments).drift.apps.find((entry) => entry.label === "Local Notes")!;
    const evidence = buildInsightEvidence(segments, { variant: "drift", list: "apps", itemId: item.id }, item, undefined, 9 * 60);
    expect(evidence.days.map((day) => day.dayKey)).toEqual(["2026-10-13"]);
  });

  it("shows nothing when the period no longer has the row", () => {
    const item = buildInsightSourceLists(segments).drift.apps[0]!;
    const evidence = buildInsightEvidence([], { variant: "drift", list: "apps", itemId: item.id }, item, undefined);
    expect(evidence).toMatchObject({ kind: "records", totalSeconds: 0, recordCount: 0, days: [] });
  });

  it("uses clipped display bounds at the selected window's logical-day boundary", () => {
    const raw = segment({id: "crossing", start: "12T03:00", minutes: 120, ...code});
    const input = selectInsightSegments({historySegments: [raw], selectedDaySegments: [], range: {start: new Date("2026-10-12T04:00:00").toISOString(), end: new Date("2026-10-13T03:59:59").toISOString()}, endExclusiveMs: new Date("2026-10-13T04:00:00").getTime()});
    const item = buildInsightSourceLists(input).focus.apps[0]!;
    const evidence = buildInsightEvidence(input, {variant: "focus", list: "apps", itemId: item.id}, item, undefined, 240);
    expect(evidence.totalSeconds).toBe(3600);
    expect(evidence.days.map(day => day.dayKey)).toEqual(["2026-10-12"]);
    if (evidence.kind !== "records") throw new Error("expected records");
    expect(evidence.days[0]!.entries[0]).toMatchObject({segmentIds: [raw.id], startedAt: new Date("2026-10-12T04:00:00").toISOString(), endedAt: raw.endedAt});
    expect(raw.startedAt).toBe("2026-10-12T03:00:00.000");
    expect(raw.durationSeconds).toBe(7200);
  });

  it("splits an overnight record and never merges stretches across logical days", () => {
    const raw = [segment({id: "crossing", start: "12T03:30", minutes: 60, ...code}), segment({id: "next", start: "12T04:30", minutes: 30, ...code})];
    const item = buildInsightSourceLists(raw).focus.apps[0]!;
    const evidence = buildInsightEvidence(raw, {variant: "focus", list: "apps", itemId: item.id}, item, undefined, 240);
    expect(evidence.totalSeconds).toBe(5400);
    expect(evidence.days.map(day => [day.dayKey, day.totalSeconds])).toEqual([["2026-10-12", 3600], ["2026-10-11", 1800]]);
    if (evidence.kind !== "records") throw new Error("expected records");
    expect(evidence.recordCount).toBe(2);
    expect(evidence.days[0]!.entries[0]!.segmentIds).toEqual(["crossing", "next"]);
    expect(evidence.days[1]!.entries[0]!.segmentIds).toEqual(["crossing"]);
  });

  it("conserves sparse captured time across calendar days including DST", () => {
    const raw = {...segment({id: "sparse", start: "31T23:30", minutes: 60, ...code}), startedAt: new Date("2026-10-31T23:30:00").toISOString(), endedAt: new Date("2026-11-02T00:30:00").toISOString(), durationSeconds: 3600};
    const item = buildInsightSourceLists([raw]).focus.apps[0]!;
    const evidence = buildInsightEvidence([raw], {variant: "focus", list: "apps", itemId: item.id}, item, undefined);
    expect(evidence.days.map(day => day.dayKey)).toEqual(["2026-11-02", "2026-11-01", "2026-10-31"]);
    expect(evidence.totalSeconds).toBeCloseTo(3600, 8);
    expect(evidence.days.every(day => day.totalSeconds < 3600)).toBe(true);
  });
});
