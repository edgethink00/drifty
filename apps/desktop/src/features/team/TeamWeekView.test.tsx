// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TeamWeekView } from "./TeamWeekView";
import type { TeamSentWeek } from "./teamConfirmedTime";
import { recordedCells, unassignedByDay, type TeamWeekActivity } from "./teamWeekActivities";
import type { TeamWeekSource } from "./teamWeekSource";
import type { TeamProject } from "./teamTypes";

const TODAY = "2026-01-07";
const MONDAY = "2026-01-05";
const project = (id: string, name: string, status: "active" | "archived" = "active"): TeamProject => ({ id, organization_id: "t", name, description: "", color: "#777777", status, anchors: [], can_manage: true, created_at: "", updated_at: "", billable: id === "site" });
const projects = [project("site", "Client site"), project("app", "Mobile app")];

const item = (id: string, seconds: number, title: string, projectId: string | null): TeamWeekActivity => ({ id, segmentId: id, day: MONDAY, seconds, title, projectId, source: { key: "editor", label: "Editor", appName: "Editor", bundleId: null, domain: null } });
const WORK = [item("1", 5400, "Landing copy", "site"), item("2", 1800, "Loose notes", null)];

function source(overrides: Partial<TeamWeekSource> & { sent?: TeamSentWeek | null; activities?: readonly TeamWeekActivity[] } = {}) {
  let sent = overrides.sent ?? null;
  let activities = overrides.activities ?? WORK;
  const assign = vi.fn(async (ids: readonly string[], projectId: string | null) => {
    const previous = activities.filter((one) => ids.includes(one.id)).map((one) => ({ segmentId: one.id, projectId: one.projectId }));
    activities = activities.map((one) => (ids.includes(one.id) ? { ...one, projectId } : one));
    return { assignedAt: "2026-01-07T00:00:00Z", previous } as never;
  });
  const undoAssign = vi.fn(async (undo: { readonly previous: readonly unknown[] }) => {
    const previous = undo.previous as readonly { segmentId: string; projectId: string | null }[];
    activities = activities.map((one) => { const was = previous.find((row) => row.segmentId === one.id); return was ? { ...one, projectId: was.projectId } : one; });
  });
  const send = vi.fn(async (_week: string, entries: TeamSentWeek["entries"]) => { sent = { submitted_at: new Date().toISOString(), entries }; return sent.submitted_at; });
  const withdraw = vi.fn(async () => { sent = null; });
  const load = vi.fn(async (weekStart: string) => (weekStart === MONDAY
    ? { openDays: [MONDAY, "2026-01-06", TODAY], activities, recorded: recordedCells(activities), unassigned: unassignedByDay(activities), sent }
    : { openDays: [], activities: [], recorded: {}, unassigned: {}, sent: null }));
  return { key: "u1/t", load, send, withdraw, assign, undoAssign, ownSentAt: async () => null, submissions: null, ...overrides } as unknown as TeamWeekSource & { send: typeof send; withdraw: typeof withdraw; assign: typeof assign; undoAssign: typeof undoAssign };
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
    fireEvent.click(screen.getByRole("button", { name: /^Send .*Jan/ }));
    await waitFor(() => expect(from.send).toHaveBeenCalledTimes(1));
    expect(from.send).toHaveBeenCalledWith(MONDAY, [
      { project_id: "site", activity_date: MONDAY, seconds: 5400 },
      { project_id: "app", activity_date: MONDAY, seconds: 2700 },
    ]);
    await waitFor(() => expect(screen.getByRole("button", { name: "Take back" })).toBeTruthy());
    expect(screen.queryByRole("button", { name: /^Send/ })).toBeNull();
  });

  it("sends what the field shows even while the person is still in it", async () => {
    const live = source();
    await open(live);
    fireEvent.change(cell(/Client site/), { target: { value: "2:30" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send .*Jan/ }));
    await waitFor(() => expect(live.send).toHaveBeenCalled());
    const entries = (live.send as unknown as { mock: { calls: [string, readonly { project_id: string; seconds: number }[]][] } }).mock.calls[0]![1];
    expect(entries.find((entry) => entry.project_id === "site")?.seconds).toBe(9000);
  });

  it("holds Send while a field has a wrong value, and puts the earlier time back on leaving or Escape", async () => {
    await open(source());
    const field = cell(/Client site/);
    const earlier = field.value;
    const send = () => screen.getByRole("button", { name: /^Send .*Jan/ }) as HTMLButtonElement;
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
    expect(sum("To send")).toBe("2:15");
    type(cell(/Client site/), "2");
    expect(sum("Billable")).toBe("2:00");
  });

  it("shows time outside projects to the person and never sends it", async () => {
    const from = source({ activities: [WORK[1]!] });
    await open(from);
    expect(screen.getByText("Not in a project")).toBeTruthy();
    expect((screen.getByRole("button", { name: /^Send .*Jan/ }) as HTMLButtonElement).disabled).toBe(true);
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
    expect((screen.getByRole("button", { name: /^Send .*Jan/ }) as HTMLButtonElement).disabled).toBe(true);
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
    await waitFor(() => expect(screen.getByRole("button", { name: /^Send .*Jan/ })).toBeTruthy());
    expect(from.withdraw).toHaveBeenCalledWith(MONDAY);
    expect(cell(/Mobile app/).value).toBe("1:00");
    expect(cell(/Client site/).value).toBe("");
  });

  it("says a failed send plainly and keeps the hours", async () => {
    await open(source({ send: vi.fn(async () => { throw new Error("offline"); }) }));
    fireEvent.click(screen.getByRole("button", { name: /^Send .*Jan/ }));
    expect((await screen.findByRole("alert")).textContent).toContain("Couldn’t send");
    expect(cell(/Client site/).value).toBe("1:30");
  });

  it("puts loose time in a project on the person's own computer, moves the hours, and undoes it", async () => {
    const from = source();
    await open(from);
    fireEvent.click(screen.getByRole("button", { name: /Loose notes, project/ }));
    expect(from.assign).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitemradio", { name: /Client site/ }));
    await waitFor(() => expect(cell(/Client site/).value).toBe("2:00"));
    expect(from.assign).toHaveBeenCalledWith(["2"], "site");
    expect(from.send).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(cell(/Client site/).value).toBe("1:30"));
  });

  it("adds a move to hours the person typed instead of replacing them", async () => {
    await open(source());
    type(cell(/Client site/), "3");
    fireEvent.click(screen.getByRole("button", { name: /Loose notes, project/ }));
    fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitemradio", { name: /Client site/ }));
    await waitFor(() => expect(cell(/Client site/).value).toBe("3:30"));
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(cell(/Client site/).value).toBe("3:00"));
  });

  it("changes nothing when a project could not be saved", async () => {
    await open(source({ assign: vi.fn(async () => { throw new Error("busy"); }) }));
    fireEvent.click(screen.getByRole("button", { name: /Loose notes, project/ }));
    fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitemradio", { name: /Client site/ }));
    expect((await screen.findByRole("alert")).textContent).toContain("Nothing changed");
    expect(cell(/Client site/).value).toBe("1:30");
  });

  it("shows what a cell is made of when it is opened", async () => {
    await open(source());
    fireEvent.focus(cell(/Client site/));
    expect(await screen.findByText("Landing copy")).toBeTruthy();
  });
});
