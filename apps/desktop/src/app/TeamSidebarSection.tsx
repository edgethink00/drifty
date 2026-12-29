/** The team at hand as its own part of the sidebar, named and switched here, with its pages under it. */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import type { LocalizationController } from "../features/localization/LocalizationContext";
import type { TeamNavigation, TeamView } from "../features/team/useTeamNavigation";
import { SidebarNavButton } from "./SidebarNavButton";
import type { NavIconType } from "./navigation";
import "./team-sidebar.css";

const ICONS: Readonly<Record<TeamView, NavIconType>> = { week: "time", self: "profile", dashboards: "trends", board: "home", projects: "projects", settings: "settings" };
type Team = TeamNavigation["teams"][number];

function Mark({ name }: { readonly name: string }): JSX.Element {
  return <span className="team-nav__mark" aria-hidden="true">{(Array.from(name.trim())[0] ?? "?").toUpperCase()}</span>;
}

/** Drawn over everything, so the folded rail never clips the menu. */
function TeamSwitcher({ current, teams, collapsed, t, onChoose, onAdd }: { readonly current: Team; readonly teams: readonly Team[]; readonly collapsed: boolean; readonly t: LocalizationController["t"]; readonly onChoose: (id: string) => void; readonly onAdd: () => void }): JSX.Element {
  const [at, setAt] = useState<{ readonly left: number; readonly top: number; readonly width: number } | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const open = at !== null;
  useEffect(() => {
    if (!open) return;
    (menu.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]') ?? menu.current?.querySelector("button"))?.focus();
    const down = (event: PointerEvent) => {
      if (event.target instanceof Node && !menu.current?.contains(event.target) && !trigger.current?.contains(event.target)) setAt(null);
    };
    const close = () => setAt(null);
    window.addEventListener("pointerdown", down);
    window.addEventListener("resize", close);
    return () => { window.removeEventListener("pointerdown", down); window.removeEventListener("resize", close); };
  }, [open]);
  const toggle = () => {
    const box = trigger.current?.getBoundingClientRect();
    if (open || !box) { setAt(null); return; }
    setAt(collapsed ? { left: box.right + 6, top: box.top, width: 208 } : { left: box.left, top: box.bottom + 4, width: Math.max(208, box.width) });
  };
  const choose = (run: () => void) => { setAt(null); trigger.current?.focus(); run(); };
  return (
    <>
      <button ref={trigger} type="button" className="team-nav__switch" aria-haspopup="menu" aria-expanded={open} aria-label={t("team.confirmed.nav.switch", { team: current.name })} title={current.name} onClick={toggle}>
        <Mark name={current.name} /><span className="team-nav__name">{current.name}</span>
        <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 6 3-3 3 3M5 10l3 3 3-3" /></svg>
      </button>
      {at ? createPortal(
        <div ref={menu} className="team-nav-menu" role="menu" aria-label={t("team.nav.yourTeams")} style={at} onKeyDown={(event) => {
          if (event.key === "Escape") { event.stopPropagation(); setAt(null); trigger.current?.focus(); }
          if (event.key === "Tab") setAt(null);
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          event.preventDefault();
          const items = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);
          const index = items.indexOf(document.activeElement as HTMLButtonElement);
          items[(index + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
        }}>
          {teams.map((team) => (
            <button key={team.id} type="button" role="menuitemradio" aria-checked={current.id === team.id} onClick={() => choose(() => onChoose(team.id))}>
              <Mark name={team.name} /><span className="team-nav__name">{team.name}</span>
              {current.id === team.id ? <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7" /></svg> : null}
            </button>
          ))}
          <hr />
          <button type="button" role="menuitem" onClick={() => choose(onAdd)}><span className="team-nav__mark is-add" aria-hidden="true">+</span><span className="team-nav__name">{t("team.nav.createOrJoin")}</span></button>
        </div>, document.body) : null}
    </>
  );
}

export function TeamSidebarSection({ team, active, collapsed, t }: { readonly team: TeamNavigation; readonly active: boolean; readonly collapsed: boolean; readonly t: LocalizationController["t"] }): JSX.Element {
  const { current } = team;
  if (!current) {
    return (
      <nav className="sidebar-nav sidebar-nav--teams" aria-label={t("team.nav.teams")}>
        <SidebarNavButton active={active} collapsed={collapsed} icon="team" label={t(team.noTeam ? "team.onboarding.create" : "team.nav.teams")} badge={t("common.beta")} onClick={() => team.open(null)} />
      </nav>
    );
  }
  return (
    <nav className="sidebar-nav team-nav" aria-label={current.name}>
      <TeamSwitcher current={current} teams={team.teams} collapsed={collapsed} t={t} onChoose={team.chooseTeam} onAdd={() => team.open("add")} />
      {team.tabs.filter((tab) => tab.id !== "week").map((tab) => (
        <SidebarNavButton
          key={tab.id}
          active={active && team.view === tab.id}
          collapsed={collapsed}
          icon={ICONS[tab.id]}
          label={tab.id === "projects" ? t("team.confirmed.nav.projects") : tab.id === "settings" ? t("team.nav.settings") : tab.label}
          railLabel={tab.label}
          onClick={() => team.open(tab.id)}
        />
      ))}
    </nav>
  );
}
