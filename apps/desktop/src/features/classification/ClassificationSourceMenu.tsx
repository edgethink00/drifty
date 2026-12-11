import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import type { ActivityCategory, ProductivityLabel } from "@drifty/domain";
import { CATEGORY_COLORS, PRODUCTIVITY_COLORS } from "../../lib/activityLabels";
import { useLocalization } from "../localization/LocalizationContext";
import { localizedCategoryLabel, localizedProductivityLabel } from "../localization/activityTranslations";
import { useCategoryChoices, useDeletedCategories, useProductivityChoices } from "../settings/categoryCustomizationStore";
import { SOURCE_MENU_MARGIN, sourceMenuPlacement, type SourceMenuAnchor, type SourceMenuPlacement } from "./classificationSourceActions";

/** Wide enough for the category names, and for Focus · Neutral · Drift on one row in English. */
export const SOURCE_MENU_SUBMENU_WIDTH = 232;
/** How long the classification list stays while the pointer crosses a sibling on its way there. */
const SUBMENU_CLOSE_DELAY_MS = 260;

/** One pick from the classification list: a category, or a productivity. */
export type ClassificationSourceChange =
  | { readonly kind: "category"; readonly category: ActivityCategory }
  | { readonly kind: "productivity"; readonly productivity: ProductivityLabel };

type ClassificationSourceMenuProps = {
  readonly sourceLabel: string;
  readonly anchor: SourceMenuAnchor;
  /** A key opened the menu, so focus starts on its first item. */
  readonly focusFirst: boolean;
  readonly currentCategory: ActivityCategory;
  /** Null when the source's time is split across productivities. */
  readonly currentProductivity: ProductivityLabel | null;
  /** How far a change reaches ("Applies to 14 past … records and future ones"), once known. */
  readonly scope: string | null;
  readonly onChange: (change: ClassificationSourceChange) => void;
  readonly onDelete: () => void;
  /** restoreFocus is true when the menu closes from the keyboard. */
  readonly onClose: (restoreFocus: boolean) => void;
};

const iconProps = {
  viewBox: "0 0 16 16",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.4,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

function items(container: HTMLElement | null, level: "top" | "sub"): HTMLElement[] {
  const selector = level === "top"
    ? ':scope > [role="menuitem"]:not(:disabled), :scope > .classification-source-menu__move > [role="menuitem"]'
    : '[role="menuitemradio"]:not(:disabled)';
  return Array.from(container?.querySelectorAll<HTMLElement>(selector) ?? []);
}

function CheckGlyph() {
  return <svg className="classification-source-menu__check" {...iconProps}><path d="m3.5 8.4 2.9 2.9 6.1-6.6" /></svg>;
}

/**
 * The menu a source row opens on right-click or from its "…" button: classify
 * the whole site or app (its category, or its productivity), or delete its
 * records. A pick saves the same rule the pencil editor saves.
 */
export function ClassificationSourceMenu({
  sourceLabel,
  anchor,
  focusFirst,
  currentCategory,
  currentProductivity,
  scope,
  onChange,
  onDelete,
  onClose,
}: ClassificationSourceMenuProps) {
  const { t } = useLocalization();
  const menuRef = useRef<HTMLDivElement>(null);
  const submenuRef = useRef<HTMLDivElement>(null);
  const moveRef = useRef<HTMLButtonElement>(null);
  const closeTimer = useRef<number | null>(null);
  const focusSubmenuOnOpen = useRef(false);
  const [placement, setPlacement] = useState<SourceMenuPlacement | null>(null);
  const [submenuOpen, setSubmenuOpen] = useState(false);
  // How far the list moves up so its end stays inside a short window.
  const [submenuLift, setSubmenuLift] = useState(0);
  const categoryChoices = useCategoryChoices();
  const deletedCategories = useDeletedCategories();
  const productivityChoices = useProductivityChoices();
  const categories = categoryChoices.filter((category) => category !== "unknown" && !deletedCategories.has(category));

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    // offsetWidth/Height ignore the entry animation's scale.
    setPlacement(sourceMenuPlacement(
      anchor,
      { width: menu.offsetWidth, height: menu.offsetHeight },
      SOURCE_MENU_SUBMENU_WIDTH,
      { width: window.innerWidth, height: window.innerHeight },
    ));
  }, [anchor]);

  useLayoutEffect(() => {
    const submenu = submenuRef.current;
    if (!submenuOpen || !submenu || !moveRef.current) {
      setSubmenuLift(0);
      return;
    }
    const top = moveRef.current.getBoundingClientRect().top;
    const overflow = top + submenu.offsetHeight - (window.innerHeight - SOURCE_MENU_MARGIN);
    setSubmenuLift(Math.max(0, Math.min(overflow, top - SOURCE_MENU_MARGIN)));
  }, [submenuOpen, placement, scope]);

  useEffect(() => {
    if (!placement || !focusFirst) return;
    items(menuRef.current, "top")[0]?.focus({ preventScroll: true });
    // Only the first placement decides where focus starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placement === null]);

  useEffect(() => {
    if (!submenuOpen || !focusSubmenuOnOpen.current) return;
    focusSubmenuOnOpen.current = false;
    items(submenuRef.current, "sub")[0]?.focus({ preventScroll: true });
  }, [submenuOpen]);

  useEffect(() => () => {
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
  }, []);

  const cancelSubmenuClose = () => {
    if (closeTimer.current === null) return;
    window.clearTimeout(closeTimer.current);
    closeTimer.current = null;
  };
  const scheduleSubmenuClose = () => {
    cancelSubmenuClose();
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = null;
      setSubmenuOpen(false);
    }, SUBMENU_CLOSE_DELAY_MS);
  };

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target instanceof Node ? event.target : null;
      if (target && menuRef.current?.contains(target)) return;
      onClose(false);
    };
    // The menu is fixed where it opened; scrolling the list leaves it behind.
    const handleScroll = (event: Event) => {
      if (event.target instanceof Node && menuRef.current?.contains(event.target)) return;
      onClose(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      const inSubmenu = Boolean(submenuRef.current?.contains(document.activeElement));
      const levelItems = items(inSubmenu ? submenuRef.current : menuRef.current, inSubmenu ? "sub" : "top");
      const index = levelItems.indexOf(document.activeElement as HTMLElement);
      let next: HTMLElement | undefined;
      switch (event.key) {
        case "Escape":
          event.preventDefault();
          event.stopPropagation();
          if (inSubmenu) {
            setSubmenuOpen(false);
            moveRef.current?.focus({ preventScroll: true });
            return;
          }
          onClose(true);
          return;
        case "Tab":
          event.preventDefault();
          onClose(true);
          return;
        case "ArrowLeft":
          if (!inSubmenu) return;
          event.preventDefault();
          event.stopPropagation();
          setSubmenuOpen(false);
          moveRef.current?.focus({ preventScroll: true });
          return;
        case "ArrowRight":
          if (inSubmenu || document.activeElement !== moveRef.current) return;
          event.preventDefault();
          event.stopPropagation();
          focusSubmenuOnOpen.current = true;
          if (submenuOpen) items(submenuRef.current, "sub")[0]?.focus({ preventScroll: true });
          else setSubmenuOpen(true);
          return;
        case "ArrowDown":
          next = levelItems[index < 0 ? 0 : (index + 1) % levelItems.length];
          break;
        case "ArrowUp":
          next = levelItems[index < 0 ? levelItems.length - 1 : (index - 1 + levelItems.length) % levelItems.length];
          break;
        case "Home":
          next = levelItems[0];
          break;
        case "End":
          next = levelItems[levelItems.length - 1];
          break;
        default:
          return;
      }
      event.preventDefault();
      event.stopPropagation();
      next?.focus({ preventScroll: true });
    };
    const close = () => onClose(false);
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("scroll", handleScroll, true);
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("scroll", handleScroll, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
    };
  }, [onClose, submenuOpen]);

  // One highlight, like a native menu: the pointer moves focus with it.
  const followPointer = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (document.activeElement !== event.currentTarget) event.currentTarget.focus({ preventScroll: true });
  };

  const style: CSSProperties = {
    left: placement?.left ?? 0,
    top: placement?.top ?? 0,
    visibility: placement ? undefined : "hidden",
    transformOrigin: placement?.origin,
  };

  return (
    <div
      ref={menuRef}
      className="classification-source-menu"
      role="menu"
      aria-label={t("classification.sourceMenu.label", { name: sourceLabel })}
      data-submenu-side={placement?.submenuSide ?? "right"}
      style={style}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div
        className="classification-source-menu__move"
        onPointerEnter={() => {
          cancelSubmenuClose();
          setSubmenuOpen(true);
        }}
        onPointerLeave={scheduleSubmenuClose}
      >
        <button
          ref={moveRef}
          type="button"
          role="menuitem"
          tabIndex={-1}
          aria-haspopup="menu"
          aria-expanded={submenuOpen}
          data-open={String(submenuOpen)}
          onPointerMove={followPointer}
          onClick={() => {
            focusSubmenuOnOpen.current = true;
            setSubmenuOpen(true);
          }}
        >
          <svg {...iconProps}><path d="M2.5 5.5v-1a1 1 0 0 1 1-1h3l1.4 1.5h4.6a1 1 0 0 1 1 1v6.5a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1V10" /><path d="M1.8 8h6.4M6.4 6.1 8.3 8l-1.9 1.9" /></svg>
          <span className="classification-source-menu__label">{t("classification.sourceMenu.reclassify")}</span>
          <svg className="classification-source-menu__chevron" {...iconProps}><path d="m6.5 4 4 4-4 4" /></svg>
        </button>
        {submenuOpen ? (
          <div
            ref={submenuRef}
            className="classification-source-menu__submenu"
            role="menu"
            aria-label={t("classification.sourceMenu.reclassify")}
            style={{ width: SOURCE_MENU_SUBMENU_WIDTH, "--submenu-lift": `${submenuLift}px` } as CSSProperties}
          >
            <div className="classification-source-menu__group" role="group" aria-label={t("common.category")}>
              {categories.map((category) => {
                const current = category === currentCategory;
                return (
                  <button
                    key={category}
                    type="button"
                    role="menuitemradio"
                    tabIndex={-1}
                    aria-checked={current}
                    disabled={current}
                    onPointerMove={followPointer}
                    onClick={() => onChange({ kind: "category", category })}
                  >
                    <i className="classification-source-menu__dot" style={{ background: CATEGORY_COLORS[category] }} aria-hidden="true" />
                    <span className="classification-source-menu__label">{localizedCategoryLabel(category, t)}</span>
                    {current ? <CheckGlyph /> : null}
                  </button>
                );
              })}
            </div>
            <div className="classification-source-menu__separator" role="separator" />
            {/* Three choices fit one row of chips, which keeps the list short; long
                or renamed levels wrap to a second row instead of being cut. */}
            <div className="classification-source-menu__group classification-source-menu__group--chips" role="group" aria-label={t("common.productivity")}>
              <span className="classification-source-menu__group-label" aria-hidden="true">{t("common.productivity")}</span>
              <div className="classification-source-menu__chips">
                {productivityChoices.map((productivity) => {
                  const current = productivity === currentProductivity;
                  return (
                    <button
                      key={productivity}
                      type="button"
                      role="menuitemradio"
                      tabIndex={-1}
                      aria-checked={current}
                      disabled={current}
                      onPointerMove={followPointer}
                      onClick={() => onChange({ kind: "productivity", productivity })}
                    >
                      <i className="classification-source-menu__dot" style={{ background: PRODUCTIVITY_COLORS[productivity] }} aria-hidden="true" />
                      <span className="classification-source-menu__label">{localizedProductivityLabel(productivity, t)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            {scope ? <p className="classification-source-menu__scope">{scope}</p> : null}
          </div>
        ) : null}
      </div>
      <div className="classification-source-menu__separator" role="separator" />
      <button
        type="button"
        role="menuitem"
        tabIndex={-1}
        className="danger"
        onPointerEnter={scheduleSubmenuClose}
        onPointerMove={followPointer}
        onClick={onDelete}
      >
        <svg {...iconProps}><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.1a1 1 0 0 0 1 .9h3.8a1 1 0 0 0 1-.9l.6-8.1" /></svg>
        <span className="classification-source-menu__label">{t("classification.sourceMenu.delete")}</span>
      </button>
    </div>
  );
}
