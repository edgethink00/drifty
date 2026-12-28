import { describe, expect, it, vi } from "vitest";

import { fetchOwnTeamWeek, fetchTeamTimeSharing, submitTeamWeek } from "./teamConfirmedTime";
import type { TeamClient } from "./teamTypes";

function client(answer: { data?: readonly unknown[]; error?: { message: string; code?: string } }) {
  const rpc = vi.fn(async () => ({ data: answer.data ?? null, error: answer.error ?? null }));
  return { rpc, client: { auth: { getUser: async () => ({ data: { user: { id: "u1" } }, error: null }) }, rpc, functions: { invoke: vi.fn() } } as unknown as TeamClient };
}

describe("confirmed time", () => {
  it("treats only a server without the choice as automatic; any other failure stays a failure", async () => {
    const older = await fetchTeamTimeSharing({ organization_id: "t" }, client({ error: { message: "missing", code: "PGRST202" } }).client);
    expect(older).toMatchObject({ success: true, data: { share_mode: "automatic", supported: false } });
    expect((await fetchTeamTimeSharing({ organization_id: "t" }, client({ error: { message: "offline" } }).client)).success).toBe(false);
    expect((await fetchTeamTimeSharing({ organization_id: "t" }, client({ data: [] }).client)).success).toBe(false);
  });

  it("sends project, day and seconds only, whatever else an entry carries", async () => {
    const server = client({ data: [{ submitted_at: "2026-01-09T09:00:00Z" }] });
    const entry = { project_id: "p", activity_date: "2026-01-05", seconds: 60, title: "Secret plan", app: "Editor" };
    await submitTeamWeek({ organization_id: "t", display_name: "Alex", week_start: "2026-01-05", entries: [entry] }, server.client);
    expect(server.rpc).toHaveBeenCalledWith("submit_organization_week", {
      input_organization_id: "t", input_display_name: "Alex", input_week_start: "2026-01-05",
      input_entries: [{ project_id: "p", activity_date: "2026-01-05", seconds: 60 }],
    });
  });

  it("reads a week that was not sent as none", async () => {
    expect(await fetchOwnTeamWeek({ organization_id: "t", week_start: "2026-01-05" }, client({ data: [] }).client)).toMatchObject({ success: true, data: null });
  });
});
