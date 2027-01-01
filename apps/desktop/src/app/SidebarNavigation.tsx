import type { ReactNode } from "react";
import type { DashboardPeriod } from "../features/dashboard/dashboardPeriods";
import type { LocalizationController } from "../features/localization/LocalizationContext";
import type { TeamNavigation } from "../features/team/useTeamNavigation";
import { flowNav, reviewNav, type TabId } from "./navigation";
import { SidebarNavButton } from "./SidebarNavButton";
import { TeamSidebarSection } from "./TeamSidebarSection";
import { RailLab, readRailLab, type RailLabExtras } from "./RailLab";

export type SidebarTeamReviewVariant = "leaderboard-first" | "teams-first" | "people-labeled";

export function resolveSidebarTeamReviewVariant(
  search = window.location.search,
  isDev = import.meta.env.DEV,
  envCandidate = import.meta.env.VITE_SIDEBAR_TEAM_VARIANT,
): SidebarTeamReviewVariant {
  if (!isDev) return "leaderboard-first";
  const candidate = new URLSearchParams(search).get("sidebarTeamVariant") ?? envCandidate;
  return candidate === "teams-first" || candidate === "people-labeled"
    ? candidate
    : "leaderboard-first";
}

export type SidebarNavigationProps = {
  /** Design review only. */
  readonly labExtras?: RailLabExtras;
  readonly activeTab: TabId;
  /** Dev-server design review only: one more item at the end of the activity group. */
  readonly activityExtra?: ReactNode;
  readonly canOpenAgentsBeta: boolean;
  /** Friends beta (Dev mode): one more Social destination, above the leaderboard. */
  readonly canOpenFriendsBeta?: boolean;
  /** Friends requests or reactions are waiting (at most one dot a day). */
  readonly friendsAttention?: boolean;
  readonly canOpenProfileBeta: boolean;
  readonly canOpenTeamsBeta: boolean;
  /** Teams is by request here: one item, in the place a team would take. */
  readonly canRequestTeamsBeta?: boolean;
  readonly isCollapsed: boolean;
  readonly projectClassificationFeatureEnabled: boolean;
  readonly socialSection: "leaderboard" | "profile";
  readonly teamReviewVariant: SidebarTeamReviewVariant;
  /** The team at hand and its pages, listed in the sidebar under the team's name. */
  readonly team?: TeamNavigation;
  readonly t: LocalizationController["t"];
  readonly onNavigate: (tabId: TabId, dashPeriod?: DashboardPeriod) => void;
};

function SocialNavigation({
  activeTab,
  canOpenFriendsBeta = false,
  friendsAttention = false,
  canOpenProfileBeta,
  collapsed,
  socialSection,
  t,
  onNavigate,
}: Pick<SidebarNavigationProps, "activeTab" | "canOpenFriendsBeta" | "friendsAttention" | "canOpenProfileBeta" | "socialSection" | "t" | "onNavigate"> & { readonly collapsed: boolean }) {
  return (
    <nav className="sidebar-nav sidebar-nav--social" aria-label={t("nav.socialNavigation")}>
      {canOpenFriendsBeta ? (
        <SidebarNavButton
          active={activeTab === "friends"}
          collapsed={collapsed}
          icon="friends"
          label={t("friends.nav")}
          badge={t("common.beta")}
          attention={friendsAttention ? t("friends.navAttention") : undefined}
          onClick={() => onNavigate("friends")}
        />
      ) : null}
      {canOpenProfileBeta ? (
        <SidebarNavButton
          active={activeTab === "leaderboard" && socialSection === "profile"}
          collapsed={collapsed}
          icon="profile"
          label={t("nav.profile")}
          onClick={() => onNavigate("profile")}
        />
      ) : null}
      <SidebarNavButton
        active={activeTab === "leaderboard" && socialSection === "leaderboard"}
        collapsed={collapsed}
        icon="leaderboard"
        label={t("nav.leaderboard")}
        railLabel={t("nav.rail.leaderboard")}
        onClick={() => onNavigate("leaderboard")}
      />
    </nav>
  );
}

function TeamDestination({ activeTab, collapsed, t, onNavigate }: Pick<SidebarNavigationProps, "activeTab" | "t" | "onNavigate"> & { readonly collapsed: boolean }) {
  return (
    <nav className="sidebar-nav sidebar-nav--teams" aria-label={t("team.nav.yourTeams")}>
      <SidebarNavButton
        active={activeTab === "team"}
        collapsed={collapsed}
        icon="team"
        label={t("team.nav.teams")}
        onClick={() => onNavigate("team")}
      />
    </nav>
  );
}

export function SidebarNavigation(props: SidebarNavigationProps) {
  const lab = readRailLab();
  if (lab !== "now" && !lab.startsWith("s") && props.isCollapsed && props.labExtras) return <RailLab {...props} lab={lab} extras={props.labExtras} />;
  const teamSection = props.canOpenTeamsBeta && props.team ? <TeamSidebarSection team={props.team} active={props.activeTab === "team"} collapsed={props.isCollapsed} t={props.t} /> : props.canRequestTeamsBeta ? <TeamDestination {...props} collapsed={props.isCollapsed} /> : null;
  const weekTab = props.canOpenTeamsBeta ? props.team?.tabs.find((tab) => tab.id === "week") : undefined;
  const teamDestination = props.canOpenTeamsBeta && !teamSection ? <TeamDestination {...props} collapsed={props.isCollapsed} /> : null;
  return (
    <>
      <nav className="sidebar-nav sidebar-nav--primary" aria-label={props.t("nav.primaryNavigation")}>
        <div
          className="sidebar-guide-section"
          data-sidebar-guide-anchor="dashboard"
        >
          {flowNav.map((item) => (
              <SidebarNavButton
                key={item.id}
                active={props.activeTab === item.id}
                collapsed={props.isCollapsed}
                icon={item.icon}
                label={props.t(item.labelKey)}
                onClick={() => props.onNavigate(item.id)}
              />
            ))}
          {weekTab ? (
            <SidebarNavButton active={props.activeTab === "team" && props.team?.view === "week"} collapsed={props.isCollapsed} icon="time" label={weekTab.label} onClick={() => props.team?.open("week")} />
          ) : null}
        </div>
        <div
          className="sidebar-guide-section"
          data-sidebar-guide-anchor="activity"
          role="group"
          aria-labelledby="sidebar-nav-group-review"
        >
          <div id="sidebar-nav-group-review" className="nav-label">{props.t("nav.group.activity")}</div>
          {reviewNav
            .filter((item) => props.canOpenAgentsBeta || item.id !== "agents")
            .filter((item) => props.projectClassificationFeatureEnabled || item.id !== "projects")
            .map((item) => (
            <SidebarNavButton
              key={item.id}
              active={props.activeTab === item.id}
              collapsed={props.isCollapsed}
              icon={item.icon}
              label={props.t(item.labelKey)}
              railLabel={item.railLabelKey ? props.t(item.railLabelKey) : undefined}
              onClick={() => props.onNavigate(item.id)}
            />
          ))}
          {props.activityExtra}
        </div>
      </nav>
      {teamSection}
      <div className="nav-label">{props.t("nav.group.social")}</div>
      {props.canOpenTeamsBeta && props.teamReviewVariant === "people-labeled" ? (
        <div className="nav-label nav-label--people">{props.t("nav.peopleAndTeams")}</div>
      ) : null}
      {props.teamReviewVariant !== "leaderboard-first" ? teamDestination : null}
      <SocialNavigation {...props} collapsed={props.isCollapsed} />
      {props.teamReviewVariant === "leaderboard-first" ? teamDestination : null}
    </>
  );
}

