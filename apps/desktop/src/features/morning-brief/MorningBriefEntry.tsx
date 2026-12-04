import { useEffect, useRef, useState } from "react";
import { useLocalization } from "../localization/LocalizationContext";
import { closesIntoButton, resolveBriefMotion } from "./briefMotion";
import type { BriefDay } from "./briefTypes";
import "./morningBrief.css";

/** Opens today's list from the Calendar header: a resume arrow and how many things are still left. */
export function MorningBriefEntry({ active, unseen, brief, onOpen }: {
  readonly active: boolean;
  readonly unseen: boolean;
  /** Today's list once it is ready and on, otherwise null. */
  readonly brief: BriefDay | null;
  readonly onOpen: () => void;
}) {
  const { t } = useLocalization();
  const label = t("brief.nav");
  // When the sheet closes back into the button, the button answers once, so people see where it went.
  const wasActive = useRef(active);
  const [landed, setLanded] = useState(false);
  useEffect(() => {
    if (wasActive.current && !active && closesIntoButton(resolveBriefMotion())) {
      setLanded(true);
      const timer = window.setTimeout(() => setLanded(false), 700);
      wasActive.current = active;
      return () => window.clearTimeout(timer);
    }
    wasActive.current = active;
    return undefined;
  }, [active]);
  const items = brief?.items ?? [];
  // What is still left: items not yet marked done or not useful.
  const left = items.filter((_, index) => {
    const feedback = brief?.feedback[String(index + 1)];
    return feedback !== "done" && feedback !== "not_useful";
  }).length;
  const leftText = brief === null ? null : left === 0 ? t("brief.header.countNone") : left === 1 ? t("brief.header.countOne") : t("brief.header.count", { count: String(left) });
  const accessible = leftText ? label + " · " + leftText : label;
  return (
    <button
      type="button"
      className="morning-brief__entry"
      data-count={left > 0 ? true : undefined}
      data-landed={landed || undefined}
      aria-label={accessible}
      aria-pressed={active}
      title={accessible}
      onClick={onOpen}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" width={16} height={16} aria-hidden="true">
        <path d="M4 5v6a4 4 0 0 0 4 4h11" />
        <path d="m15 11 4 4-4 4" />
      </svg>
      {left > 0 ? <span className="morning-brief__entry-number" aria-hidden="true">{left}</span> : null}
      {unseen && left === 0 ? <span className="morning-brief__entry-dot" aria-hidden="true" /> : null}
    </button>
  );
}
