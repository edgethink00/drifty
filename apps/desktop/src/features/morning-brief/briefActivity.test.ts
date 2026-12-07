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
    expect(activity.text).toBe("c1 | 09:00–11:05 | 15m | Figma | Pricing page v4 | counted: last work of the day");
    expect(activity.contexts.c1).toMatchObject({ app: "Figma", title: "Pricing page v4", seconds: 900 });
    expect(activity.text).not.toContain("cats");
    expect(activity.text).not.toContain("https://");
    expect(activity.text).not.toContain("Payroll");
  });
});

describe("morning brief activity facts", () => {
  const at = (hour: number, minute = 0) => "2026-12-01T" + String(hour).padStart(2, "0") + ":" + String(minute).padStart(2, "0") + ":00";
  const stretch = (id: string, from: number, minutes: number, extra: Partial<ActivitySegment>) => segment(id, {
    startedAt: at(from), endedAt: at(from, minutes), durationSeconds: minutes * 60, ...extra,
  });

  it("counts what Drifty can show on its own: coming back, earlier days, the last work and a state in the title", () => {
    const deck = { appName: "Keynote", windowTitle: "Seminar deck" };
    const activity = summarizeBriefActivity([
      stretch("1", 9, 10, deck), stretch("2", 11, 10, deck), stretch("3", 14, 10, deck),
      stretch("4", 10, 20, { appName: "Safari", siteDomain: "docs.example", siteTitle: "Launch post draft" }),
      stretch("5", 12, 25, { appName: "Notes", windowTitle: "Interview notes" }),
      stretch("6", 13, 2, { appName: "Safari", siteDomain: "chat.example", siteTitle: "Complaint draft" }),
      stretch("7", 18, 30, { appName: "Figma", windowTitle: "Pricing page" }),
    ], {
      earlier: [[stretch("e1", 9, 20, { appName: "Notes", windowTitle: "Interview notes" })], []],
      threadTitles: ["Pricing page redesign"],
    });
    const line = (title: string) => activity.text.split("\n").find((entry) => entry.includes(title)) ?? "";
    expect(line("Seminar deck")).toContain("returned to 3 times");
    expect(line("Interview notes")).toContain("also 20m on 1 earlier day");
    expect(line("Pricing page")).toContain("last work of the day");
    expect(line("Launch post draft")).toContain("title says draft");
    // Two minutes is not a draft in progress, and work an agent thread is about is not marked as without one.
    expect(line("Complaint draft")).not.toContain("title says");
    expect(line("Pricing page")).not.toContain("no agent thread");
    expect(line("Seminar deck")).toContain("no agent thread");
    const notes = Object.values(activity.contexts).find((context) => context.title === "Interview notes");
    expect(notes).toMatchObject({ carried: true, earlierMinutes: 20, lastAt: at(12, 25) });
  });

  it("says nothing about agent threads when there are none", () => {
    const activity = summarizeBriefActivity([stretch("1", 9, 30, { appName: "Keynote", windowTitle: "Seminar deck" })]);
    expect(activity.text).not.toContain("no agent thread");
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
