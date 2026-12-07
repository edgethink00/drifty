import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { shiftIsoDate } from "@drifty/domain";
import { AppGlyph } from "../../components/AppGlyph";
import { SiteFavicon } from "../../components/SiteFavicon";
import { CATEGORY_COLORS } from "../../lib/activityLabels";
import { useLocalization } from "../localization/LocalizationContext";
import { DISPLAY_LANGUAGES } from "../localization/languageCatalog";
import { Evidence, FeedbackButtons, PROVIDER_NAMES, useCopy } from "./MorningBriefParts";
import { standupParts, standupText, type PlacedItem } from "./briefStandup";
import { briefDayLabel, type MorningBriefController } from "./useMorningBrief";
import { setBriefReviewValue, useBriefReviewValue, type BriefReviewKey } from "./briefReview";
import { lastOnScreen, screenPlace } from "./briefSources";
import type { BriefDay, BriefDone, BriefItemThread, BriefScreen } from "./briefTypes";
import "../../components/action-label.css";

/** App icons the dashboard already loaded, keyed by bundle id or app name. */
export type AppIconLookup = Readonly<Record<string, string | null>>;

/**
 * The morning standup: yesterday on the left along the day it happened, each piece of done work
 * pinned where it stopped on a ribbon in the Calendar's colours; today's work on the right.
 */
const COPY = {
  ko: {
    yesterday: "어제 한 일",
    today: "오늘 이어서 할 일",
    copy: "스탠드업 복사",
    copied: "복사했어요",
    textYesterday: (day: string) => "어제 (" + day + ")",
    textToday: "오늘",
    noDone: "어제 끝낸 일은 기록에서 찾지 못했어요",
    noNext: "이어서 할 일은 없어요",
    first: "먼저 이어갈 일",
    markDone: "이미 함으로 표시",
    noTime: "시간 기록 없음",
    otherFolder: "그 밖에",
    remake: "다시 만들기",
    remaking: "다시 만드는 중…",
    remakeFailed: (reason: string) => "다시 만들지 못했어요 · " + reason,
  },
  en: {
    yesterday: "Done yesterday",
    today: "Pick up today",
    copy: "Copy standup",
    copied: "Copied",
    textYesterday: (day: string) => "Yesterday (" + day + ")",
    textToday: "Today",
    noDone: "No finished work found in yesterday's records",
    noNext: "Nothing to pick up",
    first: "Pick up first",
    markDone: "Mark as already done",
    noTime: "No time recorded",
    otherFolder: "Other",
    remake: "Make again",
    remaking: "Making again…",
    remakeFailed: (reason: string) => "Could not make it again · " + reason,
  },
};

/**
 * Review candidates (dev server only): how the standup meets the window's height (?briefFit=),
 * where a row's app icon sits (?briefIcon=) and how today's list is set (?briefToday=). A review
 * page can switch them on a running preview (see briefReview). Everywhere else it keeps the first
 * of each: for now (owner, 2026-12-07) yesterday's day fills the window with the actions closing
 * today's column, and the icon leads each row.
 */
const BRIEF_FITS = ["fillRight", "now", "pin", "right", "fill", "stick"] as const;
type BriefFit = (typeof BRIEF_FITS)[number];
const BRIEF_ICONS = ["lead", "small", "before", "after", "meta", "none"] as const;
type BriefIcon = (typeof BRIEF_ICONS)[number];
/**
 * rows: plain rows · blocks: a block each · first: the first one large with what is left · next:
 * what is left leads every row · folders: grouped by folder · check: a circle to tick off ·
 * firstNext: the first one large, and what is left leads the rest.
 */
const BRIEF_TODAY = ["rows", "blocks", "first", "next", "folders", "check", "firstNext"] as const;
type BriefToday = (typeof BRIEF_TODAY)[number];
/**
 * How a page seen in a browser leads its row, beside the app icons (?briefSite=). Settled for now
 * (owner, 2026-12-07): browser, the site's icon on an app-icon-sized tile with the browser's icon
 * at its corner, so a site whose icon is an app's own (chatgpt.com) still reads as a page. The
 * rest stay as review candidates: tile, the site's icon on its tile alone;
 * globe, with a globe at its corner; inverse, the browser's icon with the site's at its corner;
 * round, the site's icon on a round tile; bare, the site's icon alone; meta, the browser's icon,
 * with the site's icon and name at the line's right end.
 */
const BRIEF_SITE_MARKS = ["browser", "tile", "globe", "inverse", "round", "bare", "meta"] as const;
type BriefSiteMark = (typeof BRIEF_SITE_MARKS)[number];

function useReviewCandidate<T extends string>(name: BriefReviewKey, values: readonly T[]): T {
  const value = useBriefReviewValue(name);
  return values.find((candidate) => candidate === value) ?? values[0];
}

/** An element's height, kept up to date as the window changes it while it is on. */
function useHeight(on: boolean) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!on || !element || typeof ResizeObserver === "undefined") return;
    const read = () => setHeight(element.clientHeight);
    read();
    const observer = new ResizeObserver(read);
    observer.observe(element);
    return () => observer.disconnect();
  }, [on]);
  return [ref, height] as const;
}

function useStandupCopy() {
  const { effectiveLanguage } = useLocalization();
  return effectiveLanguage === "ko" ? COPY.ko : COPY.en;
}

/** The app an agent works in, by the name the tracker sees: Codex lives in the ChatGPT app on a Mac without the Codex app. */
function agentApp(thread: BriefItemThread | undefined, icons: AppIconLookup): string | undefined {
  if (!thread) return undefined;
  if (thread.app === "claude") return "Claude";
  return icons.Codex ? "Codex" : "ChatGPT";
}

/** Minutes after the source day's local midnight. */
function dayClock(sourceDay: string) {
  const [year, month, date] = sourceDay.split("-").map(Number);
  const midnight = new Date(year, month - 1, date).getTime();
  return (iso: string) => (Date.parse(iso) - midnight) / 60000;
}

/**
 * Minutes after the source day's midnight a stop may sit at: the person's whole day, from its start
 * to the next one, as the brief was made from. Work before it, like the night before, belongs to
 * another day; work after this computer stopped recording (on another one, say) still belongs here.
 */
function dayWindow(brief: BriefDay): readonly [number, number] {
  const start = brief.dayStartMinutes ?? 240;
  return [start, 24 * 60 + start];
}

/**
 * When an entry's threads last moved within the day: their last turn that day, so a thread that
 * went on past the day's end still pins where the work happened.
 */
function stopOf(threads: readonly BriefItemThread[], brief: BriefDay): string | undefined {
  const minute = dayClock(brief.sourceDay);
  const [from, to] = dayWindow(brief);
  return threads
    .flatMap((thread) => (thread.turnTimes && thread.turnTimes.length > 0 ? thread.turnTimes : thread.lastAt ? [thread.lastAt] : []))
    .filter((at) => minute(at) >= from && minute(at) < to)
    .sort()
    .pop();
}

type Cited = { readonly threads: readonly BriefItemThread[]; readonly screens?: readonly BriefScreen[] };

/**
 * When an entry's work stopped within the recorded day: its threads' last turn that day, or, for
 * work Drifty alone records, when its activity was last on screen.
 */
function entryStop(entry: Cited, brief: BriefDay): string | undefined {
  const byThread = stopOf(entry.threads, brief);
  if (byThread) return byThread;
  const at = lastOnScreen(entry.screens);
  if (!at) return undefined;
  const minute = dayClock(brief.sourceDay)(at);
  const [from, to] = dayWindow(brief);
  if (minute >= from && minute <= to) return at;
  // A record that ran a little past the day's end stops there, as the ribbon's last time does.
  if (minute > to && minute <= to + 90) {
    const [year, month, date] = brief.sourceDay.split("-").map(Number);
    return new Date(year, month - 1, date, 0, to).toISOString();
  }
  return undefined;
}

/** Where an entry's work happened: its thread's folder, else the site or app it was on screen in. */
function usePlace() {
  const { t } = useLocalization();
  return (entry: Cited): { readonly label: string; readonly domain: string | null } | undefined => {
    const folder = entry.threads[0]?.folder;
    if (folder) return { label: folder, domain: null };
    const screen = [...(entry.screens ?? [])].sort((a, b) => b.minutes - a.minutes)[0];
    return screen ? screenPlace(screen, t("brief.site.local")) : undefined;
  };
}

function useLocale() {
  const { effectiveLanguage } = useLocalization();
  return DISPLAY_LANGUAGES.find((entry) => entry.value === effectiveLanguage)?.locale ?? "en-US";
}

/** A time of day as the briefing writes it everywhere: in Korean the small hours read 새벽 (새벽 3:58). */
function useClockText() {
  const { effectiveLanguage } = useLocalization();
  const format = new Intl.DateTimeFormat(useLocale(), { hour: "numeric", minute: "2-digit" });
  return (date: Date) => {
    const hour = date.getHours();
    if (effectiveLanguage === "ko" && hour < 6) return "새벽 " + (hour === 0 ? 12 : hour) + ":" + String(date.getMinutes()).padStart(2, "0");
    return format.format(date);
  };
}

function useClock() {
  const text = useClockText();
  return (iso: string | undefined) => (iso ? text(new Date(iso)) : null);
}

/**
 * A row's body that opens in place: it stays mounted so it can grow from nothing and fold back,
 * and while folded it is hidden from the keyboard and screen readers.
 */
function Reveal({ open, children }: { readonly open: boolean; readonly children: ReactNode }) {
  return (
    <div className="mb-reveal" data-open={open || undefined} aria-hidden={!open || undefined}>
      <div className="mb-reveal__inner"><div className="mb-reveal__content">{children}</div></div>
    </div>
  );
}

/** The app an entry happened in: its first cited app, or the agent's own app. */
function leadApp(apps: readonly string[] | undefined, threads: readonly BriefItemThread[], icons: AppIconLookup): string | undefined {
  return apps?.[0] ?? agentApp(threads[0], icons);
}

function GlobeGlyph() {
  return (
    <svg viewBox="0 0 24 24" width={10} height={10} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z" />
    </svg>
  );
}

/** The entry's first cited record: for a page in a browser its site, as the mark says, else its app's icon. */
function Lead({ apps, threads, screens, icons, mark = "browser" }: { readonly apps?: readonly string[]; readonly threads: readonly BriefItemThread[]; readonly screens?: readonly BriefScreen[]; readonly icons: AppIconLookup; readonly mark?: BriefSiteMark }) {
  const first = screens?.[0];
  const site = first ? screenPlace(first, "").domain : null;
  if (first && site) {
    const favicon = (size: number) => <SiteFavicon domain={site} size={size} iconSrc={icons["site:" + site] ?? null} />;
    const browser = <AppGlyph appName={first.app} iconSrc={icons[first.app] ?? null} size="sm" />;
    const browserLeads = mark === "inverse" || mark === "meta";
    return (
      <span className="mb-app sb-lead sb-lead--site" data-mark={mark} data-size="sm" title={site + " · " + first.app}>
        {browserLeads ? browser : <span className="sb-site-tile">{favicon(16)}</span>}
        {mark === "browser" ? <span className="sb-site-badge">{browser}</span> : null}
        {mark === "globe" ? <span className="sb-site-badge sb-site-badge--globe"><GlobeGlyph /></span> : null}
        {mark === "inverse" ? <span className="sb-site-badge sb-site-badge--site">{favicon(12)}</span> : null}
      </span>
    );
  }
  const app = first?.app ?? leadApp(apps, threads, icons);
  if (!app) return <span className="sb-lead sb-lead--none" aria-hidden="true" />;
  return <span className="mb-app sb-lead" data-size="sm" title={app}><AppGlyph appName={app} iconSrc={icons[app] ?? null} size="sm" /></span>;
}

/** A small app icon inside a row's text (review candidates other than "lead"). */
function InlineIcon({ app, icons }: { readonly app: string; readonly icons: AppIconLookup }) {
  return <i className="sb-ico" title={app}><AppGlyph appName={app} iconSrc={icons[app] ?? null} size="sm" /></i>;
}

function CheckGlyph() {
  return (
    <svg className="sb-check" viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" /><path d="m8.5 12.5 2.5 2.5 4.5-5" />
    </svg>
  );
}

const CopyGlyph = ({ done }: { readonly done: boolean }) => (
  <svg viewBox="0 0 24 24" width={14} height={14} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {done ? <path d="m5 12.5 4.5 4.5L19 7.5" /> : <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" /></>}
  </svg>
);

const RemakeGlyph = () => (
  <svg viewBox="0 0 24 24" width={14} height={14} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" /><path d="M19.5 4.5v4h-4" />
  </svg>
);

const FOOT_CLASS = "app-btn app-btn--quiet app-btn--compact";

function StandupCopyButton({ brief, onCopied }: { readonly brief: BriefDay; readonly onCopied: () => void }) {
  const c = useStandupCopy();
  const { effectiveLanguage } = useLocalization();
  const { copied, copy } = useCopy(onCopied);
  const text = () => standupText(brief, { yesterday: c.textYesterday(briefDayLabel(brief.sourceDay, effectiveLanguage)), today: c.textToday });
  return (
    <button type="button" className={FOOT_CLASS + " sb-copy"} data-copied={copied || undefined} onClick={() => copy(text())}>
      <CopyGlyph done={copied} />
      <span>{copied ? c.copied : c.copy}</span>
    </button>
  );
}

function RemakeButton({ controller }: { readonly controller: MorningBriefController }) {
  const c = useStandupCopy();
  const busy = controller.running;
  return (
    <button type="button" className={FOOT_CLASS + " sb-remake"} data-busy={busy || undefined} disabled={busy} onClick={controller.retry}>
      {busy ? <span className="action-label__spinner" aria-hidden="true" /> : <RemakeGlyph />}
      <span>{busy ? c.remaking : c.remake}</span>
    </button>
  );
}

/** The page title is the morning's own date: "12월 4일 금요일 브리핑". */
function StandupHeader({ morning }: { readonly morning: string }) {
  const { effectiveLanguage, t } = useLocalization();
  return (
    <header className="morning-brief__hero sb-head">
      <div className="morning-brief__hero-text">
        <h2 className="morning-brief__headline">{t("brief.header.title", { date: briefDayLabel(morning, effectiveLanguage) })}</h2>
      </div>
      <ReviewDaySteps />
    </header>
  );
}

type ReviewDay = { readonly day: string; readonly url: string };

/**
 * Design review only (dev server): steps through made briefings listed at ?briefDays=<manifest
 * URL>, each { day, url } of a BriefDay JSON, by these arrows or the ← and → keys. Not the
 * product's day navigation, which is parked.
 */
function ReviewDaySteps() {
  const manifest = useBriefReviewValue("briefDays");
  const current = useBriefReviewValue("briefData");
  const [days, setDays] = useState<readonly ReviewDay[]>([]);
  useEffect(() => {
    if (!manifest) return;
    let live = true;
    void fetch(manifest).then((response) => response.json() as Promise<ReviewDay[]>).then((listed) => {
      if (live) setDays(listed.map((entry) => ({ day: entry.day, url: new URL(entry.url, manifest).href })));
    }).catch(() => undefined);
    return () => { live = false; };
  }, [manifest]);
  const index = days.findIndex((entry) => entry.url === current);
  const go = (step: number) => {
    const next = days[index + step];
    if (next) setBriefReviewValue("briefData", next.url);
  };
  const goRef = useRef(go);
  goRef.current = go;
  useEffect(() => {
    if (days.length === 0) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || (event.target as HTMLElement | null)?.closest?.("input, textarea")) return;
      if (event.key === "ArrowLeft") goRef.current(-1);
      if (event.key === "ArrowRight") goRef.current(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [days.length]);
  if (days.length === 0 || index < 0) return null;
  const arrow = (d: string) => <svg viewBox="0 0 24 24" width={14} height={14} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
  return (
    <div className="sb-review-days" role="group" aria-label="Review days">
      <button type="button" className={FOOT_CLASS} disabled={index <= 0} onClick={() => go(-1)} aria-label="Earlier day">{arrow("m15 6-6 6 6 6")}</button>
      <span>{index + 1} / {days.length}</span>
      <button type="button" className={FOOT_CLASS} disabled={index >= days.length - 1} onClick={() => go(1)} aria-label="Later day">{arrow("m9 6 6 6-6 6")}</button>
    </div>
  );
}

/**
 * Copy and make-again as one quiet line at the end of the page, as Dayflow keeps its Retry; a
 * make-again that failed leaves the standup as it was and says so under them.
 */
function StandupFooter({ brief, controller }: { readonly brief: BriefDay; readonly controller: MorningBriefController }) {
  const c = useStandupCopy();
  const { t } = useLocalization();
  const providerName = controller.provider ? PROVIDER_NAMES[controller.provider] : "Codex";
  return (
    <footer className="sb-foot">
      <div className="sb-foot__actions">
        <StandupCopyButton brief={brief} onCopied={controller.reportCopy} />
        <span className="sb-foot__dot" aria-hidden="true">·</span>
        <RemakeButton controller={controller} />
      </div>
      {controller.error && !controller.running
        ? <p className="sb-note" role="status">{c.remakeFailed(t(`brief.error.${controller.error}.title`, { provider: providerName }))}</p>
        : null}
    </footer>
  );
}

function Empty({ children }: { readonly children: ReactNode }) {
  return <p className="sb-empty">{children}</p>;
}

/** Done work with no time to pin it by: what got done, then when. */
function DoneList({ brief, done, compact = false }: { readonly brief: BriefDay; readonly done: readonly BriefDone[]; readonly compact?: boolean }) {
  const clock = useClock();
  return (
    <ul className={"sb-done" + (compact ? " sb-done--compact" : "")}>
      {done.map((entry, index) => {
        const time = clock(entryStop(entry, brief));
        return (
          <li key={index}>
            <CheckGlyph />
            <span className="sb-done__title">{entry.title}</span>
            {time ? <span className="sb-done__meta">{time}</span> : null}
          </li>
        );
      })}
    </ul>
  );
}

/** One of today's items: the work, then why it is open; opens in place for the evidence. */
function ItemRow({ brief, entry, open, onToggle, controller, icons, first, iconAt, today, siteMark }: {
  readonly brief: BriefDay;
  readonly entry: PlacedItem;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly controller: MorningBriefController;
  readonly icons: AppIconLookup;
  readonly first: boolean;
  readonly iconAt: BriefIcon;
  readonly today: BriefToday;
  readonly siteMark: BriefSiteMark;
}) {
  const c = useStandupCopy();
  const clock = useClock();
  const { item, position } = entry;
  const place = usePlace();
  const time = clock(entryStop(item, brief));
  // Grouped by folder, the group already names it.
  const where = today === "folders" ? undefined : place(item);
  const folder = where?.label;
  const siteIcon = siteMark === "meta" && iconAt === "lead" && where?.domain
    ? <i className="sb-ico sb-ico--site"><SiteFavicon domain={where.domain} size={14} iconSrc={icons["site:" + where.domain] ?? null} /></i>
    : null;
  const lead = (today === "first" || today === "firstNext") && first;
  const showNext = Boolean(item.openSignal) && (today === "next" || today === "firstNext" || lead);
  const feedback = brief.feedback[String(position)];
  const app = leadApp(item.apps, item.threads, icons);
  const icon = app ? <InlineIcon app={app} icons={icons} /> : null;
  const metaIcon = iconAt === "meta" ? icon : null;
  const meta = time || folder || metaIcon ? (
    <em className="mb-list__meta">{time}{time && (folder || metaIcon) ? " · " : null}{metaIcon}{siteIcon}{folder}</em>
  ) : null;
  return (
    <li data-open={open || undefined} data-feedback={feedback ?? undefined} data-lead={lead || undefined}>
      {today === "check" ? (
        <button
          type="button"
          className="sb-tick"
          aria-label={c.markDone}
          aria-pressed={feedback === "done"}
          onClick={() => controller.setFeedback(brief.day, position, feedback === "done" ? null : "done")}
        >
          <svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />{feedback === "done" ? <path d="m8.5 12.5 2.5 2.5 4.5-5" /> : null}
          </svg>
        </button>
      ) : null}
      <button type="button" className={"mb-drawer__row" + (first ? " morning-brief__initial" : "")} aria-expanded={open} onClick={onToggle}>
        {iconAt === "lead" ? <Lead apps={item.apps} threads={item.threads} screens={item.screens} icons={icons} mark={siteMark} /> : null}
        {iconAt === "small" ? <span className="sb-lead-small">{icon}</span> : null}
        <span className="mb-drawer__titles">
          {lead ? <em className="sb-row__kicker">{c.first}</em> : null}
          {/* The title, with when the work stopped and its folder at the line's right end. */}
          <span className="sb-row__top">
            {iconAt === "before" ? icon : null}
            <strong>{item.title}{iconAt === "after" ? icon : null}</strong>
            {meta}
          </span>
          {showNext ? (
            <span className="sb-row__next">
              <svg viewBox="0 0 24 24" width={14} height={14} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6" /></svg>
              {item.openSignal}
            </span>
          ) : null}
          <span className="sb-row__why">{item.why}</span>
        </span>
        <svg className="mb-drawer__chevron" viewBox="0 0 24 24" width={14} height={14} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      <Reveal open={open}>
        <div className="mb-drawer__body">
          <Evidence item={item} />
          <div className="mb-list__foot">
            <span className="morning-brief__spacer" />
            <FeedbackButtons showLabels value={brief.feedback[String(position)]} onChange={(next) => controller.setFeedback(brief.day, position, next)} />
          </div>
        </div>
      </Reveal>
    </li>
  );
}

const RIBBON_HEIGHT = 440;
const RIBBON_MIN_HEIGHT = 160;
const RIBBON_LABEL_GAP = 10;
const RIBBON_LABEL_GUESS = 40;
const RIBBON_UNTIMED_GAP = 12;

/**
 * Where each label of the ribbon sits: beside its dot where it can, in order and never touching.
 * They move down to clear the one above, then back up as needed so the last ends inside the
 * ribbon; only labels that cannot all fit run past its end, from its top down.
 */
export function layOutLabels(dots: readonly number[], heights: readonly number[], height: number): number[] {
  const tops: number[] = [];
  let floor = 0;
  dots.forEach((dot, index) => {
    tops.push(Math.max(dot - 12, floor));
    floor = tops[index] + heights[index] + RIBBON_LABEL_GAP;
  });
  let ceiling = height;
  for (let index = tops.length - 1; index >= 0; index -= 1) {
    tops[index] = Math.min(tops[index], ceiling - heights[index]);
    ceiling = tops[index] - RIBBON_LABEL_GAP;
  }
  if (tops.length > 0 && tops[0] < 0) {
    let next = 0;
    tops.forEach((_, index) => { tops[index] = next; next += heights[index] + RIBBON_LABEL_GAP; });
  }
  return tops;
}

function categoryColor(category: string, strength = 80): string {
  return "color-mix(in srgb, " + (CATEGORY_COLORS[category as keyof typeof CATEGORY_COLORS] ?? "var(--category-unknown)") + " " + strength + "%, var(--surface))";
}

/** The day from the whole hour before its first record to the whole hour after its last, with an hour mark every two or three hours. */
function ribbonAxis(minutes: readonly number[], size: number) {
  const start = Math.floor(Math.min(...minutes) / 60) * 60;
  const end = Math.ceil(Math.max(...minutes) / 60) * 60;
  const span = Math.max(60, end - start);
  const step = span > 12 * 60 ? 3 : 2;
  const ticks: number[] = [];
  for (let hour = Math.ceil(start / 60 / step) * step; hour * 60 <= end; hour += step) ticks.push(hour * 60);
  return { y: (value: number) => ((value - start) / span) * size, height: size, ticks };
}

/**
 * Yesterday as one ribbon in the Calendar's category colours, each piece of done work pinned with
 * a curved link at the time it stopped. The day's first and last record are named to the minute;
 * the last ends at the day's own end (a record running past it belongs to the next day). In
 * Korean the small hours read 자정 and 새벽.
 */
/**
 * size, when given, is all the height the ribbon has (its card fitted to the window): the day takes
 * what the list of work without a time leaves of it.
 */
function DayRibbon({ brief, done, size }: { readonly brief: BriefDay; readonly done: readonly BriefDone[]; readonly size?: number }) {
  const c = useStandupCopy();
  const clock = useClock();
  const clockText = useClockText();
  const { effectiveLanguage } = useLocalization();
  const locale = useLocale();
  const runs = brief.dayRuns ?? [];
  const minute = dayClock(brief.sourceDay);
  const labels = useRef<(HTMLLIElement | null)[]>([]);
  const [heights, setHeights] = useState<readonly number[]>([]);
  // Measured after each layout of these labels; it settles once the heights stop changing.
  useLayoutEffect(() => {
    const next = labels.current.slice(0, done.length).map((label) => label?.offsetHeight ?? RIBBON_LABEL_GUESS);
    if (next.some((value, index) => value !== heights[index])) setHeights(next);
  }, [done, heights]);
  const untimedRef = useRef<HTMLDivElement | null>(null);
  const [untimedHeight, setUntimedHeight] = useState(0);
  useLayoutEffect(() => {
    const next = untimedRef.current ? untimedRef.current.offsetHeight + RIBBON_UNTIMED_GAP : 0;
    if (next !== untimedHeight) setUntimedHeight(next);
  }, [done, size, untimedHeight]);
  const stops = done.map((entry) => ({ entry, at: entryStop(entry, brief) }));
  const timed = stops.filter((stop): stop is { entry: BriefDone; at: string } => Boolean(stop.at)).map((stop) => ({ ...stop, minute: minute(stop.at) }));
  const untimed = stops.filter((stop) => !stop.at);
  const minutes = [...runs.flatMap((run) => [run.from, run.to]), ...timed.map((stop) => stop.minute)];
  if (minutes.length === 0) return <DoneList brief={brief} done={done} />;
  const axis = ribbonAxis(minutes, size === undefined ? RIBBON_HEIGHT : Math.max(RIBBON_MIN_HEIGHT, size - untimedHeight));
  const dayEnd = 24 * 60 + (brief.dayStartMinutes ?? 240);
  const caps = runs.length > 0
    ? [Math.min(...runs.map((run) => run.from)), Math.min(Math.max(...runs.map((run) => run.to)), dayEnd)]
    : [];
  const hourLabel = new Intl.DateTimeFormat(locale, { hour: "numeric" });
  const dawn = effectiveLanguage === "ko";
  const hourText = (hour: number) => {
    const h = hour % 24;
    if (dawn && h === 0) return "자정";
    if (dawn && h < 6) return "새벽 " + h + "시";
    return hourLabel.format(new Date(2000, 0, 1, h));
  };
  const clockAt = (value: number) => {
    const total = Math.round(value);
    return clockText(new Date(2000, 0, 1, Math.floor(total / 60) % 24, total % 60));
  };
  const ordered = [...timed].sort((a, b) => a.minute - b.minute);
  const tops = layOutLabels(ordered.map((stop) => axis.y(stop.minute)), ordered.map((_, index) => heights[index] ?? RIBBON_LABEL_GUESS), axis.height);
  const placed = ordered.map((stop, index) => ({ ...stop, dot: axis.y(stop.minute), top: tops[index] }));
  const lastLabel = placed.length > 0 ? placed[placed.length - 1].top + (heights[placed.length - 1] ?? RIBBON_LABEL_GUESS) : 0;
  const height = Math.max(axis.height, lastLabel);
  const link = (dot: number, top: number) => "M0 " + dot + " C 14 " + dot + ", 14 " + (top + 12) + ", 28 " + (top + 12);
  // With nothing to pin, the day still shows and the work is listed beside it.
  const besideOnly = timed.length === 0;
  return (
    <div className="sb-ribbon">
      <div className="sb-ribbon__chart" style={{ height }}>
        <div className="sb-ribbon__ticks" aria-hidden="true">
          {axis.ticks.filter((tick) => caps.every((cap) => Math.abs(axis.y(tick) - axis.y(cap)) > 16)).map((tick) => <span key={tick} style={{ top: axis.y(tick) }}>{hourText(Math.floor(tick / 60))}</span>)}
          {caps.map((cap) => <span key={"cap" + cap} className="sb-ribbon__captime" style={{ top: axis.y(cap) }}>{clockAt(cap)}</span>)}
        </div>
        <div className="sb-ribbon__track" aria-hidden="true">
          {runs.map((run, index) => (
            <span key={index} style={{ top: axis.y(run.from), height: Math.max(1, axis.y(run.to) - axis.y(run.from)), background: categoryColor(run.category) }} />
          ))}
        </div>
        <svg className="sb-ribbon__links" width="28" height={height} aria-hidden="true">
          {placed.map((stop, index) => <path key={index} d={link(stop.dot, stop.top)} />)}
        </svg>
        {placed.map((stop, index) => (
          <span key={"dot" + index} className="sb-ribbon__dot" style={{ top: stop.dot }} aria-hidden="true" />
        ))}
        <ol className="sb-ribbon__stops">
          {placed.map((stop, index) => (
            <li key={index} ref={(node) => { labels.current[index] = node; }} style={{ top: stop.top }}>
              <span className="sb-ribbon__text"><strong>{stop.entry.title}</strong><em>{clock(stop.at)}</em></span>
            </li>
          ))}
        </ol>
        {besideOnly ? (
          <div className="sb-ribbon__beside">
            <p className="sb-section__label">{c.noTime}</p>
            <DoneList brief={brief} done={untimed.map((stop) => stop.entry)} compact />
          </div>
        ) : null}
      </div>
      {untimed.length > 0 && !besideOnly ? (
        <div ref={untimedRef} className="sb-ribbon__untimed">
          <p className="sb-section__label">{c.noTime}</p>
          <DoneList brief={brief} done={untimed.map((stop) => stop.entry)} compact />
        </div>
      ) : null}
    </div>
  );
}

/** Today's work by the folder its first thread worked in, folders in the order they first appear. */
function byFolder(entries: readonly PlacedItem[]): { readonly folder: string; readonly entries: PlacedItem[] }[] {
  const groups: { folder: string; entries: PlacedItem[] }[] = [];
  for (const entry of entries) {
    const folder = entry.item.threads[0]?.folder ?? "";
    const group = groups.find((candidate) => candidate.folder === folder);
    if (group) group.entries.push(entry);
    else groups.push({ folder, entries: [entry] });
  }
  return groups;
}

/**
 * The standup: yesterday on the left along the day it happened, today on the right. The page
 * title already names the day, so each side carries one heading of its own.
 */
export function BriefStandupView({ brief, controller, icons }: {
  readonly brief: BriefDay;
  readonly controller: MorningBriefController;
  readonly icons: AppIconLookup;
}) {
  const c = useStandupCopy();
  const { t } = useLocalization();
  const parts = standupParts(brief);
  const [open, setOpen] = useState(-1);
  const first = parts.next[0]?.position ?? -1;
  const fit: BriefFit = useReviewCandidate("briefFit", BRIEF_FITS);
  const iconAt: BriefIcon = useReviewCandidate("briefIcon", BRIEF_ICONS);
  const today: BriefToday = useReviewCandidate("briefToday", BRIEF_TODAY);
  const siteMark: BriefSiteMark = useReviewCandidate("briefSite", BRIEF_SITE_MARKS);
  // In "fill" and "fillRight" yesterday's day takes the height its card has; in "stick" the card
  // stays in view while the page scrolls, as tall as the window leaves it.
  const fills = fit === "fill" || fit === "fillRight" || fit === "stick";
  const [rootRef, rootHeight] = useHeight(fit === "stick");
  const listRef = useRef<HTMLElement | null>(null);
  // Another briefing in place (made again, or a review day) starts closed and at the top.
  const briefKey = brief.sourceDay + "|" + brief.generatedAt;
  useEffect(() => {
    setOpen(-1);
    if (listRef.current) listRef.current.scrollTop = 0;
    if (rootRef.current) rootRef.current.scrollTop = 0;
  }, [briefKey, rootRef]);
  const [boxRef, boxHeight] = useHeight(fills);
  const splitRef = useRef<HTMLDivElement | null>(null);
  // Room left for the card under the title and above the actions, so nothing scrolls until today's list is long.
  const [chrome, setChrome] = useState(0);
  useLayoutEffect(() => {
    const root = rootRef.current;
    const split = splitRef.current;
    if (fit !== "stick" || !root || !split) return;
    const top = split.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop + parseFloat(getComputedStyle(split).paddingTop);
    const foot = root.querySelector<HTMLElement>(":scope > .sb-foot")?.offsetHeight ?? 0;
    setChrome(top + parseFloat(getComputedStyle(split).paddingBottom) + foot);
  }, [fit, rootHeight, rootRef]);
  const style = fit === "stick" && rootHeight > 0 ? ({ "--sb-stick": Math.max(320, rootHeight - chrome) + "px" } as CSSProperties) : undefined;
  const ribbon = parts.done.length > 0
    ? <DayRibbon brief={brief} done={parts.done} size={fills && boxHeight > 0 ? boxHeight - 28 : undefined} />
    : <Empty>{c.noDone}</Empty>;
  const footer = <StandupFooter brief={brief} controller={controller} />;
  return (
    <div
      ref={rootRef}
      className="mb-drawer mb-list sb sb--split"
      data-remaking={controller.running || undefined}
      data-fit={fit === "now" ? undefined : fit}
      data-icon={iconAt === "lead" ? undefined : iconAt}
      data-today={today === "rows" ? undefined : today}
      style={style}
    >
      <StandupHeader morning={shiftIsoDate(brief.sourceDay, 1)} />
      <div ref={splitRef} className="sb-split">
        <section className="sb-pane sb-pane--yesterday">
          <h3 className="sb-pane__title">{c.yesterday}<span className="sb-section__count">{parts.done.length}</span></h3>
          {fills ? <div ref={boxRef} className="sb-ribbon-box">{ribbon}</div> : ribbon}
        </section>
        <section className="sb-pane sb-pane--today">
          <h3 className="sb-pane__title">{c.today}<span className="sb-section__count">{parts.next.length}</span></h3>
          <section ref={listRef} className="sb-section">
            {parts.next.length > 0 ? (
              (today === "folders" ? byFolder(parts.next) : [{ folder: null, entries: parts.next }]).map((group) => (
                <div key={group.folder ?? ""} className={group.folder === null ? "sb-group sb-group--all" : "sb-group"}>
                  {group.folder !== null ? <p className="sb-group__name">{group.folder || c.otherFolder}<span className="sb-section__count">{group.entries.length}</span></p> : null}
                  <ol className="mb-drawer__list sb-items">
                    {group.entries.map((entry) => (
                      <ItemRow
                        key={entry.position}
                        brief={brief}
                        entry={entry}
                        open={open === entry.position}
                        first={entry.position === first}
                        onToggle={() => { setOpen(open === entry.position ? -1 : entry.position); if (open !== entry.position) controller.reportWhy(entry.position); }}
                        controller={controller}
                        icons={icons}
                        iconAt={iconAt}
                        today={today}
                        siteMark={siteMark}
                      />
                    ))}
                  </ol>
                </div>
              ))
            ) : <Empty>{c.noNext}</Empty>}
          </section>
          {brief.failedHosts.map((host) => <p key={host} className="morning-brief__fine">{t("brief.sshFailed", { host })}</p>)}
          {fit === "fillRight" ? footer : null}
        </section>
      </div>
      {fit === "fillRight" ? null : footer}
    </div>
  );
}

/** Before there is a standup to show: the same header, then what is happening or what went wrong. */
export function BriefStandupStatus({ morning, children }: { readonly morning: string; readonly children: ReactNode }) {
  return (
    <div className="mb-drawer mb-list sb sb--split">
      <StandupHeader morning={morning} />
      <div className="sb-status">{children}</div>
    </div>
  );
}

