import type { ReactNode } from "react";
import type { DashboardPeriod } from "../features/dashboard/dashboardPeriods";
import type { LocalizationController } from "../features/localization/LocalizationContext";
import { NavIcon } from "./AppShell";
import { flowNav, reviewNav, type NavIconType, type TabId } from "./navigation";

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

type SidebarNavigationProps = {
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
  readonly isCollapsed: boolean;
  readonly projectClassificationFeatureEnabled: boolean;
  readonly socialSection: "leaderboard" | "profile";
  readonly teamReviewVariant: SidebarTeamReviewVariant;
  readonly t: LocalizationController["t"];
  readonly onNavigate: (tabId: TabId, dashPeriod?: DashboardPeriod) => void;
};

function SidebarNavButton({
  active,
  collapsed,
  icon,
  label,
  railLabel,
  onClick,
  variant,
  badge,
  attention,
}: {
  readonly active: boolean;
  readonly collapsed: boolean;
  readonly icon: NavIconType;
  readonly label: string;
  /** Shown instead of the label on the collapsed rail, where it sits under the icon. */
  readonly railLabel?: string;
  readonly onClick: () => void;
  readonly variant?: "period";
  /** A status word after the label, as Chat shows Beta. */
  readonly badge?: string;
  /** A small dot after the label and why it is there, for screen readers. */
  readonly attention?: string;
}) {
  const className = ["nav-item", variant === "period" ? "nav-item--period" : null, active ? "active" : null]
    .filter(Boolean)
    .join(" ");
  const shownLabel = collapsed && railLabel ? railLabel : label;
  return (
    <button
      type="button"
      className={className}
      aria-current={active ? "page" : undefined}
      aria-description={[badge, attention].filter(Boolean).join(", ") || undefined}
      // A shortened rail name still announces the full place name.
      aria-label={shownLabel === label ? undefined : label}
      onClick={onClick}
    >
      <NavIcon type={icon} />
      <span>{shownLabel}</span>
      {attention ? <i className="nav-item__dot" aria-hidden="true" /> : null}
      {badge ? <span className="status-badge status-badge--beta nav-item__badge" aria-hidden="true">{badge}</span> : null}
      {collapsed ? <span className="nav-item__hover-label" aria-hidden="true">{label}</span> : null}
    </button>
  );
}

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
        badge={t("common.beta")}
        onClick={() => onNavigate("team")}
      />
    </nav>
  );
}

export function SidebarNavigation(props: SidebarNavigationProps) {
  const teamDestination = props.canOpenTeamsBeta ? <TeamDestination {...props} collapsed={props.isCollapsed} /> : null;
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

