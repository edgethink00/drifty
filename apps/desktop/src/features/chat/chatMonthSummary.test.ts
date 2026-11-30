import { describe, expect, it } from "vitest";
import { completeMonthSummary, previousMonthOverview } from "./chatMonthSummary";

describe("previous month overview", () => {
  it("binds the preceding calendar month including a year rollover", () => {
    expect(previousMonthOverview("지난달 활동을 모두 비교해줘", "2026-11-30T11:00:00+09:00")).toEqual({
      from: "2026-10-01T00:00:00+09:00", to: "2026-11-01T00:00:00+09:00",
    });
    expect(previousMonthOverview("Summarize my activity last month", "2027-01-01T00:00:00+09:00")).toEqual({
      from: "2026-12-01T00:00:00+09:00", to: "2027-01-01T00:00:00+09:00",
    });
  });

  it("leaves detailed questions, two-period comparisons and dates from another time zone to normal tool selection", () => {
    for (const question of ["지난달과 이번 달 활동을 비교해줘", "지난달 활동과 10월 18일 창 정보도 보여줘", "How much time did I spend in Figma last month?"]) {
      expect(previousMonthOverview(question, "2026-11-30T11:00:00+09:00")).toBeUndefined();
    }
    expect(previousMonthOverview("지난달 활동 비교", "2026-11-01T00:00:00-07:00")).toBeUndefined();
  });

  it("recognizes complete totals with gaps in recording and treats confirmed zero as empty", () => {
    const range = { from: "2026-10-01T00:00:00+09:00", to: "2026-11-01T00:00:00+09:00" };
    const evidence = (recordedSeconds: number, totalsComplete = true, end = range.to) => JSON.stringify({
      ok: true, query: { start: range.from, end }, data: { totalsComplete, recordedSeconds, recordedDays: 1 },
    });
    expect(completeMonthSummary(evidence(120), range)).toBe("available");
    expect(completeMonthSummary(evidence(0), range)).toBe("empty");
    expect(completeMonthSummary(evidence(120, false), range)).toBeUndefined();
    expect(completeMonthSummary(evidence(120, true, "2026-10-15T00:00:00+09:00"), range)).toBeUndefined();
    expect(completeMonthSummary('{"ok":false,"data":null}', range)).toBeUndefined();
  });
});
