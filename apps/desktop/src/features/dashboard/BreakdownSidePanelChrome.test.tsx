// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readAppStyles } from "../../test/readStyles";
import { BreakdownSidePanel } from "./BreakdownSidePanelChrome";

function cssRule(styles: string, selector: string): string {
  const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = styles.match(new RegExp(`${escapedSelector}\\s*\\{([\\s\\S]*?)\\n\\}`));
  return match?.[1] ?? "";
}

describe("BreakdownSidePanel chrome", () => {
  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    document.documentElement.removeAttribute("style");
  });

  it("offers its edge only while open and resizable, and keeps the width until a double-click", () => {
    window.localStorage.setItem("drifty.dashboard.breakdownWidth", "21.5");
    const chrome = (open: boolean, resizable: boolean) => (
      <BreakdownSidePanel open={open} resizable={resizable} onToggle={vi.fn()} ariaLabel="Day breakdown" toggleSubject="day breakdown">
        <div>Panel contents</div>
      </BreakdownSidePanel>
    );
    const { rerender } = render(chrome(true, false));
    expect(screen.queryByRole("separator")).toBeNull();
    rerender(chrome(false, true));
    expect(screen.queryByRole("separator")).toBeNull();
    rerender(chrome(true, true));
    const edge = screen.getByRole("separator", { name: "Resize breakdown" });
    expect(edge.getAttribute("aria-controls")).toBe(screen.getByRole("complementary").id);
    const width = () => document.documentElement.style.getPropertyValue("--breakdown-user");
    expect(width()).toBe("21.5rem");
    fireEvent.doubleClick(edge);
    expect(width()).toBe("");
    expect(window.localStorage.getItem("drifty.dashboard.breakdownWidth")).toBeNull();
  });

  it("keeps both restrained chevron shells in both panel directions", () => {
    const { rerender } = render(
      <BreakdownSidePanel open={false} onToggle={vi.fn()} ariaLabel="Day breakdown" toggleSubject="day breakdown">
        <div>Panel contents</div>
      </BreakdownSidePanel>,
    );

    const expandButton = screen.getByRole("button", { name: "Show day breakdown" });
    expect(
      [...expandButton.querySelectorAll('[data-direction="left"] path')].map((path) => path.getAttribute("d")),
    ).toEqual([
      "M3 4.5 7 8 3 11.5",
      "M8.5 4.5 12.5 8 8.5 11.5",
    ]);

    rerender(
      <BreakdownSidePanel open onToggle={vi.fn()} ariaLabel="Day breakdown" toggleSubject="day breakdown">
        <div>Panel contents</div>
      </BreakdownSidePanel>,
    );

    const collapseButton = screen.getByRole("button", { name: "Collapse day breakdown" });
    expect(
      [...collapseButton.querySelectorAll('[data-direction="right"] path')].map((path) => path.getAttribute("d")),
    ).toEqual([
      "M3 4.5 7 8 3 11.5",
      "M8.5 4.5 12.5 8 8.5 11.5",
    ]);
  });

  it("keeps the shared Breakdown title subtly smaller and softer", () => {
    const styles = readAppStyles();
    const rootRule = cssRule(styles, ":root");
    const iconRule = cssRule(styles, ".week-v2-side__chevron");
    const titleRule = cssRule(styles, ".week-v2-side__title");

    expect(rootRule).toContain("--type-breakdown-title-size: 0.78125rem;");
    expect(rootRule).toContain("--text-breakdown-title: color-mix(in srgb, var(--text) 86%, var(--text-soft));");
    expect(titleRule).toContain("font-size: var(--type-breakdown-title-size);");
    expect(titleRule).toContain("color: var(--text-breakdown-title);");
    expect(titleRule).not.toMatch(/font-size:\s*[\d.]+px/);
    expect(iconRule).toContain("stroke-width: 1.5;");
  });
});
