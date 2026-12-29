import { describe, expect, it } from "vitest";

import { isTeamWeekOfDays, teamDayLabel } from "./TeamFocusParts";

describe("team day labels", () => {
  it("names a day the same way in every language", () => {
    expect(teamDayLabel("2026-12-21", "en")).toBe("Mon 21");
    expect(teamDayLabel("2026-12-21", "ko")).toBe("월 21");
  });

  it("reads only consecutive days within a week by weekday", () => {
    expect(isTeamWeekOfDays(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"])).toBe(true);
    expect(isTeamWeekOfDays(["2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21"])).toBe(false);
    expect(isTeamWeekOfDays(["2026-12-21"])).toBe(false);
  });
});
