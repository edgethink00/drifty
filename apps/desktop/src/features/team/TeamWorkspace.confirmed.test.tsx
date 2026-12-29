// @vitest-environment jsdom
import { useState } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LocalizationTestProvider } from "../localization/LocalizationContext";
import { TeamWorkspace } from "./TeamWorkspace";
import { useTeamPreviewController } from "./teamPreview";
import { buildTeamPreviewFixture, type TeamPreviewScenario } from "./teamPreviewScenarios";
import type { TeamProjectsSubView } from "./useTeamProjects";

function Harness({ scenario }: { readonly scenario: Partial<TeamPreviewScenario> }) {
  const [preview] = useState(() => buildTeamPreviewFixture({ scenario: { scale: "team", scope: "focus_blocks", viewer: "owner", policy: "managed", ...scenario }, today: "2026-10-16", nowMs: Date.parse("2026-10-16T05:10:00Z"), nowMinuteOfDay: 850 }));
  const controller = useTeamPreviewController(preview);
  const [view, setView] = useState<TeamProjectsSubView>("dashboards");
  return <LocalizationTestProvider language="en"><TeamWorkspace controller={controller} previewFixture={preview} isSupabaseEnabled={false} hasRequiredAccountAuth={false} isSignedIn={false} user={null} startOfDayMinutes={0} subView={view} onSubViewChange={setView} onSignIn={vi.fn()} onCopyInvite={vi.fn()} onAcceptPendingInvite={vi.fn()} /></LocalizationTestProvider>;
}
const settle = () => act(async () => { for (let step = 0; step < 5; step += 1) await Promise.resolve(); });

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-10-16T05:10:00Z")); });
afterEach(() => { cleanup(); vi.useRealTimers(); window.localStorage.clear(); });

describe("a team whose people confirm first (2026-12-28)", () => {
  it("opens My time as a tab, and says who has sent in the admin's Overview", async () => {
    render(<Harness scenario={{ confirmed: true }} />);
    fireEvent.click(screen.getByRole("tab", { name: "My time" }));
    await settle();
    expect(screen.getByRole("button", { name: /^Send .*Oct/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Overview" }));
    await settle();
    expect(screen.getByText(/\d+ of \d+ sent/)).toBeTruthy();
    expect(screen.getAllByText("Not sent yet").length).toBeGreaterThan(0);
  });

  it("shows a member no one else's status", async () => {
    render(<Harness scenario={{ confirmed: true, viewer: "member" }} />);
    fireEvent.click(screen.getByRole("tab", { name: "My time" }));
    await settle();
    expect(screen.getByRole("button", { name: /^Send .*Oct/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Overview" }));
    await settle();
    expect(screen.queryByText(/\d+ of \d+ sent/)).toBeNull();
  });

  it("has no hours, pausing rule or automatic levels in its settings", () => {
    render(<Harness scenario={{ confirmed: true }} />);
    fireEvent.click(screen.getByRole("tab", { name: "Settings" }));
    expect(screen.queryByRole("tab", { name: "Hours" })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Sharing" }));
    expect((screen.getByRole("radio", { name: /Each person’s hours/ }) as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByText("People confirm before sending")).toBeNull();
  });

  it("moves an automatic team only after a confirmation", async () => {
    render(<Harness scenario={{}} />);
    expect(screen.queryByRole("tab", { name: "My time" })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Settings" }));
    fireEvent.click(screen.getByRole("tab", { name: "Sharing" }));
    fireEvent.click(screen.getByRole("button", { name: "Switch" }));
    expect(screen.queryByRole("tab", { name: "My time" })).toBeNull();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /^Switch/ }));
    await settle();
    expect(screen.getByRole("tab", { name: "My time" })).toBeTruthy();
  });
});
