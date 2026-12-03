// @vitest-environment jsdom
import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LocalizationTestProvider } from "../localization/LocalizationContext";
import { TeamWorkspace } from "./TeamWorkspace";
import { useTeamPreviewController } from "./teamPreview";
import { buildTeamPreviewFixture, type TeamPreviewScale } from "./teamPreviewScenarios";
import type { TeamSharingScope } from "./teamSharingScope";
import type { TeamProjectsSubView } from "./useTeamProjects";

const fixture = (scale: TeamPreviewScale, scope: TeamSharingScope) => buildTeamPreviewFixture({
  scenario: { scale, scope, viewer: "owner", policy: "managed" },
  today: "2026-10-17",
  nowMs: Date.parse("2026-10-17T05:10:00Z"),
  nowMinuteOfDay: 850,
});

function Harness({ scale, scope }: { readonly scale: TeamPreviewScale; readonly scope: TeamSharingScope }) {
  const [preview] = useState(() => fixture(scale, scope));
  const controller = useTeamPreviewController(preview);
  const [view, setView] = useState<TeamProjectsSubView>("dashboards");
  return <LocalizationTestProvider language="en"><TeamWorkspace controller={controller} previewFixture={preview} isSupabaseEnabled={false} hasRequiredAccountAuth={false} isSignedIn={false} user={null} startOfDayMinutes={0} subView={view} onSubViewChange={setView} onSignIn={vi.fn()} onCopyInvite={vi.fn()} onAcceptPendingInvite={vi.fn()} /></LocalizationTestProvider>;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-17T05:10:00Z"));
});
afterEach(() => { vi.useRealTimers(); window.localStorage.clear(); });

const projectPanel = () => screen.getByRole("region", { name: "What the team worked on" });

describe("Overview without project time (owner decision 2026-12-03)", () => {
  it("says a team with no project has none yet, keeps shared focus beside it, and opens the first project", () => {
    render(<Harness scale="unstarted" scope="focus_blocks" />);
    expect(within(projectPanel()).getByText("No team projects yet")).toBeTruthy();
    expect(screen.queryByText("No project activity in this range yet.")).toBeNull();
    expect(screen.getByRole("region", { name: "Team focus by day" })).toBeTruthy();
    fireEvent.click(within(projectPanel()).getByRole("button", { name: "New project" }));
    expect(screen.getByRole("tab", { name: "Projects" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("keeps the zero headline but leaves out each person's zero when only project time is shared", () => {
    const { container } = render(<Harness scale="unstarted" scope="projects" />);
    expect(within(projectPanel()).getByText("No team projects yet")).toBeTruthy();
    expect(screen.getByText(/Team project time/)).toBeTruthy();
    expect(container.querySelectorAll(".team-tile__figure")).toHaveLength(0);
  });

  it("says a period has no project time when projects exist but none of the time is in one", () => {
    render(<Harness scale="quiet" scope="focus_blocks" />);
    expect(within(projectPanel()).getByText("No project time in this period")).toBeTruthy();
    fireEvent.click(within(projectPanel()).getByRole("button", { name: "View projects" }));
    expect(screen.getByRole("tab", { name: "Projects" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps a period's measured zero, for each person too, when the team has projects and shares only project time", () => {
    const { container } = render(<Harness scale="quiet" scope="projects" />);
    expect(within(projectPanel()).getByText("No project time in this period")).toBeTruthy();
    expect(screen.getByText(/Team project time/)).toBeTruthy();
    expect(container.querySelectorAll(".team-tile__figure").length).toBeGreaterThan(0);
  });

  it("keeps the project panels for a team with project time", () => {
    render(<Harness scale="trio" scope="focus_blocks" />);
    expect(screen.queryByText("No team projects yet")).toBeNull();
    expect(screen.queryByText("No project time in this period")).toBeNull();
    expect(screen.getByRole("region", { name: "Project time by day" })).toBeTruthy();
  });
});

