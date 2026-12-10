// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentsDaySource } from "./agentsPageModel";
import { LocalizationTestProvider, type DisplayLanguage } from "../localization/LocalizationContext";
import { useAgentsData } from "./useAgentsData";
import { AgentsPage } from "./AgentsPage";

vi.mock("./useAgentsData", () => ({
  useAgentsData: vi.fn(),
}));

/** Two sessions at once in "app" from 1:00, then one in "notes"; one commit in each repository. */
const source: AgentsDaySource = {
  day: "2026-08-28",
  attention: [],
  turns: [
    [60, 90, "codex", "app", "model-a", 0, "s1"],
    [95, 120, "codex", "app", "model-a", 0, "s1"],
    [70, 110, "claude_code", "app", "model-b", 0, "s2"],
    [300, 330, "codex", "notes", "model-a", 0, "s3"],
  ],
  commits: [[100, 12, 3, 2, "abc123", "app"], [320, 4, 0, 1, "def456", "notes"]],
};

const emptyDay = (day: string): AgentsDaySource => ({ day, attention: [], turns: [], commits: [] });

function renderAgentsPage(overrides: Partial<Parameters<typeof AgentsPage>[0]> = {}, language: DisplayLanguage = "en") {
  const props: Parameters<typeof AgentsPage>[0] = {
    onSelectDay: vi.fn(),
    selectedDay: "2026-08-28",
    startOfDayMinutes: 0,
    startOfWeek: "monday",
    todayDay: "2026-08-28",
    ...overrides,
  };
  const view = render(
    <LocalizationTestProvider language={language}>
      <AgentsPage {...props} />
    </LocalizationTestProvider>,
  );
  return { props, ...view };
}

function mockDays(days: readonly AgentsDaySource[], state: Partial<ReturnType<typeof useAgentsData>> = {}) {
  // Like the real hook, answer only the requested range.
  vi.mocked(useAgentsData).mockImplementation((startDay, endDay) => ({
    days: days.filter((entry) => entry.day >= startDay && entry.day <= endDay),
    loading: false,
    error: false,
    live: true,
    ...state,
  }));
}

describe("AgentsPage", () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockDays([source]);
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("navigates Day and Week ranges with the shared date navigator", () => {
    const { props } = renderAgentsPage();

    expect(screen.getByRole("button", { name: "Show next agents day" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Show previous agents day" }));
    expect(props.onSelectDay).toHaveBeenCalledWith("2026-08-27");

    fireEvent.click(screen.getByRole("button", { name: "Week" }));
    expect(screen.getByText("Aug 24–30")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show previous agents week" }));
    expect(props.onSelectDay).toHaveBeenCalledWith("2026-08-21");
  });

  it("leads with the time at least one agent was working, counting parallel agents once", () => {
    renderAgentsPage();

    // 1:00–2:00 with overlap, then 5:00–5:30: 90 working minutes, not the 125 agent minutes.
    expect(screen.getByRole("heading", { name: "Agents worked 1h 30m" })).toBeTruthy();
  });

  it("reads the headline in Korean word order", () => {
    renderAgentsPage({}, "ko");

    expect(screen.getByRole("heading", { name: "에이전트가 1시간 30분 일했습니다" }).textContent).toBe("에이전트가1시간 30분일했습니다");
  });

  it("draws parallel runs in lanes and regroups them by repository", () => {
    renderAgentsPage();

    const day = screen.getByRole("region", { name: "Agent runs side by side" });
    expect(day.querySelectorAll(".agents-view__col")).toHaveLength(2);
    expect(within(day).getAllByRole("button", { name: /^Codex, app,/ })).toHaveLength(1);
    expect(within(day).getByRole("button", { name: /^Claude Code, app,/ })).toBeTruthy();

    fireEvent.click(within(day).getByRole("button", { name: "Repository" }));
    const heads = [...day.querySelectorAll(".agents-view__col-head")].map((head) => head.textContent);
    // app: Codex 30m + 25m of work (the 5m pause is waiting) and Claude Code 40m.
    expect(heads).toEqual(["app1h 35m · Commits 1", "notes30m · Commits 1"]);
  });

  it("keeps the whole day scrollable and opens at the first run", () => {
    mockDays([{ day: "2026-08-28", attention: [], turns: [[540, 600, "codex", "app", "model-a", 0, "s1"]], commits: [] }]);
    renderAgentsPage();

    const day = screen.getByRole("region", { name: "Agent runs side by side" });
    // The run ends at 10:00; the hours after it stay on the chart.
    expect(day.querySelectorAll(".agents-view__hour")).toHaveLength(24);
    expect(day.querySelector(".agents-view__scroller")!.scrollTop).toBeGreaterThan(0);
  });

  it("opens a run in the Breakdown and clears it with Escape", () => {
    renderAgentsPage();

    const run = screen.getByRole("button", { name: /^Codex, notes,/ });
    fireEvent.click(run);
    expect(run.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("This run")).toBeTruthy();
    expect(screen.getByText("1 prompts")).toBeTruthy();

    fireEvent.keyDown(run, { key: "Escape" });
    expect(screen.queryByText("This run")).toBeNull();
  });

  it("totals the day in the Breakdown from the agent logs alone", () => {
    renderAgentsPage();

    expect(screen.getByText("Time agents were open")).toBeTruthy();
    expect(screen.getByText("Agent time by tool")).toBeTruthy();
    expect(screen.getByText("Agent time by repository")).toBeTruthy();
    expect(screen.getByText("×1.4 average")).toBeTruthy();
    expect(screen.getByText("in 2 repositories")).toBeTruthy();
  });

  it("pins a week half hour, then opens the day at that run", () => {
    const week = ["2026-08-24", "2026-08-25", "2026-08-26", "2026-08-27"].map(emptyDay);
    mockDays([...week, source, emptyDay("2026-08-29"), emptyDay("2026-08-30")]);
    const { props } = renderAgentsPage({ todayDay: "2026-08-30" });

    fireEvent.click(screen.getByRole("button", { name: "Week" }));
    const chart = screen.getByRole("region", { name: "Agent work by half hour" });
    const cell = within(chart).getByRole("button", { name: /Fri 28 1:00\s?AM–1:30\s?AM · Up to 2 at once/ });
    fireEvent.click(cell);
    expect(cell.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Open this day" })).toBeTruthy();

    fireEvent.click(screen.getAllByRole("button", { name: /app/ }).find((button) => button.classList.contains("agents-view__rows-row"))!);
    expect(props.onSelectDay).toHaveBeenCalledWith("2026-08-28");
    expect(screen.getByRole("region", { name: "Agent runs side by side" })).toBeTruthy();
    expect(screen.getByText("This run")).toBeTruthy();
  });

  it("shows a hover card only for half hours with runs", () => {
    const week = ["2026-08-24", "2026-08-25", "2026-08-26", "2026-08-27"].map(emptyDay);
    mockDays([...week, source, emptyDay("2026-08-29"), emptyDay("2026-08-30")]);
    renderAgentsPage({ todayDay: "2026-08-30" });

    fireEvent.click(screen.getByRole("button", { name: "Week" }));
    const chart = screen.getByRole("region", { name: "Agent work by half hour" });
    fireEvent.pointerEnter(within(chart).getByRole("button", { name: /Mon 24 1:00\s?AM–1:30\s?AM/ }));
    expect(screen.queryByRole("tooltip")).toBeNull();

    fireEvent.pointerEnter(within(chart).getByRole("button", { name: /Fri 28 1:00\s?AM–1:30\s?AM/ }));
    expect(screen.getByRole("tooltip").textContent).toContain("Fri 28");
  });

  it("colours the week by repository by default, with no colourless view", () => {
    mockDays([emptyDay("2026-08-24"), emptyDay("2026-08-25"), emptyDay("2026-08-26"), emptyDay("2026-08-27"), source, emptyDay("2026-08-29"), emptyDay("2026-08-30")]);
    renderAgentsPage({ todayDay: "2026-08-30" });

    fireEvent.click(screen.getByRole("button", { name: "Week" }));
    const colors = screen.getByRole("group", { name: "Colour by" });
    // Repository first and on by default; a colourless "All" view would show the same heights.
    expect(within(colors).getAllByRole("button").map((button) => button.textContent)).toEqual(["Repository", "Tool"]);
    expect(within(colors).getByRole("button", { name: "Repository" }).getAttribute("aria-pressed")).toBe("true");
    const chart = screen.getByRole("region", { name: "Agent work by half hour" });
    expect(chart.textContent).toContain("app");
    expect(chart.textContent).toContain("notes");
    expect(chart.textContent).toContain("Height = agents working on average");
  });

  it("opens a day from its row in the week", () => {
    mockDays([emptyDay("2026-08-24"), emptyDay("2026-08-25"), emptyDay("2026-08-26"), emptyDay("2026-08-27"), source, emptyDay("2026-08-29"), emptyDay("2026-08-30")]);
    const { props } = renderAgentsPage({ todayDay: "2026-08-30" });

    fireEvent.click(screen.getByRole("button", { name: "Week" }));
    fireEvent.click(screen.getByRole("button", { name: "Open Fri 28" }));
    expect(props.onSelectDay).toHaveBeenCalledWith("2026-08-28");
  });

  it("explains what it reads and offers SSH when a day has no runs", () => {
    mockDays([emptyDay("2026-08-28")]);
    renderAgentsPage();

    expect(screen.getByRole("heading", { name: "No agent runs" })).toBeTruthy();
    expect(screen.getByText("No agent runs on this day")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Connect an SSH server" }));
    expect(screen.getByRole("dialog", { name: "SSH sources" })).toBeTruthy();
  });

  it("keeps the SSH sync state audible from the Breakdown", () => {
    renderAgentsPage({
      sshSyncStatus: {
        autoSyncEnabled: true,
        sourceCount: 2,
        sourceHosts: ["lab-host", "10.0.0.8"],
        activeHosts: ["10.0.0.8"],
        syncing: true,
        revision: 0,
        lastSuccessAt: "2026-08-28T12:00:00.000Z",
        lastErrorHost: null,
        lastError: null,
      },
    }, "ko");

    expect(screen.getByRole("button", { name: "SSH 소스 관리" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("10.0.0.8에서");
  });

  it("does not label the loading state as sample data", () => {
    mockDays([emptyDay("2026-08-28")], { loading: true, live: false });
    renderAgentsPage();

    const heading = screen.getByRole("heading", { name: "Loading agent runs" });
    expect(heading.querySelector(".loading-skeleton-line--metric")).toBeTruthy();
    expect(screen.queryByText(/sample/i)).toBeNull();
    expect(document.querySelector(".page--agents")?.getAttribute("aria-busy")).toBe("true");
  });

  it("offers a retry when the tracker cannot be read", () => {
    mockDays([emptyDay("2026-08-28")], { error: true, live: false });
    renderAgentsPage();

    expect(screen.getByRole("alert").textContent).toContain("Couldn’t load agent activity");
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });
});

