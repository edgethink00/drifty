import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useLocalization } from "../localization/LocalizationContext";
import type { DeviceFilter } from "./DeviceFilterMenu";
import "./device-pick.css";

// Review only: ?pick=now|inline|line|icons|panel compares ways to choose one computer.
export const PICK = (typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("pick")) ?? "now";

const ALL = <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.5" y="4" width="11" height="8" rx="1.5" /><path d="M16 7.5h.5a1 1 0 0 1 1 1V15a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1v-.5" /></svg>;
const LAPTOP = <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="4" y="4.5" width="12" height="8.5" rx="1.5" /><path d="M2.5 15.5h15" /></svg>;
const DESKTOP = <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.5" y="3.5" width="15" height="10" rx="1.5" /><path d="M10 13.5v3M7 16.5h6" /></svg>;
const CLOSE = <svg className="dp-close" viewBox="0 0 12 12" aria-hidden="true"><path d="m3 3 6 6M9 3 3 9" /></svg>;
const glyph = (value: string, label: string) => value === "all" ? ALL : value === "local" || /book|laptop/i.test(label) ? LAPTOP : DESKTOP;

function useOpen() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    root.current?.querySelector<HTMLElement>("[aria-checked=true]")?.focus({ preventScroll: true });
    const away = (event: globalThis.PointerEvent) => { if (!(event.target instanceof Node && root.current?.contains(event.target))) setOpen(false); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  const onKeyDown = (event: KeyboardEvent) => { if (open && event.key === "Escape") { event.stopPropagation(); setOpen(false); root.current?.querySelector("button")?.focus(); } };
  return { open, setOpen, root, onKeyDown };
}

function Choices({ devices, className, icons = false, onPeek, onPicked }: { readonly devices: DeviceFilter; readonly className: string; readonly icons?: boolean; readonly onPeek?: (value: DeviceFilter["value"] | null) => void; readonly onPicked?: () => void }) {
  const { t } = useLocalization();
  return (
    <span className={className} role="radiogroup" aria-label={t("dashboard.deviceFilter")}>
      {devices.options.map((option) => (
        <button key={option.value} type="button" role="radio" aria-checked={option.value === devices.value} aria-label={option.label}
          title={devices.focusFor ? `${option.label} · ${devices.focusFor(option.value)}` : option.label}
          onMouseEnter={() => onPeek?.(option.value)} onMouseLeave={() => onPeek?.(null)} onFocus={() => onPeek?.(option.value)} onBlur={() => onPeek?.(null)}
          onClick={() => { devices.onChange(option.value); onPicked?.(); }}>
          {icons ? glyph(option.value, option.label) : null}
          {!icons || (option.value === devices.value && option.value !== "all") ? <span className="dp-name">{option.label}</span> : null}
        </button>
      ))}
    </span>
  );
}

export function DevicePickTitle({ devices, value, children }: { readonly devices: DeviceFilter; readonly value: ReactNode; readonly children: ReactNode }) {
  const { t } = useLocalization();
  const [peek, setPeek] = useState<DeviceFilter["value"] | null>(null);
  const { open, setOpen, root, onKeyDown } = useOpen();
  const label = devices.options.find((option) => option.value === devices.value)?.label;
  const filtered = devices.value !== "all";
  if (PICK === "inline") return (
    <span ref={root} className="dp dp-inline" data-open={open || undefined} onKeyDown={onKeyDown}>
      {open ? <>
        <span className="dp-peek dashboard-page-head__focus-value">{devices.focusFor ? devices.options.map((option) => <span key={option.value} data-on={option.value === (peek ?? devices.value) || undefined}>{devices.focusFor!(option.value)}</span>) : value}</span>
        <Choices devices={devices} className="dp-seg" onPeek={setPeek} onPicked={() => { setPeek(null); setOpen(false); }} />
      </> : (
        <button type="button" className="dp-hit" aria-expanded={false} onClick={() => setOpen(true)}>
          <span className="dp-words">{children}</span>{filtered ? <span className="dp-scope">{label}</span> : null}
          <svg className="dp-caret" viewBox="0 0 16 16" aria-hidden="true"><path d="m6.5 4.5 3.5 3.5-3.5 3.5" /></svg>
        </button>
      )}
    </span>
  );
  if (PICK === "icons") return <span className="dp dp-icons"><span className="dp-words">{children}</span><Choices devices={devices} className="dp-iconset" icons /></span>;
  if (PICK === "line") return (
    <span className="dp dp-line-head"><span className="dp-words">{children}</span>
      <span className="dp-line" role="group" aria-label={t("dashboard.deviceFilter")}>
        {devices.options.slice(1).map((option) => (
          <button key={option.value} type="button" aria-pressed={option.value === devices.value} title={option.label} onClick={() => devices.onChange(option.value === devices.value ? "all" : option.value)}>
            <span className="dp-name">{option.label}</span>{devices.focusFor ? <span className="dp-time">{devices.focusFor(option.value)}</span> : null}{option.value === devices.value ? CLOSE : null}
          </button>
        ))}
      </span>
    </span>
  );
  // panel: the choice lives in the Breakdown; the headline only says that it is on, and undoes it.
  return <span className="dp dp-panelhead"><span className="dp-words">{children}</span>{filtered ? <button type="button" className="dp-clear" aria-label={t("dashboard.allDevices")} onClick={() => devices.onChange("all")}><span className="dp-name">{label}</span>{CLOSE}</button> : null}</span>;
}

/** Breakdown section: each computer's focus, in the rows Categories uses. A second press returns to all. */
export function DevicePickSection({ devices }: { readonly devices?: DeviceFilter }) {
  const { effectiveLanguage } = useLocalization();
  if (PICK !== "panel" || !devices?.focusFor) return null;
  const { focusFor } = devices;
  return (
    <div className="flow-compact-split-chart__panel dp-section">
      <div className="flow-compact-split-chart__head"><span className="label-mono">{effectiveLanguage === "ko" ? "기기별 집중" : effectiveLanguage === "de" ? "Fokus nach Gerät" : "Focus by device"}</span><strong>{focusFor("all")}</strong></div>
      <div className="dp-rows">
        {devices.options.slice(1).map((option) => (
          <button key={option.value} type="button" aria-pressed={option.value === devices.value} onClick={() => devices.onChange(option.value === devices.value ? "all" : option.value)}>
            {glyph(option.value, option.label)}<span className="dp-name" title={option.label}>{option.label}</span><span className="dp-time">{focusFor(option.value)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
