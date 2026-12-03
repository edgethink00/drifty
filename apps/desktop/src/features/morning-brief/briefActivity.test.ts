import type { ActivitySegment } from "@drifty/domain";
import { describe, expect, it } from "vitest";
import { summarizeBriefActivity, summarizeDayRuns } from "./briefActivity";

function segment(id: string, overrides: Partial<ActivitySegment>): ActivitySegment {
  return {
    id, startedAt: "2026-12-01T09:00:00", endedAt: "2026-12-01T09:10:00", durationSeconds: 600,
    appName: "Figma", platform: "macos", source: "unknown", ...overrides,
  } as ActivitySegment;
}

describe("morning brief activity", () => {
  it("groups titled work by app, site and title, without drift, exclusions or URLs", () => {
    const activity = summarizeBriefActivity([
      segment("1", { windowTitle: "Pricing page v4", classification: { category: "workspace", productivity: "focus", source: "llm", confidence: 1 } }),
      segment("2", { windowTitle: "Pricing page v4", startedAt: "2026-12-01T11:00:00", endedAt: "2026-12-01T11:05:00", durationSeconds: 300 }),
      segment("3", { appName: "Safari", siteDomain: "video.example", siteTitle: "Funny cats", siteUrl: "https://video.example/cats", classification: { category: "workspace", productivity: "drift", source: "llm", confidence: 1 } }),
      segment("4", { windowTitle: "Payroll", exclusionSource: "user" as ActivitySegment["exclusionSource"] }),
      segment("5", { appName: "Notes", windowTitle: "Notes" }),
      segment("6", { appName: "Safari", siteDomain: "docs.example", siteTitle: "Reminder API — Safari", siteUrl: "https://docs.example/secret?token=1", durationSeconds: 30 }),
    ]);
    expect(activity.text).toBe("c1 | 09:00–11:05 | 15m | Figma | Pricing page v4");
    expect(activity.contexts.c1).toMatchObject({ app: "Figma", title: "Pricing page v4", seconds: 900 });
    expect(activity.text).not.toContain("cats");
    expect(activity.text).not.toContain("https://");
    expect(activity.text).not.toContain("Payroll");
  });
});

describe("morning brief day strip", () => {
  it("joins the day into category stretches, leaving excluded and blink-short activity out", () => {
    const work = { category: "workspace", productivity: "focus", source: "llm", confidence: 1 } as const;
    const runs = summarizeDayRuns([
      segment("1", { startedAt: "2026-12-01T09:00:00", endedAt: "2026-12-01T09:30:00", durationSeconds: 1800, classification: work }),
      segment("2", { startedAt: "2026-12-01T09:32:00", endedAt: "2026-12-01T10:00:00", durationSeconds: 1680, classification: work }),
      segment("3", { startedAt: "2026-12-01T10:00:00", endedAt: "2026-12-01T10:20:00", durationSeconds: 1200, exclusionSource: "user" as ActivitySegment["exclusionSource"] }),
      segment("4", { startedAt: "2026-12-01T10:20:00", endedAt: "2026-12-01T10:21:00", durationSeconds: 60 }),
      segment("5", { startedAt: "2026-12-01T13:00:00", endedAt: "2026-12-01T13:15:00", durationSeconds: 900 }),
    ], "2026-12-01");
    expect(runs).toEqual([
      { from: 540, to: 600, category: "workspace" },
      { from: 780, to: 795, category: "unknown" },
    ]);
  });
});
