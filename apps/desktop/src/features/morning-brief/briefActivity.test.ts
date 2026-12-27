import type { ActivitySegment } from "@drifty/domain";
import { describe, expect, it } from "vitest";
import { recordedDaySeconds, summarizeBriefActivity, summarizeDayRuns, summarizeDayStretches, summarizeDayUses } from "./briefActivity";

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

  it("sends each app or site without its titles when titles are kept from the AI", () => {
    const activity = summarizeBriefActivity([
      segment("1", { windowTitle: "Pricing page v4" }),
      segment("2", { windowTitle: "Hiring plan", startedAt: "2026-12-01T11:00:00", endedAt: "2026-12-01T11:05:00", durationSeconds: 300 }),
      segment("3", { appName: "Safari", siteDomain: "docs.example", siteTitle: "Reminder API" }),
    ], { withTitles: false });
    expect(activity.text).toContain("| Figma |");
    expect(activity.text).toContain("Safari · docs.example");
    expect(activity.text).not.toContain("Pricing");
    expect(activity.text).not.toContain("Hiring");
    expect(activity.text).not.toContain("Reminder");
    expect(activity.contexts.c1).toMatchObject({ app: "Figma", title: "", seconds: 900 });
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

describe("the day's record before the standup is made", () => {
  it("names what took most of the day, leaving out the locked screen and excluded apps, a new tab as its browser", () => {
    const day = [
      segment("v", { appName: "Google Chrome", siteDomain: "video.example", startedAt: "2026-12-01T18:00:00", endedAt: "2026-12-01T19:00:00", durationSeconds: 3600 }),
      segment("c", { appName: "Code", startedAt: "2026-12-01T19:00:00", endedAt: "2026-12-01T19:30:00", durationSeconds: 1800 }),
      segment("t", { appName: "Google Chrome", siteDomain: "newtab", startedAt: "2026-12-01T19:30:00", endedAt: "2026-12-01T19:40:00", durationSeconds: 600 }),
      segment("l", { appName: "loginwindow", startedAt: "2026-12-01T20:00:00", endedAt: "2026-12-01T21:00:00", durationSeconds: 3600 }),
      segment("x", { appName: "Bank", startedAt: "2026-12-01T21:00:00", endedAt: "2026-12-01T22:00:00", durationSeconds: 3600, exclusionSource: "user" as ActivitySegment["exclusionSource"] }),
    ];
    expect(summarizeDayUses(day)).toEqual([
      { app: "Google Chrome", site: "video.example", seconds: 3600 },
      { app: "Code", site: "", seconds: 1800 },
      { app: "Google Chrome", site: "", seconds: 600 },
    ]);
    expect(recordedDaySeconds(day)).toBe(6000);
  });

  it("names a long stretch by what led it, past short visits elsewhere, and leaves short ones out", () => {
    const day = [
      segment("v1", { appName: "Safari", siteDomain: "video.example", startedAt: "2026-12-01T18:05:00", endedAt: "2026-12-01T19:00:00", durationSeconds: 3300 }),
      segment("s", { appName: "Slack", startedAt: "2026-12-01T19:00:00", endedAt: "2026-12-01T19:05:00", durationSeconds: 300 }),
      segment("v2", { appName: "Safari", siteDomain: "video.example", startedAt: "2026-12-01T19:05:00", endedAt: "2026-12-01T20:10:00", durationSeconds: 3900 }),
      segment("c", { appName: "Code", startedAt: "2026-12-01T21:00:00", endedAt: "2026-12-01T21:20:00", durationSeconds: 1200 }),
      segment("n", { appName: "Notes", startedAt: "2026-12-01T22:00:00", endedAt: "2026-12-01T22:40:00", durationSeconds: 2400 }),
    ];
    const stretches = summarizeDayStretches(day, "2026-12-01", 240);
    expect(stretches.map((stretch) => [stretch.app, stretch.site])).toEqual([["Safari", "video.example"], ["Notes", ""]]);
    expect(Date.parse(stretches[0].from)).toBe(Date.parse("2026-12-01T18:05:00"));
    expect(Date.parse(stretches[0].to)).toBe(Date.parse("2026-12-01T20:10:00"));
    expect(Date.parse(stretches[1].from)).toBe(Date.parse("2026-12-01T22:00:00"));
  });

  it("carries the title a long stretch was mostly on, and none for drift", () => {
    const work = (id: string, windowTitle: string, from: string, to: string, durationSeconds: number) => segment(id, { appName: "Notes", windowTitle, startedAt: "2026-12-01T" + from, endedAt: "2026-12-01T" + to, durationSeconds });
    const stretches = summarizeDayStretches([
      work("a", "Launch notes", "10:00:00", "10:30:00", 1800),
      work("b", "Pricing", "10:30:00", "11:20:00", 3000),
      segment("d", { appName: "Safari", siteDomain: "video.example", windowTitle: "A film", startedAt: "2026-12-01T12:00:00", endedAt: "2026-12-01T13:00:00", durationSeconds: 3600, classification: { productivity: "drift" } as never }),
    ], "2026-12-01", 240);
    expect(stretches.map((stretch) => [stretch.app, stretch.title])).toEqual([["Notes", "Pricing"], ["Safari", undefined]]);
  });

  it("names a day in small pieces by its longest short stretches", () => {
    const piece = (id: string, appName: string, start: string, minutes: number) => segment(id, {
      appName, startedAt: "2026-12-01T" + start + ":00", endedAt: new Date(Date.parse("2026-12-01T" + start + ":00") + minutes * 60_000).toISOString(), durationSeconds: minutes * 60,
    });
    const day = [piece("a", "Mail", "09:00", 17), piece("b", "Notes", "11:00", 12), piece("c", "Slack", "13:00", 9), piece("d", "Code", "15:00", 14)];
    expect(summarizeDayStretches(day, "2026-12-01", 240).map((stretch) => stretch.app)).toEqual(["Mail", "Notes", "Code"]);
  });
});
