/** Design review only: other arrangements of the folded macOS rail, chosen with ?lab=. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import "./rail-lab.css";
import { CollapsedRailTooltip } from "./CollapsedRailTooltip";
import { SidebarNavButton } from "./SidebarNavButton";
import { flowNav, reviewNav, type NavIconType } from "./navigation";
import type { SidebarNavigationProps } from "./SidebarNavigation";

export type RailLabExtras = {
  readonly chat: (collapsed: boolean) => ReactNode;
  readonly memory: ((collapsed: boolean) => ReactNode) | null;
  readonly current: "chat" | "memory" | null;
};
type Item = { readonly id: string; readonly active: boolean; readonly name: string; readonly open?: () => void; readonly render: (collapsed: boolean) => ReactNode };
type Group = { readonly id: string; readonly name: string; readonly icon: ReactNode; readonly items: readonly Item[] };

export function readRailLab(): string {
  return new URLSearchParams(window.location.search).get("lab") ?? "now";
}

const svg = (body: ReactNode) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" width={18} height={18} aria-hidden="true">{body}</svg>;
const ICON = {
  activity: svg(<path d="M3 12h4l3-8 4.5 16 3-8H21" />),
  ai: svg(<><path d="M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v8.5a1.5 1.5 0 0 1-1.5 1.5H10l-4.5 3.5V17H5a1.5 1.5 0 0 1-1.5-1.5V7A1.5 1.5 0 0 1 5 5.5Z" /><path d="M8 10h8M8 13h5" /></>),
  social: svg(<><circle cx="8" cy="9" r="3" /><circle cx="16" cy="9" r="3" /><path d="M2.5 19.5a5.5 5.5 0 0 1 11 0" /><path d="M13.6 15.2a5.5 5.5 0 0 1 7.9 4.3" /></>),
  more: svg(<><circle cx="5.5" cy="12" r="1.2" fill="currentColor" /><circle cx="12" cy="12" r="1.2" fill="currentColor" /><circle cx="18.5" cy="12" r="1.2" fill="currentColor" /></>),
};

function Flyout({ group, children }: { readonly group: Group; readonly children?: ReactNode }): JSX.Element {
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const timer = useRef(0);
  const last = useRef(0);
  const activeIndex = group.items.findIndex((item) => item.active);
  if (activeIndex >= 0) last.current = activeIndex;
  const show = (wait: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const box = root.current?.querySelector(".nav-item")?.getBoundingClientRect();
      if (box) setAt({ left: box.right + 6, top: Math.min(box.top + 2, window.innerHeight - (group.items.length * 31 + 12) - 12) });
    }, wait);
  };
  const hide = () => { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setAt(null), 140); };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <div ref={root} className="rl-fly" onPointerEnter={() => show(at ? 0 : 60)} onPointerLeave={hide}>
      <button type="button" className={"nav-item" + (activeIndex >= 0 ? " active" : "") + (at ? " is-open" : "")} aria-haspopup="menu" aria-expanded={at !== null}
        onClick={() => {
          if (group.id === "more") { show(0); return; }
          root.current?.ownerDocument.querySelector<HTMLButtonElement>(`.rl-pop[data-group="${group.id}"] .nav-item:nth-of-type(${last.current + 1})`)?.click();
          show(0);
        }}>
        {children ?? group.icon}<span>{group.name}</span>
      </button>
      {createPortal(
        <div className="rl-pop" data-group={group.id} data-open={at !== null || undefined} role="menu" aria-label={group.name} style={at ?? undefined}
          onPointerEnter={() => window.clearTimeout(timer.current)} onPointerLeave={hide} onClick={() => setTimeout(() => setAt(null), 0)}>
          {group.items.map((item) => item.render(false))}
        </div>, document.body)}
    </div>
  );
}

export function RailLab({ lab, extras, ...props }: SidebarNavigationProps & { readonly lab: string; readonly extras: RailLabExtras }): JSX.Element {
  const { t } = props;
  const tab = (id: string, icon: NavIconType, label: string, active: boolean, open: () => void, railLabel?: string, attention?: string): Item => ({
    id, active, name: label,
    render: (collapsed) => <SidebarNavButton key={id} active={active} collapsed={collapsed} icon={icon} label={label} railLabel={railLabel} attention={attention} onClick={open} />,
  });
  const calendar = flowNav.map((item) => tab(item.id, item.icon, t(item.labelKey), props.activeTab === item.id, () => props.onNavigate(item.id)));
  const review = reviewNav.filter((item) => item.id !== "agents").map((item) => tab(item.id, item.icon, t(item.labelKey), props.activeTab === item.id, () => props.onNavigate(item.id), item.railLabelKey ? t(item.railLabelKey) : undefined));
  const ai: Item[] = [];
  if (props.canOpenAgentsBeta) ai.push(tab("agents", "agents", t("nav.agents"), props.activeTab === "agents", () => props.onNavigate("agents")));
  if (extras.memory) ai.push({ id: "memory", name: "Memory", active: extras.current === "memory", render: extras.memory });
  ai.push({ id: "chat", name: "Chat", active: extras.current === "chat", render: extras.chat });
  const social: Item[] = [];
  if (props.canRequestTeamsBeta) social.push(tab("team", "team", t("team.nav.teams"), props.activeTab === "team", () => props.onNavigate("team")));
  if (props.canOpenFriendsBeta) social.push(tab("friends", "friends", t("friends.nav"), props.activeTab === "friends", () => props.onNavigate("friends"), undefined, props.friendsAttention ? t("friends.navAttention") : undefined));
  social.push(tab("leaderboard", "leaderboard", t("nav.leaderboard"), props.activeTab === "leaderboard", () => props.onNavigate("leaderboard"), t("nav.rail.leaderboard")));

  const ko = document.documentElement.lang.startsWith("ko");
  const full: Group[] = [
    { id: "calendar", name: "", icon: null, items: calendar },
    { id: "activity", name: t("nav.group.activity"), icon: ICON.activity, items: ai.length > 1 ? review : [...review, ...ai] },
    ...(ai.length > 1 ? [{ id: "ai", name: "AI", icon: ICON.ai, items: ai }] : []),
    { id: "social", name: t("nav.group.social"), icon: ICON.social, items: social },
  ];
  if (lab === "four") {
    const groups: Group[] = [full[0], { ...full[1], items: review }, { id: "ai", name: "AI", icon: ICON.ai, items: ai }, full[full.length - 1]];
    return <nav className="rl" data-lab={lab}><div className="rl-group">{groups.map((group) => group.items.length === 1 ? group.items[0].render(true) : <Flyout key={group.id} group={group} />)}</div></nav>;
  }
  if (lab === "more") {
    const rest = [...ai, ...social];
    return <nav className="rl" data-lab={lab}><div className="rl-group">{[...calendar, ...review].map((item) => item.render(true))}<Flyout group={{ id: "more", name: ko ? "더보기" : "More", icon: ICON.more, items: rest }} /></div></nav>;
  }
  return <nav className="rl" data-lab={lab}>{full.map((group) => <div key={group.id} className="rl-group" data-group={group.id}>{lab === "heads" && group.name ? <div className="rl-head">{group.name}</div> : null}{group.items.map((item) => item.render(true))}</div>)}{["icons", "heads", "pair"].includes(lab) ? <CollapsedRailTooltip active /> : null}</nav>;
}
