import { describe, expect, it } from "vitest";
import { formatRecentHistoryWindow, recentHistoryWindow } from "./recentHistoryWindow";

describe("recent-history confirmation window", () => {
  it("uses the same absolute seconds in the label and deletion payload", () => {
    const window = recentHistoryWindow(10, Date.parse("2026-12-26T05:20:31.876Z"));
    expect(window).toEqual({ start: "2026-12-26T05:10:31.000Z", end: "2026-12-26T05:20:31.000Z" });
    expect(formatRecentHistoryWindow(window, "ko", "Asia/Seoul")).toBe("오후 2:10:31 – 오후 2:20:31");
  });

  it("labels each date when the range crosses midnight", () => {
    const window = recentHistoryWindow(10, Date.parse("2026-12-26T00:04:00Z"));
    const label = formatRecentHistoryWindow(window, "en-US", "UTC");
    expect(label).toContain("Dec 25, 2026");
    expect(label).toContain("Dec 26, 2026");
  });

  it("does not display the repeated clock hour as an empty or reversed range", () => {
    const window = recentHistoryWindow(60, Date.parse("2026-11-01T06:30:00Z"));
    const label = formatRecentHistoryWindow(window, "en-US", "America/New_York");
    expect(label).toContain("GMT-4");
    expect(label).toContain("GMT-5");
    expect(Date.parse(window.end) - Date.parse(window.start)).toBe(3_600_000);
    expect(label.match(/1:30:00/g)).toHaveLength(2);
  });
});
