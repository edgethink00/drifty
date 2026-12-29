// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { TeamNavigation } from "../features/team/useTeamNavigation";
import { TeamSidebarSection } from "./TeamSidebarSection";

const t = ((key: string) => key) as never;
function navigation(overrides: Partial<TeamNavigation> = {}): TeamNavigation {
  const teams = [{ id: "a", name: "Studio Haneul" }, { id: "b", name: "Harbor" }];
  return { teams, current: teams[0]!, noTeam: false, view: "dashboards", tabs: [{ id: "week", label: "My time" }, { id: "dashboards", label: "Overview" }, { id: "settings", label: "Settings" }], open: vi.fn(), chooseTeam: vi.fn(), ...overrides };
}
afterEach(cleanup);

describe("the team in the sidebar", () => {
  it("lists the team's pages under its name, leaving My time to the person's own part", () => {
    const team = navigation();
    render(<TeamSidebarSection team={team} active collapsed={false} t={t} />);
    const list = within(screen.getByRole("navigation", { name: "Studio Haneul" }));
    expect(list.queryByRole("button", { name: "My time" })).toBeNull();
    fireEvent.click(list.getByRole("button", { name: "Overview" }));
    expect(team.open).toHaveBeenCalledWith("dashboards");
  });

  it("switches teams from the name, by keyboard too", () => {
    const team = navigation();
    render(<TeamSidebarSection team={team} active collapsed={false} t={t} />);
    const trigger = screen.getByRole("button", { name: "team.confirmed.nav.switch" });
    fireEvent.click(trigger);
    expect(document.activeElement?.textContent).toContain("Studio Haneul");
    fireEvent.keyDown(screen.getByRole("menu"), { key: "ArrowDown" });
    expect(document.activeElement?.textContent).toContain("Harbor");
    fireEvent.click(document.activeElement!);
    expect(team.chooseTeam).toHaveBeenCalledWith("b");
    fireEvent.click(trigger);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("offers only making a team to someone without one", () => {
    const team = navigation({ teams: [], current: null, noTeam: true, tabs: [], view: null });
    render(<TeamSidebarSection team={team} active={false} collapsed={false} t={t} />);
    expect(screen.getAllByRole("button")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /team.onboarding.create/ }));
    expect(team.open).toHaveBeenCalledWith(null);
  });
});
