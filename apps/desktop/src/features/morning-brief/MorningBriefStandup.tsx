import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { shiftIsoDate } from "@drifty/domain";
import { AppGlyph } from "../../components/AppGlyph";
import { CATEGORY_COLORS } from "../../lib/activityLabels";
import { useLocalization } from "../localization/LocalizationContext";
import { DISPLAY_LANGUAGES } from "../localization/languageCatalog";
import { Evidence, FeedbackButtons, PROVIDER_NAMES, useCopy } from "./MorningBriefParts";
import { standupParts, standupText, type PlacedItem } from "./briefStandup";
import { briefDayLabel, type MorningBriefController } from "./useMorningBrief";
import type { BriefDay, BriefDone, BriefItemThread } from "./briefTypes";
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
    todayPane: "오늘",
    yesterdayPane: (day: string) => "어제 · " + day,
    copy: "스탠드업 복사",
    copied: "복사했어요",
    textYesterday: (day: string) => "어제 (" + day + ")",
    textToday: "오늘",
    noDone: "어제 끝낸 일은 기록에서 찾지 못했어요",
    noNext: "이어서 할 일은 없어요",
    noTime: "그 밖에",
    remake: "다시 만들기",
    remaking: "다시 만드는 중…",
    remakeFailed: (reason: string) => "다시 만들지 못했어요 · " + reason,
  },
  en: {
    yesterday: "Done yesterday",
    today: "Pick up today",
    todayPane: "Today",
    yesterdayPane: (day: string) => "Yesterday · " + day,
    copy: "Copy standup",
    copied: "Copied",
    textYesterday: (day: string) => "Yesterday (" + day + ")",
    textToday: "Today",
    noDone: "No finished work found in yesterday's records",
    noNext: "Nothing to pick up",
    noTime: "Also",
    remake: "Make again",
    remaking: "Making again…",
    remakeFailed: (reason: string) => "Could not make it again · " + reason,
  },
};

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
 * Minutes after the source day's midnight a stop may sit at: the recorded day with an hour and a
 * half either side, or the whole logical day when nothing was recorded. Work that ended outside it,
 * like the night before, is not drawn on this day.
 */
function dayWindow(brief: BriefDay): readonly [number, number] {
  const runs = brief.dayRuns ?? [];
  if (runs.length === 0) return [0, 28 * 60];
  return [Math.max(0, runs[0].from - 90), Math.min(28 * 60, runs[runs.length - 1].to + 90)];
}

/**
 * When an entry's threads last moved within the recorded day (give or take a little): their
 * last turn that day, so a thread that went on past midnight still pins where the work happened.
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

function useLocale() {
  const { effectiveLanguage } = useLocalization();
  return DISPLAY_LANGUAGES.find((entry) => entry.value === effectiveLanguage)?.locale ?? "en-US";
}

function useClock() {
  const format = new Intl.DateTimeFormat(useLocale(), { hour: "numeric", minute: "2-digit" });
  return (iso: string | undefined) => (iso ? format.format(new Date(iso)) : null);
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
function Lead({ apps, threads, icons }: { readonly apps?: readonly string[]; readonly threads: readonly BriefItemThread[]; readonly icons: AppIconLookup }) {
  const app = apps?.[0] ?? agentApp(threads[0], icons);
  if (!app) return <span className="sb-lead sb-lead--none" aria-hidden="true" />;
  return <span className="mb-app sb-lead" data-size="sm" title={app}><AppGlyph appName={app} iconSrc={icons[app] ?? null} size="sm" /></span>;
}

function CheckGlyph() {
  return (
    <svg className="sb-check" viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" /><path d="m8.5 12.5 2.5 2.5 4.5-5" />
    </svg>
  );
}

/**
 * The page title: review candidates (?briefHead=, dev server only). The morning's date stays on
 * its own line above; only the words change. now "어제와 오늘", name the Calendar button's own
 * name "이어서 할 일", briefing "아침 브리핑", flow "어제에서 오늘로", both "어제 한 일 · 오늘 할 일".
 */
export const BRIEF_HEAD_VARIANTS = ["now", "name", "briefing", "flow", "both"] as const;
export type BriefHeadVariant = (typeof BRIEF_HEAD_VARIANTS)[number];

export function resolveBriefHead(search = typeof window === "undefined" ? "" : window.location.search, dev = import.meta.env.DEV): BriefHeadVariant {
  const value = new URLSearchParams(search).get("briefHead");
  return dev && (BRIEF_HEAD_VARIANTS as readonly string[]).includes(value ?? "") ? value as BriefHeadVariant : "now";
}

const HEAD_TITLES: Record<"ko" | "en", Record<BriefHeadVariant, string>> = {
  ko: { now: "어제와 오늘", name: "이어서 할 일", briefing: "아침 브리핑", flow: "어제에서 오늘로", both: "어제 한 일 · 오늘 할 일" },
  en: { now: "Yesterday and today", name: "Pick up next", briefing: "Morning briefing", flow: "From yesterday into today", both: "Done yesterday · Next today" },
};

/**
 * Where the time in a row of today's list sits: review candidates (?briefRow=, dev server only).
 * now: a third line under the summary. inline: right after the title. right: at the title line's
 * right end. column: in a column of its own before the app icon, the folder after the title.
 */
export const BRIEF_ROW_VARIANTS = ["now", "inline", "right", "column"] as const;
export type BriefRowVariant = (typeof BRIEF_ROW_VARIANTS)[number];

export function resolveBriefRow(search = typeof window === "undefined" ? "" : window.location.search, dev = import.meta.env.DEV): BriefRowVariant {
  const value = new URLSearchParams(search).get("briefRow");
  return dev && (BRIEF_ROW_VARIANTS as readonly string[]).includes(value ?? "") ? value as BriefRowVariant : "now";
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

/** The morning's date on its own line, then the page title. */
function StandupHeader({ morning }: { readonly morning: string }) {
  const { effectiveLanguage, t } = useLocalization();
  const title = HEAD_TITLES[effectiveLanguage === "ko" ? "ko" : "en"][resolveBriefHead()];
  return (
    <header className="morning-brief__hero sb-head">
      <div className="morning-brief__hero-text">
        <p className="morning-brief__kicker">{t("brief.header.kicker", { date: briefDayLabel(morning, effectiveLanguage) })}</p>
        <h2 className="morning-brief__headline">{title}</h2>
      </div>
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

/** Done work with no time to pin it by: what got done, then when. */
function DoneList({ brief, done, compact = false }: { readonly brief: BriefDay; readonly done: readonly BriefDone[]; readonly compact?: boolean }) {
  const clock = useClock();
  return (
    <ul className={"sb-done" + (compact ? " sb-done--compact" : "")}>
      {done.map((entry, index) => {
        const time = clock(stopOf(entry.threads, brief));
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
function ItemRow({ brief, entry, open, onToggle, controller, icons, first }: {
  readonly brief: BriefDay;
  readonly entry: PlacedItem;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly controller: MorningBriefController;
  readonly icons: AppIconLookup;
  readonly first: boolean;
}) {
  const clock = useClock();
  const row = resolveBriefRow();
  const { item, position } = entry;
  const time = clock(stopOf(item.threads, brief));
  const folder = item.threads[0]?.folder;
  const meta = time || folder ? <em className="mb-list__meta">{[time, folder].filter(Boolean).join(" · ")}</em> : null;
  return (
    <li data-open={open || undefined} data-feedback={brief.feedback[String(position)] ?? undefined}>
      <button type="button" className={"mb-drawer__row" + (first ? " morning-brief__initial" : "")} data-row={row === "now" ? undefined : row} aria-expanded={open} onClick={onToggle}>
        {row === "column" ? <em className="mb-list__meta sb-row__time">{time ?? ""}</em> : null}
        <Lead apps={item.apps} threads={item.threads} icons={icons} />
        <span className="mb-drawer__titles">
          {row === "now" ? <strong>{item.title}</strong> : (
            <span className="sb-row__top">
              <strong>{item.title}</strong>
              {row === "column" ? (folder ? <em className="mb-list__meta">{folder}</em> : null) : meta}
            </span>
          )}
          <span>{item.why}</span>
          {row === "now" ? meta : null}
        </span>
        <svg className="mb-drawer__chevron" viewBox="0 0 24 24" width={14} height={14} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      <Reveal open={open}>
        <div className="mb-drawer__body" data-row={row === "now" ? undefined : row}>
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
const RIBBON_LABEL_GAP = 10;
const RIBBON_LABEL_GUESS = 40;

function categoryColor(category: string, strength = 80): string {
  return "color-mix(in srgb, " + (CATEGORY_COLORS[category as keyof typeof CATEGORY_COLORS] ?? "var(--category-unknown)") + " " + strength + "%, var(--surface))";
}

/** The day from the whole hour before its first record to the whole hour after its last, with an hour mark every two or three hours. */
function ribbonAxis(minutes: readonly number[]) {
  const start = Math.floor(Math.min(...minutes) / 60) * 60;
  const end = Math.ceil(Math.max(...minutes) / 60) * 60;
  const span = Math.max(60, end - start);
  const step = span > 12 * 60 ? 3 : 2;
  const ticks: number[] = [];
  for (let hour = Math.ceil(start / 60 / step) * step; hour * 60 <= end; hour += step) ticks.push(hour * 60);
  return { y: (value: number) => ((value - start) / span) * RIBBON_HEIGHT, height: RIBBON_HEIGHT, ticks };
}

/**
 * Yesterday as one ribbon in the Calendar's category colours, each piece of done work pinned with
 * a curved link at the time it stopped. The day's first and last record are named to the minute;
 * the last ends at the day's own end (a record running past it belongs to the next day). In
 * Korean the small hours read 자정 and 새벽.
 */
function DayRibbon({ brief, done }: { readonly brief: BriefDay; readonly done: readonly BriefDone[] }) {
  const c = useStandupCopy();
  const clock = useClock();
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
  const stops = done.map((entry) => ({ entry, at: stopOf(entry.threads, brief) }));
  const timed = stops.filter((stop): stop is { entry: BriefDone; at: string } => Boolean(stop.at)).map((stop) => ({ ...stop, minute: minute(stop.at) }));
  const untimed = stops.filter((stop) => !stop.at);
  const minutes = [...runs.flatMap((run) => [run.from, run.to]), ...timed.map((stop) => stop.minute)];
  if (minutes.length === 0) return <DoneList brief={brief} done={done} />;
  const axis = ribbonAxis(minutes);
  const dayEnd = 24 * 60 + (brief.dayStartMinutes ?? 240);
  const caps = runs.length > 0
    ? [Math.min(...runs.map((run) => run.from)), Math.min(Math.max(...runs.map((run) => run.to)), dayEnd)]
    : [];
  const hourLabel = new Intl.DateTimeFormat(locale, { hour: "numeric" });
  const capFormat = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" });
  const dawn = effectiveLanguage === "ko";
  const hourText = (hour: number) => {
    const h = hour % 24;
    if (dawn && h === 0) return "자정";
    if (dawn && h < 6) return "새벽 " + h + "시";
    return hourLabel.format(new Date(2000, 0, 1, h));
  };
  const clockAt = (value: number) => {
    const h = Math.floor(value / 60) % 24;
    const m = Math.round(value % 60);
    if (dawn && h < 6) return "새벽 " + (h === 0 ? 12 : h) + ":" + String(m).padStart(2, "0");
    return capFormat.format(new Date(2000, 0, 1, h, m));
  };
  // Labels keep their order and move down just enough not to touch, by their measured heights.
  let floor = -Infinity;
  const placed = [...timed].sort((a, b) => a.minute - b.minute).map((stop, index) => {
    const dot = axis.y(stop.minute);
    const top = Math.max(dot - 12, floor);
    floor = top + (heights[index] ?? RIBBON_LABEL_GUESS) + RIBBON_LABEL_GAP;
    return { ...stop, dot, top };
  });
  const height = Math.max(axis.height, floor);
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
        <div className="sb-ribbon__untimed">
          <p className="sb-section__label">{c.noTime}</p>
          <DoneList brief={brief} done={untimed.map((stop) => stop.entry)} compact />
        </div>
      ) : null}
    </div>
  );
}

/** The standup: yesterday on the left along the day it happened, today on the right. */
export function BriefStandupView({ brief, controller, icons }: {
  readonly brief: BriefDay;
  readonly controller: MorningBriefController;
  readonly icons: AppIconLookup;
}) {
  const c = useStandupCopy();
  const { effectiveLanguage, t } = useLocalization();
  const parts = standupParts(brief);
  const [open, setOpen] = useState(-1);
  const first = parts.next[0]?.position ?? -1;
  return (
    <div className="mb-drawer mb-list sb sb--split" data-remaking={controller.running || undefined}>
      <StandupHeader morning={shiftIsoDate(brief.sourceDay, 1)} />
      <div className="sb-split">
        <section className="sb-pane sb-pane--yesterday">
          <h3 className="sb-pane__title">{c.yesterdayPane(briefDayLabel(brief.sourceDay, effectiveLanguage))}</h3>
          <p className="sb-section__label">{c.yesterday}<span className="sb-section__count">{parts.done.length}</span></p>
          {parts.done.length > 0 ? <DayRibbon brief={brief} done={parts.done} /> : <Empty>{c.noDone}</Empty>}
        </section>
        <section className="sb-pane sb-pane--today">
          <h3 className="sb-pane__title">{c.todayPane}</h3>
          <section className="sb-section">
            <h3 className="sb-section__label">{c.today}<span className="sb-section__count">{parts.next.length}</span></h3>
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
        </section>
      </div>
      <StandupFooter brief={brief} controller={controller} />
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

