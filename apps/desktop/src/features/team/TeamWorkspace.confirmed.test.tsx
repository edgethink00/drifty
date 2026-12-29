// @vitest-environment jsdom
import { useState } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LocalizationTestProvider } from "../localization/LocalizationContext";
import { TeamWorkspace } from "./TeamWorkspace";
import { useTeamPreviewController } from "./teamPreview";
import { buildTeamPreviewFixture, type TeamPreviewScenario } from "./teamPreviewScenarios";
import type { TeamView } from "./useTeamNavigation";
import type { TeamProjectsSubView } from "./useTeamProjects";

function Harness({ scenario, page }: { readonly scenario: Partial<TeamPreviewScenario>; /** Opens as a page of the sidebar, without the tab strip. */ readonly page?: TeamView }) {
  const [preview] = useState(() => buildTeamPreviewFixture({ scenario: { scale: "team", scope: "focus_blocks", viewer: "owner", policy: "managed", ...scenario }, today: "2026-10-16", nowMs: Date.parse("2026-10-16T05:10:00Z"), nowMinuteOfDay: 850 }));
  const controller = useTeamPreviewController(preview);
  const [view, setView] = useState<TeamProjectsSubView>("dashboards");
  const [navigation] = useState(() => (page ? { initialView: page, request: null, onRequestHandled: vi.fn(), onViewShown: vi.fn() } : undefined));
  return <LocalizationTestProvider language="en"><TeamWorkspace controller={controller} previewFixture={preview} isSupabaseEnabled={false} hasRequiredAccountAuth={false} isSignedIn={false} user={null} startOfDayMinutes={0} subView={view} onSubViewChange={setView} onSignIn={vi.fn()} onCopyInvite={vi.fn()} onAcceptPendingInvite={vi.fn()} navigation={navigation} /></LocalizationTestProvider>;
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

  it("keeps the period beside the title on every page of its own", async () => {
    render(<Harness scenario={{ confirmed: true }} page="dashboards" />);
    await settle();
    const head = () => within(document.querySelector<HTMLElement>(".team-page-head")!);
    expect(head().getByRole("heading", { level: 1, name: "Overview" })).toBeTruthy();
    expect(head().getByRole("radio", { name: "Week" })).toBeTruthy();
    fireEvent.click(document.querySelector<HTMLElement>(".team-tile")!);
    await settle();
    expect(head().getByRole("radio", { name: "Week" })).toBeTruthy();
    expect(document.querySelectorAll(".day-nav")).toHaveLength(1);
    cleanup();
    render(<Harness scenario={{ confirmed: true }} page="week" />);
    await settle();
    expect(document.querySelectorAll(".day-nav")).toHaveLength(1);
    expect(document.querySelector(".team-page-head .day-nav")).toBeTruthy();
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

  it("marks who has not sent instead of a zero or a drop, in a company's team too", async () => {
    const { container } = render(<Harness scenario={{ confirmed: true, scale: "company", viewer: "manager" }} />);
    await settle();
    expect(screen.getByText(/^\d+ of \d+ sent$/)).toBeTruthy();
    expect(screen.queryByText(/below last time/)).toBeNull();
    const figures = [...container.querySelectorAll(".team-tile__figure")].map((figure) => figure.textContent);
    expect(figures).toContain("Not sent yet");
    expect(figures).not.toContain("0m");
  });

  it("splits and narrows the Overview from its two select boxes, the filter's list opening on hover", async () => {
    render(<Harness scenario={{ confirmed: true }} page="dashboards" />);
    await settle();
    const total = () => document.querySelector(".team-picks__sum strong")!.textContent;
    const whole = total();
    fireEvent.click(screen.getByRole("button", { name: "By project" }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "By person" }));
    expect(screen.getByRole("button", { name: "By person" })).toBeTruthy();
    expect(total()).toBe(whole);
    const cards = document.querySelectorAll(".team-tile").length;
    fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    fireEvent.pointerMove(screen.getByRole("menuitem", { name: "Person" }), { clientX: 40, clientY: 40 });
    const list = screen.getByRole("menu", { name: "Person" });
    expect(screen.getByRole("menu", { name: "Filter" })).toBeTruthy();
    fireEvent.click(within(list).getAllByRole("menuitemcheckbox")[0]!);
    expect(document.querySelectorAll(".team-tile")).toHaveLength(1);
    expect(screen.queryByText(/\d+ of \d+ sent/)).toBeNull();
    fireEvent.keyDown(list, { key: "Escape" });
    expect(screen.queryByRole("menu", { name: "Person" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Clear Person" }));
    expect(document.querySelectorAll(".team-tile")).toHaveLength(cards);
    expect(total()).toBe(whole);
  });

  it("splits a company by team, never by person across teams", async () => {
    render(<Harness scenario={{ confirmed: true, scale: "company" }} page="dashboards" />);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "By project" }));
    expect(screen.getByRole("menuitemradio", { name: "By team" })).toBeTruthy();
    expect(screen.queryByRole("menuitemradio", { name: "By person" })).toBeNull();
  });

  it("says time arrives when people send it, before there is any", async () => {
    render(<Harness scenario={{ confirmed: true, scale: "unstarted" }} />);
    await settle();
    expect(screen.getByText("Make one, and people can send their time by project.")).toBeTruthy();
    cleanup();
    render(<Harness scenario={{ confirmed: true, scale: "fresh" }} />);
    await settle();
    expect(screen.getByText("Nothing arrives until each person confirms and sends their week.")).toBeTruthy();
  });

  it("starts someone with no team at making one", async () => {
    render(<Harness scenario={{ confirmed: true, scale: "none" }} />);
    expect(screen.queryByRole("tab", { name: "My time" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Only the time each person checks and sends" })).toBeTruthy();
    expect(screen.getByText(/Apps, sites and window titles are never sent to it\./)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Join with code" }));
    expect(screen.getByRole("textbox", { name: "Team invite code or link" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close add-team dialog" }));
    fireEvent.click(screen.getByRole("button", { name: "Create a team" }));
    expect(screen.getByRole("textbox", { name: "Team name" })).toBeTruthy();
  });
});
