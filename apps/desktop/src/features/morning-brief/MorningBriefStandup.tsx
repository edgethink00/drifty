import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AppGlyph } from "../../components/AppGlyph";
import { SiteFavicon } from "../../components/SiteFavicon";
import { CATEGORY_COLORS } from "../../lib/activityLabels";
import { useLocalization } from "../localization/LocalizationContext";
import { DISPLAY_LANGUAGES } from "../localization/languageCatalog";
import { Evidence, FeedbackButtons, PROVIDER_NAMES, PreviewArt, useCopy } from "./MorningBriefParts";
import { dayClock, entryStop, standupParts, standupText, type PlacedItem } from "./briefStandup";
import { briefDayLabel, type MorningBriefController } from "./useMorningBrief";
import { BriefDayControl, BriefDayTitle } from "./MorningBriefDayNav";
import { useBriefReviewValue } from "./briefReview";
import { screenPlace } from "./briefSources";
import type { BriefDay, BriefDone, BriefItemThread, BriefScreen } from "./briefTypes";
import "../../components/action-label.css";

/** App icons the dashboard already loaded, keyed by bundle id or app name. */
export type AppIconLookup = Readonly<Record<string, string | null>>;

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

/** The standup's words in the person's language. */
function useStandupCopy() {
  const { t } = useLocalization();
  return {
    yesterday: t("brief.standup.yesterday"),
    today: t("brief.standup.today"),
    copy: t("brief.standup.copy"),
    copied: t("brief.standup.copied"),
    textYesterday: (day: string) => t("brief.standup.textYesterday", { date: day }),
    textToday: t("brief.standup.textToday"),
    noDone: t("brief.standup.noDone"),
    noNext: t("brief.standup.noNext"),
    first: t("brief.standup.first"),
    remake: t("brief.standup.remake"),
    remaking: t("brief.standup.remaking"),
    remakeFailed: (reason: string) => t("brief.standup.remakeFailed", { reason }),
  };
}

/** The app an agent works in, by the name the tracker sees: Codex lives in the ChatGPT app on a Mac without the Codex app. */
function agentApp(thread: BriefItemThread | undefined, icons: AppIconLookup): string | undefined {
  if (!thread) return undefined;
  if (thread.app === "claude") return "Claude";
  return icons.Codex ? "Codex" : "ChatGPT";
}

type Cited = { readonly threads: readonly BriefItemThread[]; readonly screens?: readonly BriefScreen[] };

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

/** The entry's first cited record: for a page in a browser, the site's icon with the browser's at its corner; else its app's icon. */
function Lead({ apps, threads, screens, icons }: { readonly apps?: readonly string[]; readonly threads: readonly BriefItemThread[]; readonly screens?: readonly BriefScreen[]; readonly icons: AppIconLookup }) {
  const first = screens?.[0];
  const site = first ? screenPlace(first, "").domain : null;
  if (first && site) {
    return (
      <span className="mb-app sb-lead sb-lead--site" data-size="sm" title={site + " · " + first.app}>
        <span className="sb-site-tile"><SiteFavicon domain={site} size={16} iconSrc={icons["site:" + site] ?? null} /></span>
        <span className="sb-site-badge"><AppGlyph appName={first.app} iconSrc={icons[first.app] ?? null} size="sm" /></span>
      </span>
    );
  }
  const app = first?.app ?? leadApp(apps, threads, icons);
  if (!app) return <span className="sb-lead sb-lead--none" aria-hidden="true" />;
  return <span className="mb-app sb-lead" data-size="sm" title={app}><AppGlyph appName={app} iconSrc={icons[app] ?? null} size="sm" /></span>;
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
  return (
    <header className="morning-brief__hero sb-head">
      <div className="morning-brief__hero-text">
        <BriefDayTitle morning={morning} />
      </div>
      <BriefDayControl />
    </header>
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

/**
 * One piece of today's work. The first of several leads, larger, with its next step and summary;
 * the rest show the next step a thread names, or the summary for work Drifty alone counted.
 */
function ItemRow({ brief, entry, open, onToggle, controller, icons, first }: {
  readonly brief: BriefDay;
  readonly entry: PlacedItem;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly controller: MorningBriefController;
  readonly icons: AppIconLookup;
  readonly first: boolean;
}) {
  const c = useStandupCopy();
  const clock = useClock();
  const { item, position } = entry;
  const place = usePlace();
  const time = clock(entryStop(item, brief));
  const folder = place(item)?.label;
  // "First" only means something with more than one thing to carry on with.
  const lead = first && brief.items.length > 1;
  // The step line is a next step a thread names; work Drifty alone counted keeps its summary instead.
  const showNext = Boolean(item.openSignal) && (item.kind ?? "left") === "left";
  const feedback = brief.feedback[String(position)];
  const meta = time || folder ? <em className="mb-list__meta">{time}{time && folder ? " · " : null}{folder}</em> : null;
  return (
    <li data-open={open || undefined} data-feedback={feedback ?? undefined} data-lead={lead || undefined} data-step={showNext || undefined}>
      <button type="button" className="mb-drawer__row" aria-expanded={open} onClick={onToggle}>
        <Lead apps={item.apps} threads={item.threads} screens={item.screens} icons={icons} />
        <span className="mb-drawer__titles">
          {lead ? <em className="sb-row__kicker">{c.first}</em> : null}
          {/* The title, with when the work stopped and its folder at the line's right end. */}
          <span className="sb-row__top">
            <strong>{item.title}</strong>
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
          <Evidence item={item} stepShown={showNext} />
          <div className="mb-list__foot">
            <span className="morning-brief__spacer" />
            <FeedbackButtons showLabels value={feedback} onChange={(next) => controller.setFeedback(brief.day, position, next)} />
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
 * Korean the small hours read 자정 and 새벽. size, when given, is all the height the ribbon has
 * (its card fitted to the window).
 */
function DayRibbon({ brief, done, size }: { readonly brief: BriefDay; readonly done: readonly BriefDone[]; readonly size?: number }) {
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
  // Every entry here has its time in the day (standupParts keeps no other).
  const timed = done.flatMap((entry) => {
    const at = entryStop(entry, brief);
    return at ? [{ entry, at, minute: minute(at) }] : [];
  });
  const minutes = [...runs.flatMap((run) => [run.from, run.to]), ...timed.map((stop) => stop.minute)];
  if (minutes.length === 0) return null;
  const axis = ribbonAxis(minutes, size === undefined ? RIBBON_HEIGHT : Math.max(RIBBON_MIN_HEIGHT, size));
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
      </div>
    </div>
  );
}

/**
 * The standup: yesterday on the left along the day it happened, filling the window's height; today
 * on the right, its list scrolling above the copy and make-again line. The page title names the day,
 * so each side carries one heading of its own.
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
  const listRef = useRef<HTMLElement | null>(null);
  // Another briefing in place (made again, or another day) starts closed and at the top.
  const briefKey = brief.day + "|" + brief.generatedAt;
  useEffect(() => {
    setOpen(-1);
    if (listRef.current) listRef.current.scrollTop = 0;
  }, [briefKey]);
  const [boxRef, boxHeight] = useHeight(true);
  const ribbon = parts.done.length > 0
    ? <DayRibbon brief={brief} done={parts.done} size={boxHeight > 0 ? boxHeight - 28 : undefined} />
    : <Empty>{c.noDone}</Empty>;
  return (
    <div className="mb-drawer mb-list sb sb--split" data-fit="fillRight" data-today="firstNext" data-remaking={controller.running || undefined}>
      <StandupHeader morning={brief.day} />
      <div className="sb-split">
        <section className="sb-pane sb-pane--yesterday">
          <h3 className="sb-pane__title">{c.yesterday}<span className="sb-section__count">{parts.done.length}</span></h3>
          <div ref={boxRef} className="sb-ribbon-box">{ribbon}</div>
        </section>
        <section className="sb-pane sb-pane--today">
          <h3 className="sb-pane__title">{c.today}<span className="sb-section__count">{parts.next.length}</span></h3>
          <section ref={listRef} className="sb-section">
            {parts.next.length > 0 ? (
              <ol className="mb-drawer__list sb-items">
                {parts.next.map((entry) => (
                  <ItemRow
                    key={entry.position}
                    brief={brief}
                    entry={entry}
                    open={open === entry.position}
                    first={entry.position === first}
                    onToggle={() => { setOpen(open === entry.position ? -1 : entry.position); if (open !== entry.position) controller.reportWhy(entry.position); }}
                    controller={controller}
                    icons={icons}
                  />
                ))}
              </ol>
            ) : <Empty>{c.noNext}</Empty>}
          </section>
          {brief.failedHosts.map((host) => <p key={host} className="morning-brief__fine">{t("brief.sshFailed", { host })}</p>)}
          <StandupFooter brief={brief} controller={controller} />
        </section>
      </div>
    </div>
  );
}

/**
 * Review candidates for a morning with no standup to show (?briefEmpty=, dev server only), the
 * state forced with ?briefEmptyState= for review captures. now: the state alone under the header.
 * record: the standup's own two panes, that day's record on the left as soon as it is known and
 * the state where today's list goes. frame: both panes as placeholders, with making in the actions
 * line where making again is. card: one card in the middle with the briefing in small.
 */
const BRIEF_EMPTY_LOOKS = ["now", "record", "frame", "card"] as const;
type BriefEmptyLook = (typeof BRIEF_EMPTY_LOOKS)[number];
const EMPTY_STATES = ["none", "running", "error", "quiet", "unavailable"] as const;
type EmptyState = (typeof EMPTY_STATES)[number];

const EMPTY_EXTRA = {
  ko: { makeThis: "이 아침 브리핑 만들기", noRecord: "이날은 기록이 없어요", reading: "기록과 대화를 읽고 있어요" },
  en: { makeThis: "Make this morning's briefing", noRecord: "Nothing was recorded that day", reading: "Reading the records and conversations" },
};

/** Placeholder rows where today's list will be, glinting while it is made. */
function GhostRows({ still }: { readonly still: boolean }) {
  return (
    <ol className="sb-ghost" data-still={still || undefined} aria-hidden="true">
      {[0.72, 0.58, 0.66, 0.5].map((width, index) => (
        <li key={index}>
          <span className="loading-skeleton-icon sb-ghost__icon" />
          <span className="sb-ghost__lines">
            <span className="loading-skeleton-line" style={{ width: width * 100 + "%" }} />
            <span className="loading-skeleton-line sb-ghost__sub" style={{ width: (width + 0.18) * 100 + "%" }} />
          </span>
        </li>
      ))}
    </ol>
  );
}

/** A placeholder for yesterday's ribbon: the rail with a few labels beside it. */
function GhostRibbon({ still }: { readonly still: boolean }) {
  return (
    <div className="sb-ghost-ribbon" data-still={still || undefined} aria-hidden="true">
      <span className="loading-skeleton-line sb-ghost-ribbon__rail" />
      <span className="sb-ghost-ribbon__labels">
        {[0.62, 0.48, 0.7].map((width, index) => <span key={index} className="loading-skeleton-line" style={{ width: width * 100 + "%" }} />)}
      </span>
    </div>
  );
}

function RecordRibbon({ record }: { readonly record: BriefDay }) {
  const [boxRef, boxHeight] = useHeight(true);
  return (
    <div ref={boxRef} className="sb-ribbon-box">
      <DayRibbon brief={record} done={[]} size={boxHeight > 0 ? boxHeight - 28 : undefined} />
    </div>
  );
}

/**
 * A morning with no standup to show, under the same header: today's while it is made or when it
 * could not be, and an earlier one's, which can be made from that morning's records.
 */
export function StandupEmptyDay({ day, controller }: { readonly day: string; readonly controller: MorningBriefController }) {
  const { effectiveLanguage, t } = useLocalization();
  const s = useStandupCopy();
  const extra = effectiveLanguage === "ko" ? EMPTY_EXTRA.ko : EMPTY_EXTRA.en;
  const c = {
    none: t("brief.day.none"), noneBody: t("brief.day.noneBody"), make: t("brief.day.make"),
    making: t("brief.day.making"), makingBody: t("brief.day.makingBody"), nothing: t("brief.day.nothing"),
  };
  const lookValue = useBriefReviewValue("briefEmpty");
  const look: BriefEmptyLook = BRIEF_EMPTY_LOOKS.find((candidate) => candidate === lookValue) ?? "now";
  const forcedValue = useBriefReviewValue("briefEmptyState");
  const forced = EMPTY_STATES.find((candidate) => candidate === forcedValue) ?? null;
  const brief = controller.briefFor(day);
  const record = controller.recordFor(day);
  const running = forced ? forced === "running" : controller.runningDay === day;
  const error = forced === "error" ? "timeout" : forced ? null : controller.errorFor(day);
  const isToday = day === controller.today;
  const busy = controller.runningDay !== null;
  const providerName = controller.provider ? PROVIDER_NAMES[controller.provider] : "Codex";
  const makeIt = () => (isToday ? controller.retry() : controller.make(day));
  let state: EmptyState = "none";
  let title = c.none;
  let body: string | null = c.noneBody;
  if (running) {
    state = "running"; title = c.making; body = c.makingBody;
  } else if (error) {
    state = "error"; title = t(`brief.error.${error}.title`, { provider: providerName }); body = t(`brief.error.${error}.body`, { provider: providerName });
  } else if (forced === "quiet" || (!forced && brief)) {
    state = "quiet"; title = brief?.status === "no_threads" ? t("brief.noThreads") : c.nothing; body = null;
  } else if (!forced && !controller.available) {
    state = "unavailable"; title = t("brief.needsCli"); body = null;
  }
  const makeButton = (primary: boolean, label = c.make) => (
    <button type="button" className={"modal-btn " + (primary ? "modal-btn--primary" : "modal-btn--secondary")} disabled={!controller.available || busy} onClick={makeIt}>{label}</button>
  );
  const action: ReactNode = state === "none" ? makeButton(true)
    : state === "running" ? <span className="sb-emptyday__bar" aria-hidden="true" />
      : state === "error" ? makeButton(false, t("brief.retry"))
        : null;
  const words = (
    <>
      <p className="sb-emptyday__title">{title}</p>
      {body ? <p className="sb-emptyday__body">{body}</p> : null}
    </>
  );
  const role = state === "error" ? "alert" : "status";

  if (look === "now") {
    return (
      <div className="mb-drawer mb-list sb sb--split sb--empty" data-state={state}>
        <StandupHeader morning={day} />
        <div className="sb-status sb-emptyday" role={role}>{words}{action}</div>
      </div>
    );
  }
  if (look === "card") {
    return (
      <div className="mb-drawer mb-list sb sb--split sb--empty" data-state={state} data-look="card">
        <StandupHeader morning={day} />
        <div className="sb-emptycard" role={role}>
          <div className="sb-emptycard__art" data-running={state === "running" || undefined}><PreviewArt /></div>
          {words}
          {action}
        </div>
      </div>
    );
  }
  // record and frame keep the standup's own two panes and its actions line.
  const hasRecord = look === "record" && record !== null && (record.dayRuns?.length ?? 0) > 0;
  const left = hasRecord && record
    ? <RecordRibbon record={record} />
    : look === "record" && record && state !== "running"
      ? <Empty>{extra.noRecord}</Empty>
      : <GhostRibbon still={state !== "running"} />;
  const right = look === "record"
    ? state === "running"
      ? <><p className="sb-panestate__line" role="status"><span className="action-label__spinner" aria-hidden="true" />{extra.reading}</p><GhostRows still={false} /></>
      : <div className="sb-panestate" role={role}>{words}{action}</div>
    : <><GhostRows still={state !== "running"} />{state === "quiet" || state === "unavailable" ? <div className="sb-panestate" role={role}>{words}</div> : null}</>;
  const foot = look === "frame" && state !== "quiet" && state !== "unavailable" ? (
    <footer className="sb-foot">
      <div className="sb-foot__actions">
        <button type="button" className={FOOT_CLASS + " sb-remake"} data-busy={state === "running" || undefined} disabled={!controller.available || busy || state === "running"} onClick={makeIt}>
          {state === "running" ? <span className="action-label__spinner" aria-hidden="true" /> : <RemakeGlyph />}
          <span>{state === "running" ? c.making + "…" : state === "error" ? t("brief.retry") : extra.makeThis}</span>
        </button>
      </div>
      {state === "error" ? <p className="sb-note" role="alert">{title}</p> : null}
    </footer>
  ) : null;
  return (
    <div className="mb-drawer mb-list sb sb--split sb--empty" data-fit="fillRight" data-today="firstNext" data-state={state} data-look={look}>
      <StandupHeader morning={day} />
      <div className="sb-split">
        <section className="sb-pane sb-pane--yesterday">
          <h3 className="sb-pane__title">{s.yesterday}</h3>
          {left}
        </section>
        <section className="sb-pane sb-pane--today">
          <h3 className="sb-pane__title">{s.today}</h3>
          <section className="sb-section">{right}</section>
          {foot}
        </section>
      </div>
    </div>
  );
}


