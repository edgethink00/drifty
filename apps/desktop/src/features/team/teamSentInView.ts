import type { LocalizationController } from "../localization/LocalizationContext";
import { membersInContainer, type TeamFocusDataset } from "./teamFocusModel";
import type { TeamPeriod } from "./teamTypes";
import type { TeamSentWeekStatus } from "./useTeamSentWeek";

/** Who in the team in view has not sent the period, and how many of how many have, for a team that receives only sent time. */
export function sentInView({ status, dataset, groupId, period, t }: {
  readonly status: TeamSentWeekStatus;
  readonly dataset: TeamFocusDataset;
  readonly groupId: string | null;
  readonly period: TeamPeriod;
  readonly t: LocalizationController["t"];
}): { readonly unsent: ReadonlySet<string>; readonly line: string | null; readonly namesCount: boolean } {
  const inView = membersInContainer(dataset.members, dataset.groups, groupId);
  const keys = new Set(inView.map((member) => member.member_key));
  const people = status.submissions?.filter((person) => keys.has(person.member_key)) ?? [];
  const sent = people.filter((person) => person.submitted_at !== null).length;
  const standing = people.length === 0 ? null
    : sent === people.length ? t("team.confirmed.overview.sentAll", { total: sent }) : t("team.confirmed.peopleSent", { sent, total: people.length });
  // A month's status is its last finished week, so no one is marked for the whole month.
  if (period === "monthly") return { unsent: new Set(), line: standing && t("team.confirmed.overview.lastWeek", { status: standing }), namesCount: false };
  const unsent = new Set(people.filter((person) => person.submitted_at === null).map((person) => person.member_key));
  if (status.ownUnsent) for (const member of inView) if (member.is_self) unsent.add(member.member_key);
  return { unsent, line: standing, namesCount: standing !== null };
}
