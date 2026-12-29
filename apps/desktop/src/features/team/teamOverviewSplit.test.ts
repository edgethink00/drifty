import { describe, expect, it } from "vitest";
import { filterRows, overviewLegend, overviewSplit, totalSeconds, usableFilter, type OverviewRow } from "./teamOverviewSplit";
import type { TeamProject } from "./teamTypes";

const project = (id: string, billable: boolean) => ({ id, name: "Project " + id, color: "#123456", billable }) as unknown as TeamProject;
const people = Array.from({ length: 12 }, (_, index) => ({ member_key: "m" + index, display_name: "Person " + String.fromCharCode(65 + index) }));
const rows: OverviewRow[] = people.flatMap((person, index) => [
  { organization_project_id: "a", activity_date: "2026-10-12", seconds: (index + 1) * 600, member_key: person.member_key },
  { organization_project_id: "b", activity_date: "2026-10-13", seconds: 300, member_key: person.member_key },
]);
const names = { yes: "Billable", no: "Not billable" };
const split = overviewSplit({ projects: [project("a", true), project("b", false)], people, teams: null, billingNames: names });

describe("what a team's Overview is split by", () => {
  it("offers only the groups this team and seat have", () => {
    expect(split.groups).toEqual(["project", "person", "billing"]);
    expect(overviewSplit({ projects: [project("b", false)], people: null, teams: { list: [{ id: "t1", name: "One" }, { id: "t2", name: "Two" }], of: new Map() }, billingNames: names }).groups).toEqual(["project", "team"]);
  });

  it("joins filters, and drops a choice the team no longer has", () => {
    expect(usableFilter(split, { project: ["gone"], person: [] })).toBeNull();
    const filter = usableFilter(split, { person: ["m0", "m1", "gone"], billing: ["yes"] });
    expect(totalSeconds(filterRows(split, filter, rows))).toBe(600 + 1200);
    // A list's own figures leave its own filter out, so the next choice shows what it would add.
    expect(totalSeconds(filterRows(split, filter, rows, "person"))).toBe(78 * 600);
  });

  it("folds a long list into one, without losing time or repeating a color", () => {
    const shares = overviewLegend(split, "person", rows, (count) => count + " more")(rows);
    expect(shares).toHaveLength(6);
    expect(shares[5]).toMatchObject({ projectId: null, name: "7 more" });
    expect(totalSeconds(shares)).toBe(totalSeconds(rows));
    expect(new Set(shares.map((share) => share.color)).size).toBe(6);
  });

  it("keeps one color for a person in the whole and in a day", () => {
    const legend = overviewLegend(split, "person", rows, () => "");
    const color = (some: readonly OverviewRow[]) => legend(some).find((share) => share.projectId === "m11")?.color;
    expect(color(rows)).toBe(color(rows.filter((row) => row.activity_date === "2026-10-13")));
  });
});
