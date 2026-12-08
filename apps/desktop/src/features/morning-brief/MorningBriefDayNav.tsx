import { useEffect, useRef, useState } from "react";
import { shiftIsoDate } from "@drifty/domain";
import { DateJumpCalendar } from "../../components/DateJumpCalendar";
import { NavChevronIcon } from "../../components/NavChevronIcon";
import { useLocalization } from "../localization/LocalizationContext";
import { DISPLAY_LANGUAGES } from "../localization/languageCatalog";
import { resolveInitialStartOfWeek } from "../settings/settingsStorage";
import { setBriefReviewValue, useBriefReviewValue } from "./briefReview";
import { briefDayLabel } from "./useMorningBrief";

/**
 * Stepping through the briefing's mornings. The product's day navigation is parked (owner,
 * 2026-12-07); until it is chosen these are design-review candidates on the dev server only, which
 * step through the briefings a review lists at ?briefDays=<manifest of { day, url }>. Without that
 * list the header is the title alone, as in the product.
 */
export type BriefDayNav = {
  /** The morning shown. */
  readonly day: string;
  readonly today: string;
  readonly earliest: string;
  readonly has: (day: string) => boolean;
  readonly go: (day: string) => void;
};

/**
 * Where the days are stepped (?briefNav=): calendar is the Calendar's own ‹ Today › at the header's
 * right end; title puts small arrows right after the title; field moves the date into a box at the
 * right end and leaves the title as the feature's name; week is a strip of the week's days; pick
 * makes the title's date a button that opens the app's month to jump to a day; both is pick with
 * calendar's steps, as the Calendar's own header has them.
 */
export const BRIEF_NAV_VARIANTS = ["calendar", "title", "field", "week", "pick", "both"] as const;
export type BriefNavVariant = (typeof BRIEF_NAV_VARIANTS)[number];

export function useBriefNavVariant(): BriefNavVariant {
  const value = useBriefReviewValue("briefNav");
  return BRIEF_NAV_VARIANTS.find((variant) => variant === value) ?? BRIEF_NAV_VARIANTS[0];
}

type ReviewDay = { readonly day: string; readonly url: string };

/** The review's mornings as a day navigation, with ← and → stepping a day. */
export function useReviewDayNav(day: string): BriefDayNav | null {
  const manifest = useBriefReviewValue("briefDays");
  const [days, setDays] = useState<readonly ReviewDay[]>([]);
  useEffect(() => {
    if (!manifest) return;
    let live = true;
    void fetch(manifest).then((response) => response.json() as Promise<ReviewDay[]>).then((listed) => {
      if (live) setDays(listed.map((entry) => ({ day: entry.day, url: new URL(entry.url, manifest).href })));
    }).catch(() => undefined);
    return () => { live = false; };
  }, [manifest]);
  const nav: BriefDayNav | null = days.length === 0 ? null : {
    day,
    today: days[days.length - 1].day,
    earliest: days[0].day,
    has: (entry) => days.some((listed) => listed.day === entry),
    go: (entry) => {
      const listed = days.find((candidate) => candidate.day === entry);
      if (listed) setBriefReviewValue("briefData", listed.url);
    },
  };
  const navRef = useRef(nav);
  navRef.current = nav;
  useEffect(() => {
    if (days.length === 0) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || target?.closest?.("input, textarea, .date-jump")) return;
      const current = navRef.current;
      if (!current) return;
      if (event.key === "ArrowLeft" && current.day > current.earliest) current.go(shiftIsoDate(current.day, -1));
      if (event.key === "ArrowRight" && current.day < current.today) current.go(shiftIsoDate(current.day, 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [days.length]);
  return nav;
}

const NAV_COPY = {
  ko: { previous: "이전 날", next: "다음 날", today: "오늘", has: "브리핑 있음", none: "브리핑 없음", days: "날짜" },
  en: { previous: "Previous day", next: "Next day", today: "Today", has: "has a briefing", none: "no briefing", days: "Days" },
};

function useNavText() {
  const { effectiveLanguage } = useLocalization();
  const locale = DISPLAY_LANGUAGES.find((entry) => entry.value === effectiveLanguage)?.locale ?? "en-US";
  const at = (day: string) => {
    const [year, month, date] = day.split("-").map(Number);
    return new Date(year, month - 1, date);
  };
  const shortDay = new Intl.DateTimeFormat(locale, { month: "long", day: "numeric", weekday: "short" });
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "narrow" });
  return {
    c: effectiveLanguage === "ko" ? NAV_COPY.ko : NAV_COPY.en,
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

/** Back to this morning, shown only on an earlier one. */
function TodayLink({ nav }: { readonly nav: BriefDayNav }) {
  const { c } = useNavText();
  if (nav.day >= nav.today) return null;
  return <button type="button" className="sb-daynav__today" onClick={() => nav.go(nav.today)}>{c.today}</button>;
}

/** The header's title: the morning's date and 브리핑, with the title and pick candidates' controls in it. */
export function BriefDayTitle({ morning, nav, variant }: { readonly morning: string; readonly nav: BriefDayNav | null; readonly variant: BriefNavVariant }) {
  const { effectiveLanguage, t } = useLocalization();
  const text = useNavText();
  const label = briefDayLabel(morning, effectiveLanguage);
  if (nav && variant === "field") return <h2 className="morning-brief__headline">{t("brief.title")}</h2>;
  if (nav && (variant === "pick" || variant === "both")) {
    const [before, after] = t("brief.header.title", { date: "\u0001" }).split("\u0001");
    return (
      <h2 className="morning-brief__headline sb-daytitle" data-variant="pick">
        {before}
        <DateJumpCalendar label={label} picker={{ unit: "day", selectedDay: nav.day, today: nav.today, startOfWeek: resolveInitialStartOfWeek(), onPick: (day) => nav.go(day < nav.earliest ? nav.earliest : day) }} />
        {after}
      </h2>
    );
  }
  const title = <h2 className="morning-brief__headline">{t("brief.header.title", { date: label })}</h2>;
  if (!nav || variant !== "title") return title;
  return (
    <div className="sb-daytitle" data-variant="title">
      {title}
      <span className="sb-daynav" data-variant="title" role="group" aria-label={text.c.days}>
        <Step nav={nav} back /><Step nav={nav} /><TodayLink nav={nav} />
      </span>
    </div>
  );
}

/** The calendar, field and week candidates at the header's right end. */
export function BriefDayControl({ nav, variant }: { readonly nav: BriefDayNav | null; readonly variant: BriefNavVariant }) {
  const text = useNavText();
  const { t } = useLocalization();
  if (!nav || variant === "title" || variant === "pick") return null;
  if (variant === "calendar" || variant === "both") {
    return (
      <div className="day-nav sb-daynav" data-variant="calendar">
        <button className="app-btn app-btn--quiet app-btn--compact app-btn--icon day-nav__step" type="button" aria-label={text.c.previous} disabled={nav.day <= nav.earliest} onClick={() => nav.go(shiftIsoDate(nav.day, -1))}><NavChevronIcon direction="left" /></button>
        <button className="app-btn app-btn--quiet app-btn--compact day-nav__today" type="button" disabled={nav.day >= nav.today} onClick={() => nav.go(nav.today)}>{t("common.today")}</button>
        <button className="app-btn app-btn--quiet app-btn--compact app-btn--icon day-nav__step" type="button" aria-label={text.c.next} disabled={nav.day >= nav.today} onClick={() => nav.go(shiftIsoDate(nav.day, 1))}><NavChevronIcon direction="right" /></button>
      </div>
    );
  }
  if (variant === "field") {
    return (
      <div className="sb-daynav" data-variant="field">
        <TodayLink nav={nav} />
        <div className="sb-daynav__field">
          <Step nav={nav} back />
          <span className="sb-daynav__label" aria-live="polite">{text.short(nav.day)}</span>
          <Step nav={nav} />
        </div>
      </div>
    );
  }
  // A week at a time: the one ending this morning, or the week before it.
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

