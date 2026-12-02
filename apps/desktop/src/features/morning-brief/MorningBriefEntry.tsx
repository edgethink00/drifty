import { useEffect, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { useLocalization } from "../localization/LocalizationContext";
import type { BriefEntryStyle } from "./briefEntryStyle";
import type { BriefDay } from "./briefTypes";
import "./morningBrief.css";

const ICONS: Record<BriefEntryStyle["icon"], JSX.Element> = {
  list: <><path d="m4 6.5 1.5 1.5L8 5.5" /><path d="M11 7h9M11 12h9M11 17h6M5 12h2M5 17h2" /></>,
  resume: <><path d="M4 5v6a4 4 0 0 0 4 4h11" /><path d="m15 11 4 4-4 4" /></>,
  clipboard: <><rect x="5" y="4.5" width="14" height="16" rx="2" /><path d="M9 4.5V3.5h6v1" /><path d="m9 13 2 2 4-4.5" /></>,
  inbox: <><path d="M4 13.5 6.5 5h11l2.5 8.5V19H4z" /><path d="M4 13.5h4.5a3.5 3.5 0 0 0 7 0H20" /></>,
  coffee: <><path d="M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z" /><path d="M16 10.5h1.5a2.5 2.5 0 0 1 0 5H16" /><path d="M9 3.5c-.6.8-.6 1.7 0 2.5M12.5 3.5c-.6.8-.6 1.7 0 2.5" /></>,
  bubble: <><path d="M5 5h14v10h-8l-4 4v-4H5z" /><path d="m10 10 2 2 3-3.5" /></>,
  flag: <><path d="M6 20V4.5" /><path d="M6 5h11l-2.5 4L17 13H6" /></>,
  bookmark: <><path d="M7 4h10v16l-5-3.5L7 20z" /></>,
};

/** Opens today's list from the Calendar header: one icon, and what is still left. */
export function MorningBriefEntry({ look, active, unseen, brief, onOpen }: {
  readonly look: BriefEntryStyle;
  readonly active: boolean;
  readonly unseen: boolean;
  /** Today's list once it is ready and on, otherwise null. */
  readonly brief: BriefDay | null;
  readonly onOpen: () => void;
}) {
  const { t } = useLocalization();
  const label = t("brief.nav");
  const items = brief?.items ?? [];
  // What is still left: items not yet marked done or not useful.
  const left = items.filter((_, index) => {
    const feedback = brief?.feedback[String(index + 1)];
    return feedback !== "done" && feedback !== "not_useful";
  }).length;
  const leftText = brief === null ? null : left === 0 ? t("brief.header.countNone") : left === 1 ? t("brief.header.countOne") : t("brief.header.count", { count: String(left) });
  const accessible = leftText ? label + " · " + leftText : label;
  const showNumber = left > 0 && (look.count === "badge" || look.count === "accent" || look.count === "inline");
  const showDot = unseen && (look.count === "dot" || !showNumber) && look.count !== "none";
  const target = usePlacementTarget(look.place);
  const button = (
    <button
      type="button"
      className="morning-brief__entry"
      data-chrome={look.chrome}
      data-count={look.count}
      data-place={look.place}
      data-shape={look.shape}
      style={{ "--brief-gap": look.gap + "px" } as CSSProperties}
      data-inline={look.count === "inline" && left > 0 ? true : undefined}
      aria-label={accessible}
      aria-pressed={active}
      title={accessible}
      onClick={onOpen}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" width={16} height={16} aria-hidden="true">
        {ICONS[look.icon]}
      </svg>
      {showNumber ? <span className="morning-brief__entry-number" aria-hidden="true">{left}</span> : null}
      {showDot ? <span className="morning-brief__entry-dot" aria-hidden="true" /> : null}
    </button>
  );
  if (look.place in REVIEW_TARGETS) return target ? createPortal(button, target) : null;
  return button;
}

/** Review only: places outside the header row, reached by moving the button there. */
const REVIEW_TARGETS: Partial<Record<BriefEntryStyle["place"], string>> = {
  title: ".dashboard-page-head__summary",
  "toolbar-start": ".flow-chart-head__controls",
  "toolbar-end": ".flow-chart-head__controls",
  panel: ".week-v2-side",
};

function usePlacementTarget(place: BriefEntryStyle["place"]): Element | null {
  const [target, setTarget] = useState<Element | null>(null);
  useEffect(() => {
    const selector = REVIEW_TARGETS[place];
    if (!selector) return;
    const find = () => setTarget(document.querySelector(selector));
    find();
    const observer = new MutationObserver(find);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [place]);
  return target;
}
