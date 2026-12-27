import { createContext, useContext } from "react";
import { shiftIsoDate } from "@drifty/domain";
import { DateJumpCalendar } from "../../components/DateJumpCalendar";
import { NavChevronIcon } from "../../components/NavChevronIcon";
import { useLocalization } from "../localization/LocalizationContext";
import { resolveInitialStartOfWeek } from "../settings/settingsStorage";
import { briefDayLabel } from "./useMorningBrief";

/**
 * Stepping through the briefing's mornings, as the Calendar's own header does (owner, 2026-12-08):
 * the title's date opens a month to jump to a morning, and ‹ Today › at the header's right end steps
 * a morning at a time. Mornings without a list are reachable too, back to the oldest kept.
 */
export type BriefDayNav = {
  /** The morning shown. */
  readonly day: string;
  readonly today: string;
  readonly earliest: string;
  readonly go: (day: string) => void;
};

export const BriefDayNavContext = createContext<BriefDayNav | null>(null);

/** The header's title: the morning's date, which opens the month when the briefing can step, then 브리핑. */
export function BriefDayTitle({ morning }: { readonly morning: string }) {
  const nav = useContext(BriefDayNavContext);
  const { effectiveLanguage, t } = useLocalization();
  const label = briefDayLabel(morning, effectiveLanguage);
  if (!nav) return <h2 className="morning-brief__headline">{t("brief.header.title", { date: label })}</h2>;
  const [before, after] = t("brief.header.title", { date: "\u0001" }).split("\u0001");
  return (
    <h2 className="morning-brief__headline sb-daytitle" data-nav="pick">
      {before}
      <DateJumpCalendar label={label} picker={{ unit: "day", selectedDay: nav.day, today: nav.today, firstDay: nav.earliest, startOfWeek: resolveInitialStartOfWeek(), onPick: nav.go }} />
      {after}
    </h2>
  );
}

/** ‹ Today › at the header's right end, the Calendar's own control. */
export function BriefDayControl() {
  const nav = useContext(BriefDayNavContext);
  const { t } = useLocalization();
  if (!nav) return null;
  return (
    <div className="day-nav sb-daynav">
      <button className="app-btn app-btn--quiet app-btn--compact app-btn--icon day-nav__step" type="button" data-nav="previous" aria-label={t("dashboard.today.previousDay")} disabled={nav.day <= nav.earliest} onClick={() => nav.go(shiftIsoDate(nav.day, -1))}><NavChevronIcon direction="left" /></button>
      <button className="app-btn app-btn--quiet app-btn--compact day-nav__today" type="button" data-nav="today" disabled={nav.day >= nav.today} onClick={() => nav.go(nav.today)}>{t("common.today")}</button>
      <button className="app-btn app-btn--quiet app-btn--compact app-btn--icon day-nav__step" type="button" data-nav="next" aria-label={t("dashboard.today.nextDay")} disabled={nav.day >= nav.today} onClick={() => nav.go(shiftIsoDate(nav.day, 1))}><NavChevronIcon direction="right" /></button>
    </div>
  );
}

