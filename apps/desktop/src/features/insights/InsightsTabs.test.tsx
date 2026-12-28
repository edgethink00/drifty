// @vitest-environment jsdom

import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { InsightsTabs } from "./InsightsTabs";

describe("InsightsTabs", () => {
  it("shows Your usage and Achievements while Your read stays hidden", () => {
    render(<InsightsTabs activeTab="usage" onChange={() => undefined} />);
    expect(screen.getByRole("tab", { name: "Your usage" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tab", { name: "Achievements" }).getAttribute("aria-selected")).toBe("false");
    expect(screen.queryByRole("tab", { name: "Your read" })).toBeNull();
  });

  it("marks Achievements while it holds achievements not shown yet, until it is open", () => {
    const { rerender } = render(<InsightsTabs activeTab="usage" onChange={() => undefined} hasNewAchievements />);
    // Without the app stylesheet, jsdom can join the two inline spans.
    const markedTab = screen.getByRole("tab", { name: /^Achievements ?New achievements$/ });
    expect(within(markedTab).getByRole("img", { name: "New achievements" })).toBeTruthy();
    rerender(<InsightsTabs activeTab="achievements" onChange={() => undefined} hasNewAchievements />);
    const openedTab = screen.getByRole("tab", { name: "Achievements" });
    expect(within(openedTab).queryByRole("img", { name: "New achievements" })).toBeNull();
  });
});
