import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { DeviceTimelineFilter } from "@drifty/domain";
import { AnchoredPresence } from "../../components/AnchoredPresence";
import "./device-filter-menu.css";

export type DeviceFilterOption = {
  readonly value: DeviceTimelineFilter;
  readonly label: string;
  /** This device's own focus for the period, already formatted. */
  readonly focus?: string;
};

/** Where the choice of one computer lives on Day and Week. The three placements are being compared. */
export type DeviceFilterPlacement = "title" | "bar" | "panel";

type DeviceFilterMenuProps = {
  readonly placement: DeviceFilterPlacement;
  readonly ariaLabel: string;
  readonly options: readonly DeviceFilterOption[];
  readonly value: DeviceTimelineFilter;
  readonly onChange: (value: DeviceTimelineFilter) => void;
  readonly children: ReactNode;
};

const CHECK = <svg className="device-filter__check" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 6.4 4.8 9 10 3.2" /></svg>;
const CARET = <svg className="device-filter__caret" viewBox="0 0 16 16" aria-hidden="true"><path d="m4.5 6.5 3.5 3.5 3.5-3.5" /></svg>;

export function DeviceFilterMenu({ placement, ariaLabel, options, value, onChange, children }: DeviceFilterMenuProps) {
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
    <div ref={rootRef} className={"device-filter device-filter--" + placement} data-filtered={value !== "all" || undefined} onKeyDown={onKeyDown}
      onBlur={(event) => { if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
      <button ref={triggerRef} type="button" className="device-filter__trigger" aria-label={ariaLabel + ": " + selected?.label}
        aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined} onClick={() => setOpen(!open)}>
        {children}
        {CARET}
      </button>
      <AnchoredPresence>{open ? (
        <div ref={menuRef} id={menuId} role="menu" aria-label={ariaLabel} className="settings-select-control__menu device-filter__list">
          {options.map((option) => (
            <button key={option.value} type="button" role="menuitemradio" aria-checked={option.value === value} className="settings-select-control__option"
              onClick={() => { onChange(option.value); close(); }}>
              {CHECK}
              <span className="device-filter__name" title={option.label}>{option.label}</span>
              {option.focus ? <span className="device-filter__focus">{option.focus}</span> : null}
            </button>
          ))}
        </div>
      ) : null}</AnchoredPresence>
    </div>
  );
}
