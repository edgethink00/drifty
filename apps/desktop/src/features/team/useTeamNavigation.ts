/** Keeps the sidebar's team section and the open team page in step: the sidebar asks for a page, the page says which one it shows. */
import { useCallback, useMemo, useState } from "react";

import type { LocalizationController } from "../localization/LocalizationContext";
import { isTeamAdmin } from "./teamTypes";
import type { UseTeamControllerResult } from "./useTeamController";

export type TeamView = "week" | "self" | "dashboards" | "board" | "projects" | "settings";
export type TeamViewTab = { readonly id: TeamView; readonly label: string };
export type TeamViewRequest = { readonly id: number; readonly view: TeamView | "add" };

export type TeamNavigation = {
  readonly teams: readonly { readonly id: string; readonly name: string }[];
  readonly current: { readonly id: string; readonly name: string } | null;
  /** They have no team, rather than one not read yet. */
  readonly noTeam: boolean;
  readonly view: TeamView | null;
  readonly tabs: readonly TeamViewTab[];
  /** Opens a page of the team, the make-or-join dialog, or, with null, the team page as it stands. */
  readonly open: (view: TeamView | "add" | null) => void;
  readonly chooseTeam: (organizationId: string) => void;
};

type Reported = { readonly organizationId: string; readonly view: TeamView; readonly tabs: readonly TeamViewTab[] };

export function useTeamNavigation({ controller, t, onOpenTeam }: {
  readonly controller: UseTeamControllerResult;
  readonly t: LocalizationController["t"];
  readonly onOpenTeam: () => void;
}): { readonly navigation: TeamNavigation; readonly request: TeamViewRequest | null; readonly onRequestHandled: () => void; readonly onViewShown: (organizationId: string, view: TeamView, tabs: readonly TeamViewTab[]) => void } {
  const { teams, selectedTeam, selectTeam } = controller;
  const [request, setRequest] = useState<TeamViewRequest | null>(null);
  const [reported, setReported] = useState<Reported | null>(null);
  const open = useCallback((view: TeamView | "add" | null) => {
    if (view !== null) setRequest((last) => ({ id: (last?.id ?? 0) + 1, view }));
    onOpenTeam();
  }, [onOpenTeam]);
  const onRequestHandled = useCallback(() => setRequest(null), []);
  const onViewShown = useCallback((organizationId: string, view: TeamView, tabs: readonly TeamViewTab[]) => {
    setReported((last) => (last && last.organizationId === organizationId && last.view === view && last.tabs.length === tabs.length && last.tabs.every((tab, index) => tab.id === tabs[index]!.id && tab.label === tabs[index]!.label) ? last : { organizationId, view, tabs }));
  }, []);
  const known = reported && reported.organizationId === selectedTeam?.organization_id ? reported : null;
  const confirms = selectedTeam?.share_mode === "confirmed";
  const navigation = useMemo<TeamNavigation>(() => ({
    teams: teams.map((team) => ({ id: team.organization_id, name: team.organization_name })),
    current: selectedTeam ? { id: selectedTeam.organization_id, name: selectedTeam.organization_name } : null,
    noTeam: teams.length === 0 && controller.teamsKnown === true,
    view: known?.view ?? null,
    // Before the page has been open it has not said what this seat gets, so only what every seat like it has is listed.
    tabs: known?.tabs ?? (selectedTeam ? [
      ...(confirms ? [{ id: "week" as const, label: t("team.confirmed.tab") }] : []),
      ...(isTeamAdmin(selectedTeam) || !selectedTeam.sharing_policy || selectedTeam.sharing_policy.memberSummary ? [{ id: "dashboards" as const, label: t("team.tab.overview") }] : []),
      ...(isTeamAdmin(selectedTeam) && controller.handleSetSharingPolicy && selectedTeam.sharing_policy ? [{ id: "board" as const, label: t("team.tab.board") }] : []),
      { id: "projects" as const, label: t("team.tab.projects") },
      { id: "settings" as const, label: t("team.tab.settings") },
    ] : []),
    open,
    chooseTeam: (organizationId) => {
      const next = teams.find((team) => team.organization_id === organizationId);
      if (organizationId !== selectedTeam?.organization_id) selectTeam(organizationId);
      open(next?.share_mode === "confirmed" ? "week" : "dashboards");
    },
  }), [confirms, controller.handleSetSharingPolicy, controller.teamsKnown, known, open, selectTeam, selectedTeam, t, teams]);
  return { navigation, request, onRequestHandled, onViewShown };
}
