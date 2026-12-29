import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

import { useLocalization } from "../localization/LocalizationContext";
import type { OverviewFilter, OverviewGroup, OverviewValue } from "./teamOverviewSplit";

const BY_KEYS = { project: "team.confirmed.overview.by.project", person: "team.confirmed.overview.by.person", team: "team.confirmed.overview.by.team", billing: "team.confirmed.overview.by.billing" } as const;
const NAME_KEYS = { project: "team.confirmed.overview.group.project", person: "team.confirmed.overview.group.person", team: "team.confirmed.overview.group.team", billing: "team.confirmed.overview.group.billing" } as const;
/** Past this many values a list gets a search field. */
const SEARCH_AFTER = 9;

const icon = (body: ReactNode, size: number) => <svg viewBox="0 0 16 16" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{body}</svg>;
const BY = icon(<><rect x="2.5" y="3" width="11" height="4" rx="1.4" /><rect x="2.5" y="9" width="11" height="4" rx="1.4" /></>, 15);
const FILTER = icon(<path d="M2.5 4.5h11M4.75 8h6.5M6.75 11.5h2.5" />, 15);
const DOWN = icon(<path d="m4.5 6.5 3.5 3.5 3.5-3.5" />, 12);
const RIGHT = icon(<path d="m6.5 4.5 3.5 3.5-3.5 3.5" />, 12);
const CHECK = icon(<path d="m3.5 8.5 3 3 6-6.5" />, 13);
const CLOSE = icon(<path d="m4.5 4.5 7 7m0-7-7 7" />, 11);

const itemsIn = (box: HTMLElement | null) => Array.from(box?.querySelectorAll<HTMLElement>("input, button") ?? []);
const focusFirst = (box: HTMLElement | null) => itemsIn(box)[0]?.focus({ preventScroll: true });
function walk(event: KeyboardEvent, box: HTMLElement | null): void {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  event.preventDefault();
  const items = itemsIn(box);
  const index = items.indexOf(document.activeElement as HTMLElement);
  items[(index + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
}

/** A pill that opens a menu under it. Everything the menu opens closes with it. */
function Select({ label, className = "team-pick", trigger, children }: { readonly label: string; readonly className?: string; readonly trigger: ReactNode; readonly children: (menu: { readonly close: () => void; readonly box: RefObject<HTMLDivElement> }) => ReactNode }): JSX.Element {
  const button = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const layer = useId();
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState({ left: 0, top: 0 });
  useLayoutEffect(() => {
    if (!open || !button.current || !box.current) return;
    const anchor = button.current.getBoundingClientRect();
    setAt({ left: Math.max(8, Math.min(anchor.left, window.innerWidth - box.current.offsetWidth - 8)), top: anchor.bottom + 4 });
    focusFirst(box.current);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const leave = (event: Event) => {
      const target = event.target;
      if (target instanceof Element && (button.current?.contains(target) || target.closest("[data-team-pick-layer]")?.getAttribute("data-team-pick-layer") === layer)) return;
      setOpen(false);
    };
    window.addEventListener("pointerdown", leave, true);
    window.addEventListener("scroll", leave, true);
    window.addEventListener("resize", leave);
    return () => {
      window.removeEventListener("pointerdown", leave, true);
      window.removeEventListener("scroll", leave, true);
      window.removeEventListener("resize", leave);
    };
  }, [layer, open]);
  const close = () => { setOpen(false); button.current?.focus({ preventScroll: true }); };
  return (
    <>
      <button ref={button} type="button" className={className} aria-haspopup="menu" aria-expanded={open} aria-label={label} onClick={() => setOpen(!open)}>{trigger}</button>
      {open ? createPortal(
        <div data-team-pick-layer={layer} onKeyDown={(event) => {
          if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); }
          if (event.key === "Tab") setOpen(false);
        }}>
          <div ref={box} role="menu" aria-label={label} className="team-week-menu team-pick-menu" style={at} onKeyDown={(event) => walk(event, box.current)}>{children({ close, box })}</div>
        </div>, document.body) : null}
    </>
  );
}

type ValuesProps = {
  readonly values: readonly OverviewValue[];
  readonly chosen: readonly string[];
  readonly noteOf: (id: string) => string;
  readonly onToggle: (id: string) => void;
};

function Values({ values, chosen, noteOf, onToggle }: ValuesProps): JSX.Element {
  const { t } = useLocalization();
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const found = values.filter((value) => value.name.toLowerCase().includes(needle));
  return (
    <>
      {values.length > SEARCH_AFTER ? <input className="settings-input team-pick__search" type="text" value={query} placeholder={t("team.confirmed.overview.search")} aria-label={t("team.confirmed.overview.search")} onChange={(event) => setQuery(event.target.value)} /> : null}
      {found.length === 0 ? <p className="team-pick__none">{t("team.confirmed.overview.noMatches")}</p> : null}
      {found.map((value) => (
        <button key={value.id} type="button" role="menuitemcheckbox" aria-checked={chosen.includes(value.id)} onClick={() => onToggle(value.id)}>
          <span className="team-pick__check">{chosen.includes(value.id) ? CHECK : null}</span>
          {value.color ? <span className="team-pick__dot" style={{ background: value.color }} /> : null}
          <span className="team-week-menu__name" title={value.name}>{value.name}</span><em>{noteOf(value.id)}</em>
        </button>
      ))}
    </>
  );
}

/** Filter's names; pointing at one, or the right arrow, opens its values beside the menu. */
function FilterMenu({ box, groups, filter, valuesFor }: { readonly box: RefObject<HTMLDivElement>; readonly groups: readonly OverviewGroup[]; readonly filter: OverviewFilter; readonly valuesFor: (group: OverviewGroup) => ValuesProps }): JSX.Element {
  const { t } = useLocalization();
  const [open, setOpen] = useState<{ readonly group: OverviewGroup; readonly focus: boolean } | null>(null);
  const [at, setAt] = useState({ left: 0, top: 0 });
  const side = useRef<HTMLDivElement>(null);
  const items = useRef(new Map<OverviewGroup, HTMLButtonElement>());
  const last = useRef({ x: 0, y: 0 });
  const wait = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(wait.current), []);
  useLayoutEffect(() => {
    const item = open ? items.current.get(open.group) : null;
    if (!open || !item || !side.current || !box.current) return;
    const menu = box.current.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = side.current;
    const right = menu.right + 4 + width <= window.innerWidth - 8;
    setAt({ left: right ? menu.right + 4 : Math.max(8, menu.left - 4 - width), top: Math.max(8, Math.min(item.getBoundingClientRect().top - 5, window.innerHeight - height - 8)) });
    if (open.focus) focusFirst(side.current);
  }, [box, open]);
  /** On its way to the open list the pointer crosses other names; while it heads there they wait a moment. */
  const heading = (x: number, y: number): boolean => {
    if (!side.current) return false;
    const list = side.current.getBoundingClientRect();
    const edge = list.left >= last.current.x ? list.left : list.right;
    const part = (x - last.current.x) / (edge - last.current.x || 1);
    if (part <= 0) return false;
    return y >= last.current.y + (list.top - 12 - last.current.y) * part && y <= last.current.y + (list.bottom + 12 - last.current.y) * part;
  };
  const point = (group: OverviewGroup, event: PointerEvent) => {
    if (event.pointerType === "touch" || Math.abs(event.clientX - last.current.x) + Math.abs(event.clientY - last.current.y) < 4) return;
    const crossing = open !== null && open.group !== group && heading(event.clientX, event.clientY);
    last.current = { x: event.clientX, y: event.clientY };
    clearTimeout(wait.current);
    if (open?.group === group) return;
    if (crossing) wait.current = setTimeout(() => setOpen({ group, focus: false }), 260);
    else setOpen({ group, focus: false });
  };
  return (
    <>
      {groups.map((group) => (
        <button key={group} ref={(node) => { if (node) items.current.set(group, node); else items.current.delete(group); }} type="button" role="menuitem" aria-haspopup="menu" aria-expanded={open?.group === group}
          onPointerMove={(event) => point(group, event)} onPointerLeave={() => clearTimeout(wait.current)}
          onClick={(event) => setOpen({ group, focus: event.detail === 0 })}
          onKeyDown={(event) => { if (event.key === "ArrowRight") { event.preventDefault(); setOpen({ group, focus: true }); } }}>
          <span className="team-week-menu__name">{t(NAME_KEYS[group])}</span>{filter[group] ? <em>{filter[group]!.length}</em> : null}{RIGHT}
        </button>
      ))}
      {open && box.current?.parentElement ? createPortal(
        <div ref={side} key={open.group} role="menu" aria-label={t(NAME_KEYS[open.group])} className="team-week-menu team-pick-menu team-pick-menu--side" style={at} onPointerEnter={() => clearTimeout(wait.current)} onKeyDown={(event) => {
          event.stopPropagation();
          walk(event, side.current);
          const typing = event.target instanceof HTMLInputElement && event.target.value !== "";
          if (event.key === "Tab") event.preventDefault();
          if (event.key !== "Escape" && (event.key !== "ArrowLeft" || typing)) return;
          event.preventDefault();
          items.current.get(open.group)?.focus();
          setOpen(null);
        }}><Values {...valuesFor(open.group)} /></div>, box.current.parentElement) : null}
    </>
  );
}

/** One line above the charts: what they are split by, what they are narrowed to, and the time that leaves. */
export function TeamOverviewSelects({ groups, by, onBy, filter, onFilter, valuesOf, noteOf, name, figure, sub }: {
  readonly groups: readonly OverviewGroup[];
  readonly by: OverviewGroup;
  readonly onBy: (group: OverviewGroup) => void;
  readonly filter: OverviewFilter;
  readonly onFilter: (filter: OverviewFilter) => void;
  readonly valuesOf: (group: OverviewGroup) => readonly OverviewValue[];
  /** The time a value would show, under the other filters. */
  readonly noteOf: (group: OverviewGroup, id: string) => string;
  /** The team in view, where the page title does not say it. */
  readonly name?: string | null;
  readonly figure: string;
  readonly sub: string;
}): JSX.Element {
  const { t } = useLocalization();
  const valuesFor = (group: OverviewGroup): ValuesProps => {
    const chosen = filter[group] ?? [];
    return { values: valuesOf(group), chosen, noteOf: (id) => noteOf(group, id), onToggle: (id) => onFilter({ ...filter, [group]: chosen.includes(id) ? chosen.filter((one) => one !== id) : [...chosen, id] }) };
  };
  return (
    <header className="team-picks">
      {groups.length > 1 ? (
        <Select label={t(BY_KEYS[by])} trigger={<>{BY}<span>{t(BY_KEYS[by])}</span>{DOWN}</>}>
          {({ close }) => groups.map((group) => (
            <button key={group} type="button" role="menuitemradio" aria-checked={group === by} onClick={() => { onBy(group); close(); }}>
              <span className="team-week-menu__name">{t(BY_KEYS[group])}</span>{group === by ? CHECK : null}
            </button>
          ))}
        </Select>
      ) : null}
      <Select label={t("team.confirmed.overview.filter")} trigger={<>{FILTER}<span>{t("team.confirmed.overview.filter")}</span>{DOWN}</>}>
        {({ box }) => <FilterMenu box={box} groups={groups} filter={filter} valuesFor={valuesFor} />}
      </Select>
      {groups.map((group) => {
        const chosen = filter[group];
        if (!chosen) return null;
        const first = valuesOf(group).find((value) => value.id === chosen[0])?.name ?? "";
        const text = chosen.length > 1 ? t("team.confirmed.overview.filterMore", { name: first, count: chosen.length - 1 }) : first;
        return (
          <span className="team-pick-chip" key={group}>
            <Select className="team-pick-chip__name" label={t(NAME_KEYS[group]) + ": " + text} trigger={<span title={text}>{text}</span>}>{() => <Values {...valuesFor(group)} />}</Select>
            <button type="button" className="team-pick-chip__drop" aria-label={t("team.confirmed.overview.clear", { name: t(NAME_KEYS[group]) })} onClick={() => onFilter({ ...filter, [group]: [] })}>{CLOSE}</button>
          </span>
        );
      })}
      <p className="team-picks__sum">{name ? <span className="team-picks__name" title={name}>{name}</span> : null}<strong>{figure}</strong>{sub ? <span title={sub}>{sub}</span> : null}</p>
    </header>
  );
}
