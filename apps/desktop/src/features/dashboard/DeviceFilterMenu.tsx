import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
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
    <div ref={rootRef} className="device-filter" onKeyDown={onKeyDown}
      onBlur={(event) => { if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
      <button ref={triggerRef} type="button" className="device-filter__trigger" aria-label={`${headline}. ${t("dashboard.deviceFilter")}: ${selected?.label}`}
        aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined} onClick={() => setOpen(!open)}>
        <span className="device-filter__headline">{children}</span>
        {value === "all" ? null : <span className="device-filter__scope" title={selected?.label}>{selected?.label}</span>}
        {CARET}
      </button>
      <AnchoredPresence>{open ? (
        <div ref={menuRef} id={menuId} role="menu" aria-label={t("dashboard.deviceFilter")} className="settings-select-control__menu device-filter__list">
          {options.map((option) => (
            <button key={option.value} type="button" role="menuitemradio" aria-checked={option.value === value} className="settings-select-control__option"
              onClick={() => { onChange(option.value); close(); }}>
              {CHECK}
              <span className="device-filter__name" title={option.title ?? option.label}>{option.label}</span>
              {focusFor ? <span className="device-filter__focus">{focusFor(option.value)}</span> : null}
            </button>
          ))}
        </div>
      ) : null}</AnchoredPresence>
    </div>
  );
}
