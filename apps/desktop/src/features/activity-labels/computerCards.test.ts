import { describe, expect, it } from "vitest";
import { aggregateDeviceElapsedTime, ownDeviceTime, type ActivitySegment, type ActivityTimelineWindowRecord } from "@drifty/domain";
import { computerCardWindows } from "./computerCards";

const record = (id: string, from: string, to: string, deviceId?: string) => ({
  id, appName: id, startedAt: `2026-10-04T${from}:00`, endedAt: `2026-10-04T${to}:00`,
  durationSeconds: (Date.parse(`2026-10-04T${to}:00`) - Date.parse(`2026-10-04T${from}:00`)) / 1000, deviceId, platform: "macos", source: "manual",
}) as ActivitySegment;
const all = [record("code", "09:00", "10:00"), record("sheet", "09:00", "09:20", "pc"), record("video", "09:20", "09:40", "pc")];
const byId = (list: readonly ActivitySegment[]) => new Map(list.map((segment) => [segment.id, segment]));
const window = {
  windowKey: "w", language: "en", logicalDay: "2026-10-04", startedAt: all[0]!.startedAt, endedAt: all[0]!.endedAt, promptVersion: "p", model: null, provider: null, createdAt: "",
  cards: [{ position: 0, startedAt: all[0]!.startedAt, endedAt: all[0]!.endedAt, segmentIds: ["code", "sheet", "video"], status: "ready", variant: "strict", title: "Refactor", description: "Code.",
    details: [{ activity: "Refactor", segmentIds: ["code"], named: true }, { activity: "Budget", segmentIds: ["sheet"], named: false }, { activity: "Review video", segmentIds: ["video"], named: false }] }],
} as unknown as ActivityTimelineWindowRecord;

describe("one computer's cards", () => {
  it("keeps a card's title only on the computer whose records it names", () => {
    const own = computerCardWindows([window], byId([all[0]!]), byId(all));
    expect(own[0]!.cards.map((card) => [card.title, card.segmentIds])).toEqual([["Refactor", ["code"]]]);
    const pc = computerCardWindows([window], byId(all.slice(1)), byId(all));
    expect(pc[0]!.cards.map((card) => [card.title, card.segmentIds])).toEqual([["Budget", ["sheet"]], ["Review video", ["video"]]]);
  });

  it("names nothing after another computer's work when a card has no detail", () => {
    const bare = { ...window, cards: [{ ...window.cards[0]!, details: undefined }] } as ActivityTimelineWindowRecord;
    expect(computerCardWindows([bare], byId(all.slice(1)), byId(all))).toEqual([]);
  });

  it("reads one computer's records at the length it recorded", () => {
    const shared = aggregateDeviceElapsedTime(all);
    expect(shared.find(({ id }) => id === "sheet")!.durationSeconds).toBe(600);
    expect(ownDeviceTime(shared).map(({ durationSeconds }) => durationSeconds)).toEqual([3600, 1200, 1200]);
  });
});
