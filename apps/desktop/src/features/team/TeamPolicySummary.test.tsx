// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LocalizationTestProvider } from "../localization/LocalizationContext";
import { TeamPolicySummary } from "./TeamPolicySummary";

const hours = { days: [1, 2, 3, 4, 5], start_minute: 540, end_minute: 1080, timezone: "Asia/Seoul" };

function rowValue(name: string): string | null {
  const term = screen.queryByText(name, { selector: "dt" });
  return term ? within(term.parentElement!).getByRole("definition").textContent : null;
}

describe("the sharing summary a team's creator reviews and invitees read", () => {
  // Work titles are a person's own block names; whoever creates the team confirms them as they confirm work records (2026-11-30).
  it("names whether work titles are shared, on or off", () => {
    const { rerender } = render(<LocalizationTestProvider language="en"><TeamPolicySummary policy={{ projects: "member_daily", tasks: "member_daily", focus: "off", memberSummary: false }} window={hours} tracking="managed" /></LocalizationTestProvider>);
    expect(rowValue("Work titles")).toBe("Shared");
    rerender(<LocalizationTestProvider language="en"><TeamPolicySummary policy={{ projects: "member_daily", tasks: "off", focus: "off", memberSummary: false }} window={hours} tracking="managed" /></LocalizationTestProvider>);
    expect(rowValue("Work titles")).toBe("Not shared");
  });

  it("leaves the row out when only team totals are shared", () => {
    render(<LocalizationTestProvider language="en"><TeamPolicySummary policy={{ projects: "team", tasks: "off", focus: "off", memberSummary: false }} window={hours} tracking="managed" /></LocalizationTestProvider>);
    expect(rowValue("Work titles")).toBeNull();
  });
});
