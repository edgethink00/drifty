import { REDACTED_APP_NAME, type FlowBlock } from "@drifty/domain";
import { describe, expect, it } from "vitest";
import {
  blockContextLabel,
  blockDetailLabel,
  blockDisplayName,
  buildCellGroupAriaLabels,
  cellGroupTitle,
  cellTitle,
  formatBlockEndTime,
  formatBlockTime,
  formatGroupTimeRange,
  formatHourLabel,
  formatMinuteOfDay,
  groupContextLabel,
  minuteOfDayForCell,
  type FlowCellLabelFormat,
} from "./flowChartFormat";
import type { FlowBlockHoverGroup } from "./flowHoverGroups";

function makeBlock(overrides: Partial<FlowBlock> = {}): FlowBlock {
  return {
    id: "block-1",
    day: "2026-08-24",
    hour: 9,
    quarter: 2,
    minuteOfDay: 570,
    appName: "Code",
    category: "workspace",
    productivity: "focus",
    colorKey: "Code",
    durationSeconds: 300,
    ...overrides,
  };
}

function makeGroup(block: FlowBlock, overrides: Partial<FlowBlockHoverGroup> = {}): FlowBlockHoverGroup {
  return {
    block,
    blocks: [block],
    segmentIds: [],
    startMinuteOfDay: 570,
    endMinuteOfDay: 575,
    durationSeconds: 300,
    ...overrides,
  };
}

const customFormat: FlowCellLabelFormat = {
  categoryLabel: (block) => `category:${block.category}`,
  productivityLabel: (block) => `productivity:${block.productivity}`,
  durationLabel: (seconds) => `duration:${seconds}`,
  timeBlockPrefix: "Block",
  durationPrefix: "Length",
};

describe("formatHourLabel", () => {
  it("formats compact 12-hour labels around midnight and noon", () => {
    expect(formatHourLabel(0)).toBe("12am");
    expect(formatHourLabel(11)).toBe("11am");
    expect(formatHourLabel(12)).toBe("12pm");
    expect(formatHourLabel(13)).toBe("1pm");
    expect(formatHourLabel(23)).toBe("11pm");
  });

  it("normalizes hours outside a single day", () => {
    expect(formatHourLabel(24)).toBe("12am");
    expect(formatHourLabel(-1)).toBe("11pm");
  });
});

describe("minuteOfDayForCell", () => {
  it("offsets logical cell minutes by the start of the logical day", () => {
    expect(minuteOfDayForCell(9, 30, 0)).toBe(570);
    expect(minuteOfDayForCell(0, 15, 360)).toBe(375);
  });

  it("wraps at midnight and treats a full day as zero", () => {
    expect(minuteOfDayForCell(23, 55, 30)).toBe(25);
    expect(minuteOfDayForCell(24, 0, 0)).toBe(0);
    expect(minuteOfDayForCell(0, 0, 0)).toBe(0);
  });
});

describe("formatMinuteOfDay", () => {
  it("formats minutes of day as zero-padded 24-hour time", () => {
    expect(formatMinuteOfDay(0)).toBe("00:00");
    expect(formatMinuteOfDay(65)).toBe("01:05");
    expect(formatMinuteOfDay(570)).toBe("09:30");
    expect(formatMinuteOfDay(1439)).toBe("23:59");
  });

  it("normalizes minutes outside one day", () => {
    expect(formatMinuteOfDay(1440)).toBe("00:00");
    expect(formatMinuteOfDay(1441)).toBe("00:01");
    expect(formatMinuteOfDay(-1)).toBe("23:59");
    expect(formatMinuteOfDay(-1440)).toBe("00:00");
  });
});

describe("formatBlockTime", () => {
  it("formats a block's start minute", () => {
    expect(formatBlockTime(makeBlock({ minuteOfDay: 0 }))).toBe("00:00");
    expect(formatBlockTime(makeBlock({ minuteOfDay: 570 }))).toBe("09:30");
    expect(formatBlockTime(makeBlock({ minuteOfDay: 1439 }))).toBe("23:59");
  });
});

describe("formatBlockEndTime", () => {
  it("adds the interval to a block's start minute", () => {
    expect(formatBlockEndTime(makeBlock({ minuteOfDay: 570 }), 5)).toBe("09:35");
    expect(formatBlockEndTime(makeBlock({ minuteOfDay: 1435 }), 5)).toBe("00:00");
  });

  it("wraps an end that crosses midnight", () => {
    expect(formatBlockEndTime(makeBlock({ minuteOfDay: 1438 }), 5)).toBe("00:03");
    expect(formatBlockEndTime(makeBlock({ minuteOfDay: 1439 }), 3)).toBe("00:02");
  });
});

describe("blockDisplayName", () => {
  it("prefers site domain, then site title, then app name", () => {
    expect(blockDisplayName(makeBlock({ appName: "Chrome", siteDomain: "github.com", siteTitle: "Pull requests" }))).toBe("github.com");
    expect(blockDisplayName(makeBlock({ appName: "Safari", siteTitle: "Docs" }))).toBe("Docs");
    expect(blockDisplayName(makeBlock({ appName: "Code" }))).toBe("Code");
  });

  it("hides redacted app names even when a site is present", () => {
    expect(blockDisplayName(makeBlock({ appName: REDACTED_APP_NAME, siteDomain: "secret.example", siteTitle: "Secret" }))).toBe("제외됨");
  });
});

describe("blockDetailLabel", () => {
  it("returns the first distinct detail candidate", () => {
    expect(blockDetailLabel(makeBlock({
      appName: "Chrome",
      siteDomain: "github.com",
      siteTitle: "Pull requests",
      windowTitle: "GitHub",
    }))).toBe("Pull requests");
  });

  it("skips candidates that match the display name after trimming", () => {
    expect(blockDetailLabel(makeBlock({
      appName: "Chrome",
      siteDomain: "github.com",
      siteTitle: " github.com ",
      windowTitle: "Pull requests",
    }))).toBe("Pull requests");
  });

  it("trims the display name before comparing candidates", () => {
    expect(blockDetailLabel(makeBlock({
      appName: "Chrome",
      siteDomain: " github.com ",
      siteTitle: "github.com",
    }))).toBe("Chrome");
  });

  it("skips blank candidates and can fall back to the app name", () => {
    expect(blockDetailLabel(makeBlock({
      appName: "Chrome",
      siteDomain: "github.com",
      siteTitle: "   ",
      windowTitle: "\t",
    }))).toBe("Chrome");
  });

  it("returns null when no candidate differs from the display name", () => {
    expect(blockDetailLabel(makeBlock({ appName: "Code" }))).toBeNull();
  });
});

describe("blockContextLabel", () => {
  it("uses the block's time range and duration when there is no site", () => {
    expect(blockContextLabel(makeBlock({ minuteOfDay: 570, durationSeconds: 300 }), 5)).toBe("09:30–09:35 · 5m");
  });

  it("omits a browser name when the block has no site", () => {
    expect(blockContextLabel(makeBlock({ browserName: "Chrome", minuteOfDay: 570, durationSeconds: 300 }), 5)).toBe("09:30–09:35 · 5m");
  });

  it("omits the browser name when a site has no browser", () => {
    expect(blockContextLabel(makeBlock({ siteDomain: "github.com", minuteOfDay: 600, durationSeconds: 3660 }), 5)).toBe("10:00–10:05 · 1h 1m");
  });

  it("prefixes a browser site with the browser name and wraps at midnight", () => {
    expect(blockContextLabel(makeBlock({
      siteDomain: "github.com",
      browserName: "Chrome",
      minuteOfDay: 1435,
      durationSeconds: 3900,
    }), 5)).toBe("Chrome · 23:55–00:00 · 1h 5m");
  });
});

describe("formatGroupTimeRange", () => {
  it("formats the group's start and end minutes", () => {
    expect(formatGroupTimeRange(makeGroup(makeBlock(), { startMinuteOfDay: 570, endMinuteOfDay: 575 }))).toBe("09:30–09:35");
  });

  it("wraps a group whose end crosses midnight", () => {
    expect(formatGroupTimeRange(makeGroup(makeBlock(), { startMinuteOfDay: 1435, endMinuteOfDay: 0 }))).toBe("23:55–00:00");
    expect(formatGroupTimeRange(makeGroup(makeBlock(), { startMinuteOfDay: 1439, endMinuteOfDay: 1441 }))).toBe("23:59–00:01");
  });
});

describe("groupContextLabel", () => {
  it("uses the group's range and duration when the block has no site", () => {
    const block = makeBlock({ minuteOfDay: 720, durationSeconds: 60 });
    const group = makeGroup(block, { startMinuteOfDay: 570, endMinuteOfDay: 575, durationSeconds: 300 });
    expect(groupContextLabel(group)).toBe("09:30–09:35 · 5m");
  });

  it("omits a browser name when the block has no site", () => {
    const block = makeBlock({ browserName: "Chrome", minuteOfDay: 720, durationSeconds: 60 });
    const group = makeGroup(block, { startMinuteOfDay: 570, endMinuteOfDay: 575, durationSeconds: 300 });
    expect(groupContextLabel(group)).toBe("09:30–09:35 · 5m");
  });

  it("omits the browser name when a site has no browser", () => {
    const block = makeBlock({ siteDomain: "github.com", minuteOfDay: 720, durationSeconds: 60 });
    const group = makeGroup(block, { startMinuteOfDay: 600, endMinuteOfDay: 605, durationSeconds: 3660 });
    expect(groupContextLabel(group)).toBe("10:00–10:05 · 1h 1m");
  });

  it("prefixes a browser site with the browser name and wraps at midnight", () => {
    const block = makeBlock({ siteDomain: "github.com", browserName: "Chrome" });
    const group = makeGroup(block, { startMinuteOfDay: 1435, endMinuteOfDay: 0, durationSeconds: 3900 });
    expect(groupContextLabel(group)).toBe("Chrome · 23:55–00:00 · 1h 5m");
  });
});

describe("cellTitle", () => {
  it("includes the block's category, name, time block and duration", () => {
    const block = makeBlock({
      appName: "Code",
      category: "workspace",
      productivity: "focus",
      minuteOfDay: 570,
      durationSeconds: 300,
    });
    expect(cellTitle(block, 5)).toBe("Workspace · Focus\nCode\nTime block: 09:30–09:35\nDuration: 5m");
  });

  it("includes a distinct detail and wraps the time range at midnight", () => {
    const block = makeBlock({
      appName: "Chrome",
      siteDomain: "github.com",
      siteTitle: "Pull requests",
      windowTitle: "PR #12",
      category: "learning",
      productivity: "drift",
      minuteOfDay: 1435,
      durationSeconds: 3660,
    });
    expect(cellTitle(block, 5)).toBe("Learning · Drift\ngithub.com\nPull requests\nTime block: 23:55–00:00\nDuration: 1h 1m");
  });
});

describe("cellGroupTitle", () => {
  it("uses the default labels for a group with a detail", () => {
    const block = makeBlock({ appName: "Chrome", siteDomain: "github.com", siteTitle: "Pull requests" });
    const group = makeGroup(block, { startMinuteOfDay: 570, endMinuteOfDay: 575, durationSeconds: 300 });
    expect(cellGroupTitle(group)).toBe("Workspace · Focus\ngithub.com\nPull requests\nTime block: 09:30–09:35\nDuration: 5m");
  });

  it("uses every provided format override", () => {
    const block = makeBlock({ appName: "Code" });
    const group = makeGroup(block, { startMinuteOfDay: 600, endMinuteOfDay: 605, durationSeconds: 300 });
    expect(cellGroupTitle(group, customFormat)).toBe(
      "category:workspace · productivity:focus\nCode\nBlock: 10:00–10:05\nLength: duration:300",
    );
  });
});

describe("buildCellGroupAriaLabels", () => {
  it("replaces newlines with commas and repeats the label for every cell of a group", () => {
    const sharedBlock = makeBlock({ appName: "Chrome", siteDomain: "github.com", siteTitle: "Pull requests" });
    const sharedGroup = makeGroup(sharedBlock, { startMinuteOfDay: 570, endMinuteOfDay: 575, durationSeconds: 300 });
    const otherBlock = makeBlock({
      appName: "Code",
      category: "learning",
      productivity: "neutral",
      minuteOfDay: 600,
      durationSeconds: 60,
    });
    const otherGroup = makeGroup(otherBlock, { startMinuteOfDay: 600, endMinuteOfDay: 605, durationSeconds: 60 });
    const labels = buildCellGroupAriaLabels(new Map<number, FlowBlockHoverGroup>([
      [570, sharedGroup],
      [575, sharedGroup],
      [600, otherGroup],
    ]));

    expect(labels.get(570)).toBe("Workspace · Focus, github.com, Pull requests, Time block: 09:30–09:35, Duration: 5m");
    expect(labels.get(575)).toBe("Workspace · Focus, github.com, Pull requests, Time block: 09:30–09:35, Duration: 5m");
    expect(labels.get(600)).toBe("Learning · Neutral, Code, Time block: 10:00–10:05, Duration: 1m");
  });

  it("passes a custom format through to each aria label", () => {
    const block = makeBlock({ appName: "Code" });
    const group = makeGroup(block, { startMinuteOfDay: 600, endMinuteOfDay: 605, durationSeconds: 300 });
    const labels = buildCellGroupAriaLabels(new Map<number, FlowBlockHoverGroup>([[600, group]]), customFormat);
    expect(labels.get(600)).toBe(
      "category:workspace · productivity:focus, Code, Block: 10:00–10:05, Length: duration:300",
    );
  });

  it("returns an empty map when there are no cells", () => {
    expect(buildCellGroupAriaLabels(new Map<number, FlowBlockHoverGroup>())).toEqual(new Map<number, string>());
  });
});
