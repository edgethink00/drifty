// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ENGLISH_TRANSLATIONS, type TranslationKey } from "../features/localization/translations";
import { SidebarNavigation } from "./SidebarNavigation";

const t = ((key: TranslationKey) => ENGLISH_TRANSLATIONS[key] ?? key) as Parameters<typeof SidebarNavigation>[0]["t"];

function renderNavigation(isCollapsed: boolean, canRequestTeamsBeta = false) {
  return render(
    <SidebarNavigation
      activeTab="classification"
      canOpenAgentsBeta={false}
      canOpenProfileBeta={false}
      canOpenTeamsBeta={false}
      canRequestTeamsBeta={canRequestTeamsBeta}
      isCollapsed={isCollapsed}
      projectClassificationFeatureEnabled
      socialSection="leaderboard"
      teamReviewVariant="leaderboard-first"
      t={t}
      onNavigate={vi.fn()}
    />,
  );
}

describe("SidebarNavigation rail names", () => {
  afterEach(cleanup);

  it("uses the full names in the open sidebar", () => {
    renderNavigation(false);
    expect(screen.getByRole("button", { name: "Classification" }).textContent).toContain("Classification");
    expect(screen.getByRole("button", { name: "Leaderboard" }).getAttribute("aria-label")).toBeNull();
  });

  it("shows the short rail names under the collapsed icons and still announces the full names", () => {
    renderNavigation(true);
    const classification = screen.getByRole("button", { name: "Classification" });
    expect(classification.querySelector(":scope > span:not(.nav-item__hover-label)")?.textContent).toBe("Classify");
    expect(classification.getAttribute("aria-current")).toBe("page");
    const leaderboard = screen.getByRole("button", { name: "Leaderboard" });
    expect(leaderboard.querySelector(":scope > span:not(.nav-item__hover-label)")?.textContent).toBe("Ranks");
    // A name that already fits keeps its own text and needs no override.
    const projects = screen.getByRole("button", { name: "Projects" });
    expect(projects.getAttribute("aria-label")).toBeNull();
  });

  it("lists Teams as one plain item while it is by request, and not at all without it", () => {
    renderNavigation(false, true);
    expect(screen.getByRole("button", { name: "Teams" }).textContent).toBe("Teams");
    cleanup();
    renderNavigation(false);
    expect(screen.queryByRole("button", { name: "Teams" })).toBeNull();
  });
});
