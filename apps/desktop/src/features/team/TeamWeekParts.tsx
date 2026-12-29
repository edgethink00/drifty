/** The pieces My time is made of: activity rows, the project menu and the card under a cell. */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { AppIconMap } from "@drifty/domain";

import { useLocalization } from "../localization/LocalizationContext";
import "../projects/project-detail.css";
import { SourceIcon } from "../projects/ProjectDetailParts";
import type { TeamProject } from "./teamTypes";
import { groupTeamWeekActivities, type TeamWeekActivity, type TeamWeekActivityGroup } from "./teamWeekActivities";
import { formatTeamWeekHours } from "./teamWeekDraft";

export function OnlyYou(): JSX.Element {
  const { t } = useLocalization();
  return (
    <span className="team-week-private">
      <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><rect x="3.5" y="7" width="9" height="6.5" rx="1.6" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" /></svg>
      {t("team.confirmed.onlyYou")}
    </span>
  );
}

export function ProjectDot({ project }: { readonly project: Pick<TeamProject, "color"> | null }): JSX.Element {
  return <span className={"team-week-dot" + (project ? "" : " is-none")} style={project ? { background: project.color } : undefined} aria-hidden="true" />;
}

/** Chooses a team project for a row. Drawn over everything, so a card or table never clips it. */
export function ProjectPicker({ projects, current, suggested = null, label, field = false, disabled = false, onChoose }: {
  /** The projects that take time now. */
  readonly projects: readonly TeamProject[];
  readonly current: TeamProject | null;
  readonly suggested?: TeamProject | null;
  readonly label: string;
  /** Reads as a form field that keeps showing the choice; otherwise a quiet "Move". */
  readonly field?: boolean;
  readonly disabled?: boolean;
  readonly onChoose: (projectId: string | null) => void;
}): JSX.Element {
  const { t } = useLocalization();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState({ left: 0, top: 0, up: false });
  useLayoutEffect(() => {
    if (!open || !button.current || !menu.current) return;
    const anchor = button.current.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = menu.current;
    const up = anchor.bottom + 4 + height > window.innerHeight - 8 && anchor.top - 4 - height > 8;
    setAt({ left: Math.max(8, Math.min(anchor.right - width, window.innerWidth - width - 8)), top: up ? anchor.top - 4 - height : Math.min(anchor.bottom + 4, Math.max(8, window.innerHeight - height - 8)), up });
    menu.current.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (!(event.target instanceof Node) || (!menu.current?.contains(event.target) && !button.current?.contains(event.target))) setOpen(false);
    };
    window.addEventListener("pointerdown", close, true);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("pointerdown", close, true);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);
  const choose = (projectId: string | null) => {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
    if (projectId !== (current?.id ?? null)) onChoose(projectId);
  };
  const first = suggested && suggested.id !== current?.id ? suggested : null;
  const option = (project: TeamProject) => (
    <button key={project.id} type="button" role="menuitemradio" aria-checked={project.id === current?.id} onClick={() => choose(project.id)}>
      <ProjectDot project={project} /><span className="team-week-menu__name" title={project.name}>{project.name}</span>
      {project.id === current?.id ? <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m3.5 8.5 3 3 6-6.5" /></svg> : null}
    </button>
  );
  return (
    <>
      <button ref={button} type="button" className={field ? "team-week-field" + (current ? "" : " is-empty") : "team-week-move"} aria-haspopup="menu" aria-expanded={open} aria-label={label} disabled={disabled} onClick={() => setOpen(!open)}>
        {field && current ? <ProjectDot project={current} /> : null}
        <span className="team-week-field__name">{field ? current?.name ?? t("team.confirmed.pick") : t("team.confirmed.move")}</span>
        <svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m4.5 6.5 3.5 3.5 3.5-3.5" /></svg>
      </button>
      {open ? createPortal(
        <div ref={menu} role="menu" aria-label={label} data-team-week-layer="" className="team-week-menu" data-up={at.up || undefined} style={{ left: at.left, top: at.top }} onKeyDown={(event) => {
          if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setOpen(false); button.current?.focus(); }
          if (event.key === "Tab") setOpen(false);
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          event.preventDefault();
          const items = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);
          const index = items.indexOf(document.activeElement as HTMLButtonElement);
          items[(index + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
        }}>
          {first ? <><span className="team-week-menu__label" role="presentation">{t("team.confirmed.suggested")}</span>{option(first)}<hr /></> : null}
          {projects.filter((project) => project.id !== first?.id).map(option)}
          {current ? <button type="button" role="menuitemradio" aria-checked={false} onClick={() => choose(null)}><ProjectDot project={null} /><span className="team-week-menu__name">{t("team.confirmed.noProject")}</span></button> : null}
        </div>, document.body) : null}
    </>
  );
}

export function useActivityGroupTitle(): (group: TeamWeekActivityGroup) => string {
  const { t } = useLocalization();
  return (group) => (group.folded > 0 ? t("team.confirmed.shortActivities", { count: group.folded }) : group.title ?? group.source.label);
}

/** The records a row's project choice is saved on. */
export function recordIds(items: readonly TeamWeekActivity[]): string[] {
  return [...new Set(items.flatMap((item) => (item.segmentId === null ? [] : [item.segmentId])))];
}

/** One activity: where it was, its name, its time and what can be done with it. */
export function ActivityRow({ group, meta, appIcons, children }: { readonly group: TeamWeekActivityGroup; readonly meta: string; readonly appIcons: AppIconMap; readonly children: ReactNode }): JSX.Element {
  const title = useActivityGroupTitle()(group);
  return (
    <li className="team-week-row">
      <SourceIcon source={group.source} appIcons={appIcons} size={18} />
      <span className="team-week-row__text">
        <span className="team-week-row__title" title={title}>{title}</span>
        <span className="team-week-row__meta">{meta}</span>
      </span>
      <span className="team-week-row__time">{group.seconds < 60 ? "<0:01" : formatTeamWeekHours(group.seconds)}</span>
      {children}
    </li>
  );
}

const CARD_ROWS = 20;

/** What one cell's hours are made of, longest first. */
export function CellActivities({ items, projects, current, suggest, appIcons, disabled, onMove }: {
  readonly items: readonly TeamWeekActivity[];
  readonly projects: readonly TeamProject[];
  readonly current: TeamProject | null;
  readonly suggest: (group: TeamWeekActivityGroup) => TeamProject | null;
  readonly appIcons: AppIconMap;
  readonly disabled: boolean;
  readonly onMove: (segmentIds: readonly string[], projectId: string | null) => void;
}): JSX.Element {
  const { t } = useLocalization();
  const titleFor = useActivityGroupTitle();
  const [limit, setLimit] = useState(CARD_ROWS);
  const groups = groupTeamWeekActivities(items);
  if (groups.length === 0) return <p className="team-week-card__empty">{t("team.confirmed.noActivity")}</p>;
  return (
    <>
      <ul className="team-week-list">
        {groups.slice(0, limit).map((group) => {
          const ids = recordIds(group.items);
          return (
            <ActivityRow key={group.key} group={group} meta={group.title === null && group.folded === 0 ? "" : group.source.label} appIcons={appIcons}>
              {ids.length > 0 ? <ProjectPicker projects={projects} current={current} suggested={current ? null : suggest(group)} disabled={disabled} label={t("team.confirmed.rowAria", { title: titleFor(group), project: current?.name ?? t("team.confirmed.noProject") })} onChoose={(id) => onMove(ids, id)} /> : null}
            </ActivityRow>
          );
        })}
      </ul>
      {groups.length > limit ? <button type="button" className="team-week-more" onClick={() => setLimit(limit + CARD_ROWS)}>{t("team.confirmed.showMore", { count: groups.length - limit })}</button> : null}
    </>
  );
}

/** A card under a cell. The cell keeps the caret, so typing still changes the hours. */
export function CellCard({ cell, onClose, children }: { readonly cell: string; readonly onClose: () => void; readonly children: ReactNode }): JSX.Element {
  const { t } = useLocalization();
  const card = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ readonly left: number; readonly top: number } | null>(null);
  useLayoutEffect(() => {
    const put = () => {
      const anchor = Array.from(document.querySelectorAll("[data-team-week-cell]")).find((one) => one.getAttribute("data-team-week-cell") === cell)?.getBoundingClientRect();
      if (!anchor || !card.current) return;
      const { offsetWidth: width, offsetHeight: height } = card.current;
      const up = anchor.bottom + 6 + height > window.innerHeight - 12 && anchor.top - 6 - height > 12;
      setPlace({ left: Math.max(12, Math.min(anchor.right - width, window.innerWidth - width - 12)), top: up ? anchor.top - 6 - height : anchor.bottom + 6 });
    };
    put();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(put);
    if (card.current) observer?.observe(card.current);
    window.addEventListener("scroll", put, true);
    window.addEventListener("resize", put);
    return () => { observer?.disconnect(); window.removeEventListener("scroll", put, true); window.removeEventListener("resize", put); };
  }, [cell]);
  useEffect(() => {
    const down = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && !card.current?.contains(target) && !target.closest("[data-team-week-cell],[data-team-week-layer]")) onClose();
    };
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("pointerdown", down);
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("pointerdown", down); window.removeEventListener("keydown", key); };
  }, [onClose]);
  return <div ref={card} className="team-week-card" role="dialog" aria-label={t("team.confirmed.activityAria")} style={place ?? { visibility: "hidden" }}>{children}</div>;
}
