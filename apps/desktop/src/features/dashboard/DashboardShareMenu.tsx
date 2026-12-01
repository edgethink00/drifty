import { useEffect, useRef, useState } from "react";
import { useDismissOnOutsidePress } from "../../lib/useDismissOnOutsidePress";
import { useLocalization } from "../localization/LocalizationContext";

type DashboardShareMenuProps = {
  readonly disabled?: boolean;
  readonly onShare: () => void;
};

export function DashboardShareMenu({ disabled, onShare }: DashboardShareMenuProps) {
  const { t } = useLocalization();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const item = useRef<HTMLButtonElement>(null);
  const label = t("dashboard.actions.more");

  useDismissOnOutsidePress(open, () => setOpen(false), [anchor], {
    containEscape: true,
    returnFocusTo: trigger,
  });
  useEffect(() => {
    if (open) item.current?.focus({ preventScroll: true });
  }, [open]);

  return (
    <div
      className="dashboard-share-menu"
      ref={anchor}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="app-btn app-btn--quiet app-btn--compact app-btn--icon dashboard-share-menu__trigger"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((previous) => !previous)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
            item.current?.focus({ preventScroll: true });
          }
        }}
      >
        <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          <circle cx="3" cy="8" r="1.3" />
          <circle cx="8" cy="8" r="1.3" />
          <circle cx="13" cy="8" r="1.3" />
        </svg>
      </button>
      {open ? (
        <div className="dashboard-share-menu__popup" role="menu" aria-label={label}>
          <button
            ref={item}
            type="button"
            role="menuitem"
            aria-haspopup="dialog"
            tabIndex={-1}
            onClick={() => {
              trigger.current?.focus({ preventScroll: true });
              setOpen(false);
              onShare();
            }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 3v12m-4-8.5L12 3l4 3.5M6.5 10H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2h-.5" />
            </svg>
            {t("dashboard.actions.shareSummary")}
          </button>
        </div>
      ) : null}
    </div>
  );
}
