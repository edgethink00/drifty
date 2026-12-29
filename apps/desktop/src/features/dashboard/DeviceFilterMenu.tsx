import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import type { DeviceTimelineFilter } from "@drifty/domain";
import { AnchoredPresence } from "../../components/AnchoredPresence";
import { useLocalization } from "../localization/LocalizationContext";
import "./device-filter-menu.css";

export type DeviceFilter = {
  readonly options: readonly { readonly value: DeviceTimelineFilter; readonly label: string; readonly title?: string }[];
  readonly value: DeviceTimelineFilter;
  readonly onChange: (value: DeviceTimelineFilter) => void;
  /** One choice's own focus for the period. Asked only while the list is open. */
  readonly focusFor?: (value: DeviceTimelineFilter) => string;
};

const CHECK = <svg className="device-filter__check" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 6.4 4.8 9 10 3.2" /></svg>;
const CARET = <svg className="device-filter__caret" viewBox="0 0 16 16" aria-hidden="true"><path d="m4.5 6.5 3.5 3.5 3.5-3.5" /></svg>;

// Review only: ?menu=now|large|columns|caret compares how the list meets the headline.
const DESIGN = (typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("menu")) ?? "now";
const COLUMNS = DESIGN === "columns" || DESIGN === "large";

/** Day and Week's headline, which opens the choice of one computer and then states its time. */
export function DeviceFilterMenu({ options, value, onChange, focusFor, headline, children }: DeviceFilter & {
  readonly headline: string;
  readonly children: ReactNode;
}) {
  const { t } = useLocalization();
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [byKeyboard, setByKeyboard] = useState(false);
  // The list's columns stand under the headline's own words, in the order the language puts them.
  const [columns, setColumns] = useState<{ readonly second: number; readonly timeFirst: boolean } | null>(null);
  useLayoutEffect(() => {
    if (!open || !COLUMNS) return;
    const head = triggerRef.current?.querySelector<HTMLElement>(".device-filter__headline");
    const parts = head ? [...head.children] as HTMLElement[] : [];
    setColumns(parts.length === 2 ? { second: parts[1]!.getBoundingClientRect().left - head!.getBoundingClientRect().left, timeFirst: parts[0]!.classList.contains("dashboard-page-head__focus-value") } : null);
  }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    menuRef.current?.querySelector<HTMLElement>("[aria-checked=true]")?.focus({ preventScroll: true });
    const closeOutside = (event: globalThis.PointerEvent) => {
      if (!(event.target instanceof Node && rootRef.current?.contains(event.target))) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);
  const close = () => {
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!open) return;
    if (event.key.startsWith("Arrow")) setByKeyboard(true);
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const rows = [...(menuRef.current?.querySelectorAll<HTMLElement>("button") ?? [])];
    const at = rows.indexOf(document.activeElement as HTMLElement);
    rows[(at + (event.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length]?.focus({ preventScroll: true });
  };
  const selected = options.find((option) => option.value === value) ?? options[0];
  return (
    <div ref={rootRef} className={"device-filter device-filter--" + DESIGN + (COLUMNS ? " device-filter--columns" : "")} data-keyboard={byKeyboard || undefined} data-columns={columns ? (columns.timeFirst ? "time" : "name") : undefined}
      style={columns ? { "--second": `${columns.second}px` } as CSSProperties : undefined} onKeyDown={onKeyDown}
      onBlur={(event) => { if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
      <button ref={triggerRef} type="button" className="device-filter__trigger" aria-label={`${headline}. ${t("dashboard.deviceFilter")}: ${selected?.label}`}
        aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined} onClick={(event) => { setByKeyboard(event.detail === 0); setOpen(!open); }}>
        <span className="device-filter__headline">{children}</span>
        {value === "all" ? null : <span className="device-filter__scope" title={selected?.label}>{selected?.label}</span>}
        {DESIGN === "caret" ? <span className="device-filter__knob">{CARET}</span> : CARET}
      </button>
      <AnchoredPresence>{open ? (
        <div ref={menuRef} id={menuId} role="menu" aria-label={t("dashboard.deviceFilter")} className="settings-select-control__menu device-filter__list">
          {options.map((option) => (
            <button key={option.value} type="button" role="menuitemradio" aria-checked={option.value === value} className="settings-select-control__option"
              onClick={() => { onChange(option.value); close(); }}>
              {COLUMNS ? null : CHECK}
              <span className="device-filter__name" title={option.title ?? option.label}>{option.label}</span>
              {focusFor ? <span className="device-filter__focus">{focusFor(option.value)}</span> : null}
              {COLUMNS ? CHECK : null}
            </button>
          ))}
        </div>
      ) : null}</AnchoredPresence>
    </div>
  );
}
