import { createContext, useContext } from "react";
import { shiftIsoDate } from "@drifty/domain";
import { NavChevronIcon } from "../../components/NavChevronIcon";
import { useLocalization } from "../localization/LocalizationContext";
import { DISPLAY_LANGUAGES } from "../localization/languageCatalog";
import { briefDayLabel } from "./useMorningBrief";

/** Stepping through the brief's days: today back to as far as lists are kept, days without a list included. */
export type BriefDayNav = {
  readonly day: string;
  readonly today: string;
  readonly earliest: string;
  readonly has: (day: string) => boolean;
  readonly go: (day: string) => void;
};

export const BriefDayNavContext = createContext<BriefDayNav | null>(null);

/**
 * Four review candidates for where the days are stepped (?briefNav=, dev server only):
 * calendar is the Calendar's own ‹ Today › control at the header's right end, kicker puts the
 * arrows beside the date over the headline, field is a date box, week is a strip of the week's
 * days with a dot on those that have a standup. The control sits rightmost so it stays put.
 */
export const BRIEF_NAV_VARIANTS = ["calendar", "kicker", "field", "week"] as const;
export type BriefNavVariant = (typeof BRIEF_NAV_VARIANTS)[number];

export function resolveBriefNav(search = typeof window === "undefined" ? "" : window.location.search, dev = import.meta.env.DEV): BriefNavVariant {
  const value = new URLSearchParams(search).get("briefNav");
  return dev && (BRIEF_NAV_VARIANTS as readonly string[]).includes(value ?? "") ? value as BriefNavVariant : "calendar";
}

const NAV_COPY = {
  ko: { previous: "이전 날", next: "다음 날", today: "오늘", has: "만들어 둠", none: "아직 없음", days: "날짜" },
  en: { previous: "Previous day", next: "Next day", today: "Today", has: "made", none: "not made yet", days: "Days" },
};

function useNavText() {
  const { effectiveLanguage, t } = useLocalization();
  const locale = DISPLAY_LANGUAGES.find((entry) => entry.value === effectiveLanguage)?.locale ?? "en-US";
  const at = (day: string) => {
    const [year, month, date] = day.split("-").map(Number);
    return new Date(year, month - 1, date);
  };
  const shortDay = new Intl.DateTimeFormat(locale, { month: "long", day: "numeric", weekday: "short" });
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "narrow" });
  return {
    c: effectiveLanguage === "ko" ? NAV_COPY.ko : NAV_COPY.en,
    kicker: (day: string) => t("brief.header.kicker", { date: briefDayLabel(day, effectiveLanguage) }),
    long: (day: string) => briefDayLabel(day, effectiveLanguage),
    short: (day: string) => shortDay.format(at(day)),
    weekday: (day: string) => weekday.format(at(day)),
    date: (day: string) => String(at(day).getDate()),
  };
}

function Chevron({ back }: { readonly back?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width={14} height={14} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={back ? "m14.5 6-6 6 6 6" : "m9.5 6 6 6-6 6"} />
    </svg>
  );
}

function Step({ nav, back }: { readonly nav: BriefDayNav; readonly back?: boolean }) {
  const { c } = useNavText();
  return back
    ? <button type="button" className="sb-daynav__step" aria-label={c.previous} disabled={nav.day <= nav.earliest} onClick={() => nav.go(shiftIsoDate(nav.day, -1))}><Chevron back /></button>
    : <button type="button" className="sb-daynav__step" aria-label={c.next} disabled={nav.day >= nav.today} onClick={() => nav.go(shiftIsoDate(nav.day, 1))}><Chevron /></button>;
}

function TodayButton({ nav }: { readonly nav: BriefDayNav }) {
  const { c } = useNavText();
  if (nav.day === nav.today) return null;
  return <button type="button" className="sb-daynav__today" data-nav="today" onClick={() => nav.go(nav.today)}>{c.today}</button>;
}

/** The line over the headline: the morning the standup is for, with the arrows beside it in the kicker candidate. */
export function BriefDayKicker({ day, variant }: { readonly day: string; readonly variant: BriefNavVariant }) {
  const nav = useContext(BriefDayNavContext);
  const text = useNavText();
  if (variant === "field" && nav) return null;
  if (variant !== "kicker" || !nav) return <p className="morning-brief__kicker">{text.kicker(day)}</p>;
  return (
    <div className="sb-daynav" data-variant="kicker">
      <p className="morning-brief__kicker">{text.kicker(day)}</p>
      <span className="sb-daynav__steps"><Step nav={nav} back /><Step nav={nav} /></span>
      <TodayButton nav={nav} />
    </div>
  );
}

/** The calendar, field and week candidates sit at the header's right end, after the copy action. */
export function BriefDayControl({ variant }: { readonly variant: BriefNavVariant }) {
  const nav = useContext(BriefDayNavContext);
  const text = useNavText();
  const { t } = useLocalization();
  if (!nav || variant === "kicker") return null;
  if (variant === "calendar") {
    return (
      <div className="day-nav sb-daynav" data-variant="calendar">
        <button className="app-btn app-btn--quiet app-btn--compact app-btn--icon day-nav__step" type="button" aria-label={text.c.previous} disabled={nav.day <= nav.earliest} onClick={() => nav.go(shiftIsoDate(nav.day, -1))}><NavChevronIcon direction="left" /></button>
        <button className="app-btn app-btn--quiet app-btn--compact day-nav__today" type="button" data-nav="today" disabled={nav.day === nav.today} onClick={() => nav.go(nav.today)}>{t("common.today")}</button>
        <button className="app-btn app-btn--quiet app-btn--compact app-btn--icon day-nav__step" type="button" aria-label={text.c.next} disabled={nav.day >= nav.today} onClick={() => nav.go(shiftIsoDate(nav.day, 1))}><NavChevronIcon direction="right" /></button>
      </div>
    );
  }
  if (variant === "field") {
    return (
      <div className="sb-daynav" data-variant="field">
        <TodayButton nav={nav} />
        <div className="sb-daynav__field">
          <Step nav={nav} back />
          <span className="sb-daynav__label" aria-live="polite">{text.short(nav.day)}</span>
          <Step nav={nav} />
        </div>
      </div>
    );
  }
  // Two weeks are kept: this week ends today, the one before it ends a week earlier.
  const end = nav.day > shiftIsoDate(nav.today, -7) ? nav.today : shiftIsoDate(nav.today, -7);
  const days = Array.from({ length: 7 }, (_, index) => shiftIsoDate(end, index - 6)).filter((entry) => entry >= nav.earliest);
  return (
    <div className="sb-daynav" data-variant="week" role="group" aria-label={text.c.days}>
      <Step nav={nav} back />
      <ol className="sb-week">
        {days.map((entry) => (
          <li key={entry}>
            <button
              type="button"
              className="sb-week__day"
              aria-pressed={entry === nav.day}
              data-day={entry}
              aria-label={text.long(entry) + ", " + (nav.has(entry) ? text.c.has : text.c.none)}
              data-today={entry === nav.today || undefined}
              data-has={nav.has(entry) || undefined}
              onClick={() => nav.go(entry)}
            >
              <span className="sb-week__wd">{text.weekday(entry)}</span>
              <span className="sb-week__num">{text.date(entry)}</span>
            </button>
          </li>
        ))}
      </ol>
      <Step nav={nav} />
    </div>
  );
}

