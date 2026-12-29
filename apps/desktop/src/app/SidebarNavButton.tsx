import { NavIcon } from "./AppShell";
import type { NavIconType } from "./navigation";

export function SidebarNavButton({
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
