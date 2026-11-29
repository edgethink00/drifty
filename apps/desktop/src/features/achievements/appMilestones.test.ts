import { describe, expect, it } from "vitest";
import { shiftIsoDate, type ActivitySegment } from "@drifty/domain";
import {
  appMilestoneItem,
  appSourceOf,
  buildAppDayTotals,
  EMPTY_APP_MILESTONE_STORE,
  evaluateAppMilestones,
  markAppStepsAnnounced,
  mergeAppDayTotals,
  nextAppMilestoneRange,
  unannouncedAppSteps,
  parseAppMilestoneStore,
  type AppDayTotals,
  type AppSourceRef,
} from "./appMilestones";

const HOUR = 3600;

function segment(startedAt: string, endedAt: string, extra: Partial<ActivitySegment> = {}, productivity: "focus" | "neutral" | "drift" = "focus"): ActivitySegment {
  return {
    classification: { category: "workspace", productivity, source: "manual", confidence: 1, reason: "fixture" },
    id: startedAt + "-" + (extra.appName ?? "Fixture Editor") + "-" + (extra.siteDomain ?? ""),
    startedAt,
    endedAt,
    durationSeconds: (new Date(endedAt).getTime() - new Date(startedAt).getTime()) / 1000,
    appName: "Fixture Editor",
    windowTitle: "",
    platform: "macos",
    source: "nsworkspace",
    ...extra,
  };
}

const browser = { appName: "Google Chrome", bundleId: "com.google.Chrome", browserName: "Google Chrome" };

describe("appSourceOf", () => {
  it("names a site the way people call it, whatever its subdomain", () => {
    expect(appSourceOf({ ...browser, siteDomain: "m.youtube.com" })).toMatchObject({ key: "youtube", label: "YouTube", domain: "youtube.com" });
    expect(appSourceOf({ ...browser, siteDomain: "en.wikipedia.org" })).toMatchObject({ key: "wikipedia", label: "Wikipedia" });
    expect(appSourceOf({ ...browser, siteDomain: "fixture-docs.example" })).toMatchObject({ key: "fixture-docs.example", label: "fixture-docs.example" });
  });

  it("counts a site and the app of the same name as one", () => {
    expect(appSourceOf({ ...browser, siteDomain: "app.slack.com" })?.key).toBe(appSourceOf({ appName: "Slack", bundleId: "com.tinyspeck.slackmacgap" })?.key);
  });

  it("counts nothing for Drifty, a browser with no page, the person's own machines or a page with no real host", () => {
    expect(appSourceOf({ appName: "Drifty", bundleId: "so.drifty.mac" })).toBeNull();
    expect(appSourceOf({ ...browser })).toBeNull();
    expect(appSourceOf({ ...browser, siteDomain: "localhost" })).toBeNull();
    expect(appSourceOf({ ...browser, siteDomain: "100.64.1.2" })).toBeNull();
    expect(appSourceOf({ ...browser, siteDomain: "fixture-mac.tailnet-name.ts.net" })).toBeNull();
    expect(appSourceOf({ ...browser, siteDomain: "newtab" })).toBeNull();
    expect(appSourceOf({ ...browser, siteDomain: "abcdefghijklmnopabcdefghijklmnop" })).toBeNull();
  });
});

describe("buildAppDayTotals", () => {
  it("adds up each day's focus per app or site, leaving drift, neutral time and excluded records out", () => {
    const { days, sources } = buildAppDayTotals([
      segment("2026-09-08T09:00:00", "2026-09-08T10:00:00"),
      segment("2026-09-08T10:00:00", "2026-09-08T10:30:00", { ...browser, siteDomain: "www.youtube.com" }),
      segment("2026-09-08T10:30:00", "2026-09-08T11:00:00", { appName: "Fixture Vault", exclusionSource: "user" }),
      segment("2026-09-08T11:00:00", "2026-09-08T12:00:00", { ...browser, siteDomain: "youtube.com" }, "drift"),
      segment("2026-09-08T12:00:00", "2026-09-08T12:30:00", { appName: "Fixture Chat" }, "neutral"),
      segment("2026-09-09T09:00:00", "2026-09-09T09:20:00", { ...browser, siteDomain: "youtube.com" }),
    ], { startDay: "2026-09-08", endDay: "2026-09-09" });
    expect(days).toEqual([
      { day: "2026-09-08", seconds: { "fixture editor": HOUR, youtube: 30 * 60 } },
      { day: "2026-09-09", seconds: { youtube: 20 * 60 } },
    ]);
    expect(Object.keys(sources).sort()).toEqual(["fixture editor", "youtube"]);
  });
});

const youtube: AppSourceRef = { key: "youtube", label: "YouTube", appName: "Google Chrome", bundleId: null, domain: "youtube.com" };

function days(from: string, count: number, hoursEach: number): AppDayTotals[] {
  return Array.from({ length: count }, (_, index) => ({ day: shiftIsoDate(from, index), seconds: { youtube: hoursEach * HOUR } }));
}

describe("app milestone store", () => {
  it("settles days before the refresh window in order, keeping the day each step was reached", () => {
    const range = { startDay: "2026-01-01", endDay: "2026-03-31" };
    const store = mergeAppDayTotals(EMPTY_APP_MILESTONE_STORE, { days: days("2026-01-01", 90, 2), sources: { youtube } }, range);
    expect(store.settledThroughDay).toBe("2026-03-17");
    expect(Object.keys(store.recent)).toHaveLength(14);
    // Two hours a day: 100 hours on the 50th day.
    expect(store.reached.youtube).toEqual({ 100: "2026-02-19" });
    const [item] = evaluateAppMilestones(store);
    expect(item.totalSeconds).toBe(180 * HOUR);
    expect(item.tier).toBe(100);
    expect(item.next).toBe(250);
    expect(item.share).toBeCloseTo(80 / 150);
  });

  it("replaces recent days on the next check instead of counting them twice", () => {
    const first = mergeAppDayTotals(EMPTY_APP_MILESTONE_STORE, { days: days("2026-03-01", 31, 1), sources: { youtube } }, { startDay: "2026-03-01", endDay: "2026-03-31" });
    const range = nextAppMilestoneRange(first, "2026-04-01");
    expect(range).toEqual({ startDay: "2026-03-19", endDay: "2026-04-01" });
    const again = mergeAppDayTotals(first, { days: days("2026-03-19", 14, 1), sources: { youtube } }, range!);
    expect(evaluateAppMilestones(again)[0].totalSeconds).toBe(32 * HOUR);
  });

  it("starts with a year of history the first time, also for people whose achievements are already summarised", () => {
    expect(nextAppMilestoneRange(EMPTY_APP_MILESTONE_STORE, "2026-11-29")).toEqual({ startDay: "2025-11-30", endDay: "2026-11-29" });
  });

  it("reads back what it wrote and drops what it does not recognise", () => {
    const store = mergeAppDayTotals(EMPTY_APP_MILESTONE_STORE, { days: days("2026-01-01", 30, 1), sources: { youtube } }, { startDay: "2026-01-01", endDay: "2026-01-30" });
    expect(parseAppMilestoneStore(JSON.parse(JSON.stringify(store)))).toEqual(store);
    expect(parseAppMilestoneStore({ version: 2 })).toEqual(EMPTY_APP_MILESTONE_STORE);
  });
});

describe("appMilestoneItem", () => {
  it("reaches a step at its hour and stops counting steps after the last", () => {
    expect(appMilestoneItem(youtube, 99.9 * HOUR)).toMatchObject({ tier: null, next: 100 });
    expect(appMilestoneItem(youtube, 100 * HOUR)).toMatchObject({ tier: 100, next: 250, share: 0 });
    expect(appMilestoneItem(youtube, 1200 * HOUR)).toMatchObject({ tier: 1000, next: null, share: 1 });
  });
});

describe("app steps in the card", () => {
  const store = mergeAppDayTotals(EMPTY_APP_MILESTONE_STORE, { days: days("2026-01-01", 90, 3), sources: { youtube } }, { startDay: "2026-01-01", endDay: "2026-03-31" });

  it("shows the steps the first check found together once, then each new step on its own", () => {
    expect(store.firstLookPending).toBe(true);
    const items = evaluateAppMilestones(store);
    // 270 hours: the card names the highest step reached, not each one on the way.
    expect(unannouncedAppSteps(items, store).map((arrival) => arrival.hours)).toEqual([250]);
    const shown = markAppStepsAnnounced(store, items, ["youtube"]);
    expect(shown.firstLookPending).toBe(false);
    expect(unannouncedAppSteps(items, shown)).toEqual([]);
    const later = mergeAppDayTotals(shown, { days: days("2026-04-01", 80, 3), sources: { youtube } }, { startDay: "2026-04-01", endDay: "2026-06-19" });
    expect(unannouncedAppSteps(evaluateAppMilestones(later), later).map((arrival) => arrival.hours)).toEqual([500]);
  });

  it("starts without a first look when the first check finds no step", () => {
    const quiet = mergeAppDayTotals(EMPTY_APP_MILESTONE_STORE, { days: days("2026-01-01", 10, 1), sources: { youtube } }, { startDay: "2026-01-01", endDay: "2026-01-10" });
    expect(quiet.firstLookPending).toBe(false);
  });
});
