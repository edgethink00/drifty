// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TeamWeekView } from "./TeamWeekView";
import type { TeamSentWeek } from "./teamConfirmedTime";
import { teamWeekCellKey } from "./teamWeekDraft";
import type { TeamWeekSource } from "./teamWeekSource";
import type { TeamProject } from "./teamTypes";

const TODAY = "2026-01-07";
const MONDAY = "2026-01-05";
const project = (id: string, name: string, status: "active" | "archived" = "active"): TeamProject => ({ id, organization_id: "t", name, description: "", color: "#777777", status, anchors: [], can_manage: true, created_at: "", updated_at: "", billable: id === "site" });
const projects = [project("site", "Client site"), project("app", "Mobile app")];

function source(overrides: Partial<TeamWeekSource> & { sent?: TeamSentWeek | null; recorded?: Record<string, number> } = {}) {
  let sent = overrides.sent ?? null;
  const recorded = overrides.recorded ?? { [teamWeekCellKey("site", MONDAY)]: 5400 };
  const send = vi.fn(async (_week: string, entries: TeamSentWeek["entries"]) => { sent = { submitted_at: new Date().toISOString(), entries }; return sent.submitted_at; });
  const withdraw = vi.fn(async () => { sent = null; });
  const load = vi.fn(async (weekStart: string) => (weekStart === MONDAY
    ? { openDays: [MONDAY, "2026-01-06", TODAY], recorded, unassigned: { [MONDAY]: 1800 }, sent }
    : { openDays: [], recorded: {}, unassigned: {}, sent: null }));
  return { key: "u1/t", load, send, withdraw, submissions: null, ...overrides } as TeamWeekSource & { send: typeof send; withdraw: typeof withdraw };
}

async function open(from: TeamWeekSource) {
  render(<TeamWeekView source={from} projects={projects} today={TODAY} onAddProject={() => undefined} />);
  await act(async () => { await Promise.resolve(); });
}
const cell = (name: RegExp) => screen.getAllByRole("textbox", { name })[0] as HTMLInputElement;
const type = (input: HTMLInputElement, value: string) => { fireEvent.change(input, { target: { value } }); fireEvent.blur(input); };

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe("My time", () => {
  it("sends nothing on opening, then exactly what the table shows", async () => {
    const from = source();
    await open(from);
    expect(cell(/Client site/).value).toBe("1:30");
    expect(from.send).not.toHaveBeenCalled();
    type(cell(/Mobile app/), "45m");
    fireEvent.click(screen.getByRole("button", { name: "Send week" }));
    await waitFor(() => expect(from.send).toHaveBeenCalledTimes(1));
    expect(from.send).toHaveBeenCalledWith(MONDAY, [
      { project_id: "site", activity_date: MONDAY, seconds: 5400 },
      { project_id: "app", activity_date: MONDAY, seconds: 2700 },
    ]);
    await waitFor(() => expect((screen.getByRole("button", { name: "Send changes" }) as HTMLButtonElement).disabled).toBe(true));
  });

  it("sends what the field shows even while the person is still in it", async () => {
    const live = source();
    await open(live);
    fireEvent.change(cell(/Client site/), { target: { value: "2:30" } });
    fireEvent.click(screen.getByRole("button", { name: "Send week" }));
    await waitFor(() => expect(live.send).toHaveBeenCalled());
    const entries = (live.send as unknown as { mock: { calls: [string, readonly { project_id: string; seconds: number }[]][] } }).mock.calls[0]![1];
    expect(entries.find((entry) => entry.project_id === "site")?.seconds).toBe(9000);
  });

  it("holds Send while a field has a wrong value, and puts the earlier time back on leaving or Escape", async () => {
    await open(source());
    const field = cell(/Client site/);
    const earlier = field.value;
    const send = () => screen.getByRole("button", { name: "Send week" }) as HTMLButtonElement;
    fireEvent.change(field, { target: { value: "2" } });
    fireEvent.change(field, { target: { value: "2x" } });
    expect(send().disabled).toBe(true);
    fireEvent.blur(field);
    expect(cell(/Client site/).value).toBe(earlier);
    expect(send().disabled).toBe(false);
    field.focus();
    fireEvent.change(field, { target: { value: "3" } });
    fireEvent.keyDown(field, { key: "Escape" });
    expect(cell(/Client site/).value).toBe(earlier);
  });

  it("adds up billable time apart from the total, following an edit", async () => {
    await open(source());
    type(cell(/Mobile app/), "45m");
    const sum = (name: string) => within(screen.getByRole("rowheader", { name }).closest("tr")!).getAllByRole("cell").slice(-1)[0]?.textContent;
    expect(sum("Billable")).toBe("1:30");
    expect(sum("Total")).toBe("2:15");
    type(cell(/Client site/), "2");
    expect(sum("Billable")).toBe("2:00");
  });

  it("shows time outside projects to the person and never sends it", async () => {
    const from = source({ recorded: {} });
    await open(from);
    expect(screen.getByText("Not in a project")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Send week" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("keeps a wrong entry out, and unsent changes across reopening", async () => {
    await open(source());
    type(cell(/Client site/), "lots");
    expect(cell(/Client site/).value).toBe("1:30");
    type(cell(/Client site/), "2");
    cleanup();
    await open(source());
    expect(cell(/Client site/).value).toBe("2:00");
  });

  it("closes days that have not come, and refuses a day over 24 hours", async () => {
    await open(source());
    expect(screen.getAllByRole("textbox").filter((input) => (input as HTMLInputElement).disabled)).toHaveLength(8);
    type(cell(/Client site/), "20");
    type(cell(/Mobile app/), "5");
    expect(screen.getByRole("alert").textContent).toContain("24 hours");
    expect((screen.getByRole("button", { name: "Send week" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("starts from the sent week and adds newer records only when asked", async () => {
    const from = source({ sent: { submitted_at: new Date().toISOString(), entries: [{ project_id: "site", activity_date: MONDAY, seconds: 3600 }] } });
    await open(from);
    expect(cell(/Client site/).value).toBe("1:00");
    fireEvent.click(screen.getByRole("button", { name: "Add it" }));
    expect(cell(/Client site/).value).toBe("1:30");
    expect(from.send).not.toHaveBeenCalled();
  });

  it("takes a week back and keeps its hours on the page", async () => {
    const from = source({ sent: { submitted_at: new Date().toISOString(), entries: [{ project_id: "app", activity_date: MONDAY, seconds: 3600 }] } });
    await open(from);
    fireEvent.click(screen.getByRole("button", { name: "Take back" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Send week" })).toBeTruthy());
    expect(from.withdraw).toHaveBeenCalledWith(MONDAY);
    expect(cell(/Mobile app/).value).toBe("1:00");
    expect(cell(/Client site/).value).toBe("");
  });

  it("says a failed send plainly and keeps the hours", async () => {
    await open(source({ send: vi.fn(async () => { throw new Error("offline"); }) }));
    fireEvent.click(screen.getByRole("button", { name: "Send week" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Couldn’t send");
    expect(cell(/Client site/).value).toBe("1:30");
  });

  it("lists who has sent for a seat that sees people", async () => {
    await open(source({ submissions: async () => [
      { member_key: "a", display_name: "Alex Kim", is_self: true, submitted_at: null },
      { member_key: "b", display_name: "Bo Lee", is_self: false, submitted_at: new Date().toISOString() },
    ] }));
    const list = await screen.findByRole("list");
    expect(within(list).getByText("Not sent yet")).toBeTruthy();
    expect(screen.getByText("1 of 2 sent")).toBeTruthy();
  });
});
