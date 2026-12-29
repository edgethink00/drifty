import type { ActivitySegment } from "@drifty/domain";
import { describe, expect, it } from "vitest";
import { buildAttentionRhythm, buildAttentionRhythmCellRecords } from "./attentionRhythm";

function record(id: string, startedAt: string, endedAt: string): ActivitySegment {
  return {
    id,
    startedAt,
    endedAt,
    appName: "Visual Studio Code",
    bundleId: "com.microsoft.VSCode",
    windowTitle: "main.ts",
    durationSeconds: (Date.parse(endedAt) - Date.parse(startedAt)) / 1000,
  } as ActivitySegment;
}

describe("buildAttentionRhythmCellRecords", () => {
  it("cuts a record at each hour, so every colored cell has a time of at most one hour", () => {
    // 2026-06-29 is a Monday.
    const segments = [record("long", "2026-06-29T09:40:00", "2026-06-29T11:10:00")];
    const recordsFor = buildAttentionRhythmCellRecords(segments);
    const seconds = buildAttentionRhythm(segments)
      .filter((cell) => cell.intensity > 0)
      .map((cell) => [cell.weekdayIndex, cell.hour, recordsFor(cell).reduce((sum, item) => sum + item.durationSeconds, 0)]);
    expect(seconds).toEqual([[0, 9, 1200], [0, 10, 3600], [0, 11, 600]]);
  });
});
