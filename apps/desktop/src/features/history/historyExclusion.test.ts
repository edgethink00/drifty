import type { ExcludedAppRule } from "@drifty/domain";
import { describe, expect, it } from "vitest";
import {
  coveringExclusionRule,
  exclusionHistoryQuery,
  exclusionRuleFor,
  historyExclusionTarget,
  type HistoryExclusionSubject,
  type HistoryExclusionTarget,
} from "./historyExclusion";

function historySubject(overrides: Partial<HistoryExclusionSubject> = {}): HistoryExclusionSubject {
  return {
    appName: "Notes",
    bundleId: "com.apple.Notes",
    browserName: null,
    siteDomain: null,
    exclusionSource: null,
    ...overrides,
  };
}

function siteTarget(name: string, overrides: Partial<HistoryExclusionTarget> = {}): HistoryExclusionTarget {
  return {
    kind: "site",
    name,
    bundleId: null,
    recordedHost: null,
    ...overrides,
  };
}

function appTarget(name: string, overrides: Partial<HistoryExclusionTarget> = {}): HistoryExclusionTarget {
  return {
    kind: "app",
    name,
    bundleId: null,
    recordedHost: null,
    ...overrides,
  };
}

function siteRule(name: string, overrides: Partial<ExcludedAppRule> = {}): ExcludedAppRule {
  return {
    id: `site:${name}`,
    name,
    bundleId: null,
    source: "user",
    kind: "site",
    ...overrides,
  };
}

function appRule(name: string, overrides: Partial<ExcludedAppRule> = {}): ExcludedAppRule {
  return {
    id: overrides.bundleId ?? name,
    name,
    bundleId: null,
    source: "user",
    kind: "app",
    ...overrides,
  };
}

describe("historyExclusionTarget", () => {
  it("turns a site row into a target for its site", () => {
    expect(historyExclusionTarget(historySubject({
      appName: "Safari",
      bundleId: "com.apple.Safari",
      browserName: "Safari",
      siteDomain: "Mail.Example.COM",
    }))).toEqual({
      kind: "site",
      name: "example.com",
      bundleId: null,
      recordedHost: "mail.example.com",
    });
  });

  it("leaves recordedHost out when the recorded host is already the rule domain", () => {
    expect(historyExclusionTarget(historySubject({ siteDomain: "www.example.com" }))).toEqual({
      kind: "site",
      name: "example.com",
      bundleId: null,
      recordedHost: null,
    });
    expect(historyExclusionTarget(historySubject({ siteDomain: "example.com" }))).toEqual({
      kind: "site",
      name: "example.com",
      bundleId: null,
      recordedHost: null,
    });
  });

  it("returns null for a site row whose host cannot name a site", () => {
    expect(historyExclusionTarget(historySubject({ siteDomain: "localhost" }))).toBeNull();
  });

  it("returns null for a browser row without a site", () => {
    expect(historyExclusionTarget(historySubject({ browserName: "Safari" }))).toBeNull();
  });

  it("turns an app row into an app target and trims its name and bundle ID", () => {
    expect(historyExclusionTarget(historySubject({
      appName: "  Notes  ",
      bundleId: "  com.apple.Notes  ",
    }))).toEqual({
      kind: "app",
      name: "Notes",
      bundleId: "com.apple.Notes",
      recordedHost: null,
    });
  });

  it("keeps a missing or blank bundle ID out of an app target", () => {
    expect(historyExclusionTarget(historySubject({ appName: "Notes", bundleId: null }))).toEqual({
      kind: "app",
      name: "Notes",
      bundleId: null,
      recordedHost: null,
    });
    expect(historyExclusionTarget(historySubject({ appName: "Notes", bundleId: "   " }))).toEqual({
      kind: "app",
      name: "Notes",
      bundleId: null,
      recordedHost: null,
    });
  });

  it("returns null when an app row has no name", () => {
    expect(historyExclusionTarget(historySubject({ appName: "" }))).toBeNull();
    expect(historyExclusionTarget(historySubject({ appName: "   " }))).toBeNull();
  });

  it("returns null for activity that is already excluded", () => {
    expect(historyExclusionTarget(historySubject({ exclusionSource: "default" }))).toBeNull();
    expect(historyExclusionTarget(historySubject({ exclusionSource: "user" }))).toBeNull();
    expect(historyExclusionTarget(historySubject({ appName: "[Redacted]" }))).toBeNull();
  });
});

describe("coveringExclusionRule", () => {
  it("finds an exact site rule", () => {
    const rule = siteRule("example.com");

    expect(coveringExclusionRule([rule], siteTarget("example.com"))).toBe(rule);
  });

  it("covers a subdomain target with a parent site rule", () => {
    const rule = siteRule("example.com");

    expect(coveringExclusionRule([rule], siteTarget("mail.example.com"))).toBe(rule);
  });

  it("requires a dot boundary when matching a site suffix", () => {
    expect(coveringExclusionRule([siteRule("example.com")], siteTarget("notexample.com"))).toBeNull();
  });

  it("matches site names exactly", () => {
    expect(coveringExclusionRule([siteRule("Example.com")], siteTarget("example.com"))).toBeNull();
  });

  it("recognizes site rules by kind or by the site: id prefix", () => {
    const byId = siteRule("example.com", { kind: undefined });
    const byKind = siteRule("example.com", { id: "rule-1" });

    expect(coveringExclusionRule([byId], siteTarget("example.com"))).toBe(byId);
    expect(coveringExclusionRule([byKind], siteTarget("example.com"))).toBe(byKind);
  });

  it("ignores app rules for a site target", () => {
    expect(coveringExclusionRule([appRule("example.com")], siteTarget("example.com"))).toBeNull();
  });

  it("matches app rules by bundle ID when both sides have one", () => {
    const rule = appRule("Notes", { bundleId: "com.apple.Notes" });

    expect(coveringExclusionRule([rule], appTarget("Different Name", { bundleId: "com.apple.Notes" }))).toBe(rule);
  });

  it("does not fall back to app names when bundle IDs differ", () => {
    expect(coveringExclusionRule(
      [appRule("Notes", { bundleId: "com.apple.Notes" })],
      appTarget("Notes", { bundleId: "com.other.Notes" }),
    )).toBeNull();
  });

  it("compares app names case-insensitively when either side has no bundle ID", () => {
    const nameOnlyRule = appRule("Notes");
    const bundleRule = appRule("notes", { bundleId: "com.apple.Notes" });
    const bothNameOnly = appRule("notes");

    expect(coveringExclusionRule([nameOnlyRule], appTarget("notes", { bundleId: "com.apple.Notes" }))).toBe(nameOnlyRule);
    expect(coveringExclusionRule([bundleRule], appTarget("Notes"))).toBe(bundleRule);
    expect(coveringExclusionRule([bothNameOnly], appTarget("Notes"))).toBe(bothNameOnly);
  });

  it("keeps accented app names distinct", () => {
    expect(coveringExclusionRule([appRule("Cafe")], appTarget("Café"))).toBeNull();
  });

  it("ignores site rules for an app target", () => {
    expect(coveringExclusionRule([siteRule("Notes")], appTarget("Notes", { bundleId: "com.apple.Notes" }))).toBeNull();
  });

  it("looks past rules that do not match to find the one that does", () => {
    const site = siteRule("example.com");
    const app = appRule("Notes");
    const rules = [siteRule("other.example"), appRule("Mail"), site, app];

    expect(coveringExclusionRule(rules, siteTarget("example.com"))).toBe(site);
    expect(coveringExclusionRule(rules, appTarget("Notes"))).toBe(app);
  });

  it("returns null when there are no rules", () => {
    expect(coveringExclusionRule([], appTarget("Notes"))).toBeNull();
  });
});

describe("exclusionRuleFor", () => {
  it("saves a site target as a site rule", () => {
    expect(exclusionRuleFor(siteTarget("example.com", { recordedHost: "mail.example.com" }))).toEqual({
      id: "site:example.com",
      name: "example.com",
      bundleId: null,
      source: "user",
      kind: "site",
    });
  });

  it("saves an app target under its bundle ID", () => {
    expect(exclusionRuleFor(appTarget("Notes", { bundleId: "com.apple.Notes" }))).toEqual({
      id: "com.apple.Notes",
      name: "Notes",
      bundleId: "com.apple.Notes",
      source: "user",
      kind: "app",
    });
  });

  it("saves an app target under its name when it has no bundle ID", () => {
    expect(exclusionRuleFor(appTarget("Notes"))).toEqual({
      id: "Notes",
      name: "Notes",
      bundleId: null,
      source: "user",
      kind: "app",
    });
    expect(exclusionRuleFor(appTarget("Notes", { bundleId: "" }))).toEqual({
      id: "Notes",
      name: "Notes",
      bundleId: "",
      source: "user",
      kind: "app",
    });
  });
});

describe("exclusionHistoryQuery", () => {
  it("queries a site rule by its domain", () => {
    expect(exclusionHistoryQuery(siteRule("example.com"))).toEqual({
      name: "example.com",
      bundleId: null,
      siteDomain: "example.com",
    });
  });

  it("recognizes site rules by kind or by the site: id prefix", () => {
    const byId = siteRule("example.com", { kind: undefined });
    const byKind = siteRule("example.com", { id: "rule-1" });

    expect(exclusionHistoryQuery(byId)).toEqual({
      name: "example.com",
      bundleId: null,
      siteDomain: "example.com",
    });
    expect(exclusionHistoryQuery(byKind)).toEqual({
      name: "example.com",
      bundleId: null,
      siteDomain: "example.com",
    });
  });

  it("queries an app rule by its name and bundle ID", () => {
    expect(exclusionHistoryQuery(appRule("Notes", { bundleId: "com.apple.Notes" }))).toEqual({
      name: "Notes",
      bundleId: "com.apple.Notes",
    });
  });

  it("uses a null bundle ID when an app rule has none", () => {
    expect(exclusionHistoryQuery(appRule("Notes"))).toEqual({
      name: "Notes",
      bundleId: null,
    });
    expect(exclusionHistoryQuery(appRule("Notes", { bundleId: undefined }))).toEqual({
      name: "Notes",
      bundleId: null,
    });
  });

  it("keeps an empty app bundle ID instead of treating it as missing", () => {
    expect(exclusionHistoryQuery(appRule("Notes", { bundleId: "" }))).toEqual({
      name: "Notes",
      bundleId: "",
    });
  });
});
