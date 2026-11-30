import { describe, expect, it, vi } from "vitest";
import type { ActivitySegment, TimelinePage } from "@drifty/domain";

import { collectExportSegments, exportRows, localTimestamp, recordsExportFileName, recordsToCsv, recordsToJson } from "./recordsExport";

function segment(id: string, startedAt: string, extra: Partial<ActivitySegment> = {}): ActivitySegment {
  return {
    id, startedAt, endedAt: startedAt.replace(":00:00", ":30:00"), durationSeconds: 1800, appName: "Code Editor",
    classification: { category: "workspace", productivity: "focus" },
    ...extra,
  } as ActivitySegment;
}

describe("collectExportSegments", () => {
  it("reads every page of the range and returns the records oldest first", async () => {
    const pages: TimelinePage[] = [
      { items: [segment("b", "2026-11-02T10:00:00"), segment("a", "2026-11-01T09:00:00")], hasMore: true, nextCursor: { beforeEndedAt: "2026-11-01T09:30:00", beforeSegmentId: "a" } },
      { items: [segment("a", "2026-11-01T09:00:00"), segment("c", "2026-10-31T08:00:00")], hasMore: false, nextCursor: null },
    ];
    const fetchPage = vi.fn().mockResolvedValueOnce(pages[0]).mockResolvedValueOnce(pages[1]);
    const segments = await collectExportSegments({ start: "2026-10-31", end: "2026-11-02" }, "2026-11-30", fetchPage);
    expect(segments.map((item) => item.id)).toEqual(["c", "a", "b"]);
    expect(fetchPage.mock.calls[0][0]).toMatchObject({ start: "2026-10-31T00:00:00", end: "2026-11-02T23:59:59" });
    expect(fetchPage.mock.calls[1][0]).toMatchObject({ beforeEndedAt: "2026-11-01T09:30:00", beforeSegmentId: "a" });
  });

  it("reaches back to the first record when the range is everything", async () => {
    const fetchPage = vi.fn().mockResolvedValue({ items: [], hasMore: false, nextCursor: null });
    await collectExportSegments({}, "2026-11-30", fetchPage);
    expect(fetchPage.mock.calls[0][0]).toMatchObject({ start: "2000-01-01T00:00:00", end: "2026-11-30T23:59:59" });
  });
});

describe("recordsToCsv", () => {
  it("keeps titles with commas, quotes and line breaks in one cell", () => {
    const rows = exportRows([
      segment("a", "2026-11-01T09:00:00", { windowTitle: 'Plan, "draft"\nv2', siteDomain: "example.com", siteUrl: "https://example.com/a?b=1,2" }),
    ], () => "Workspace");
    const csv = recordsToCsv(rows);
    expect(csv.split("\r\n")[0]).toBe("started_at,ended_at,duration_seconds,app,bundle_id,window_title,browser,site,page_title,url,category,category_name,productivity,device");
    expect(csv).toContain('"Plan, ""draft""\nv2"');
    expect(csv).toContain('"https://example.com/a?b=1,2"');
    expect(csv).toContain(",workspace,Workspace,focus,\r\n");
  });

  it.each(["=draft", "+notes", "-outline", "@home", "  =notes", "\tOutline", "＝draft"])(
    "keeps a spreadsheet-sensitive title as literal CSV text",
    (title) => {
      const rows = exportRows([segment("a", "2026-11-01T09:00:00", { windowTitle: title, siteTitle: title })], () => "Workspace");
      expect(recordsToCsv(rows).split("\r\n")[1].split(",")).toMatchObject({
        2: "1800", 3: "Code Editor", 5: "'" + title, 8: "'" + title,
      });
      expect(JSON.parse(recordsToJson(rows, { start: "2026-11-01", end: "2026-11-01" }, "")).records[0])
        .toMatchObject({ window_title: title, page_title: title });
    },
  );
});

describe("exportRows", () => {
  it("writes UTC instants as local time with the offset, to the second", () => {
    const written = localTimestamp("2026-11-01T01:00:00.123456+00:00");
    expect(written).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/);
    expect(new Date(written).getTime()).toBe(Date.parse("2026-11-01T01:00:00Z"));
    expect(localTimestamp("not a time")).toBe("not a time");
  });

  it("names this computer and each synced computer", () => {
    const rows = exportRows(
      [segment("a", "2026-11-01T09:00:00"), segment("b", "2026-11-01T10:00:00", { deviceId: "pc-1" })],
      () => "Workspace",
      (deviceId) => (deviceId ? "Office PC" : "This device"),
    );
    expect(rows.map((row) => row.device)).toEqual(["This device", "Office PC"]);
  });
});

describe("recordsToJson", () => {
  it("wraps the rows with the range and count", () => {
    const rows = exportRows([segment("a", "2026-11-01T09:00:00")], () => "Workspace");
    const parsed = JSON.parse(recordsToJson(rows, { start: "2026-11-01", end: "2026-11-01" }, "2026-11-30T12:00:00Z"));
    expect(parsed).toMatchObject({ app: "Drifty", count: 1, range: { start: "2026-11-01", end: "2026-11-01" } });
    expect(parsed.records[0]).toMatchObject({ app: "Code Editor", category: "workspace", productivity: "focus", duration_seconds: 1800 });
  });
});

describe("recordsExportFileName", () => {
  it("names the file after its days", () => {
    expect(recordsExportFileName({ start: "2026-11-01", end: "2026-11-30" }, "2026-11-30", "csv")).toBe("drifty-records-2026-11-01-to-2026-11-30.csv");
    expect(recordsExportFileName({ start: "2026-11-30", end: "2026-11-30" }, "2026-11-30", "json")).toBe("drifty-records-2026-11-30.json");
    expect(recordsExportFileName({}, "2026-11-30", "csv")).toBe("drifty-records-until-2026-11-30.csv");
  });
});

