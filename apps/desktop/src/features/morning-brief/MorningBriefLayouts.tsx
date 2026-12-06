import { useLayoutEffect, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { AppGlyph } from "../../components/AppGlyph";
import { CATEGORY_COLORS } from "../../lib/activityLabels";
import { useLocalization } from "../localization/LocalizationContext";
import { DISPLAY_LANGUAGES } from "../localization/languageCatalog";
import { BriefHeader, Evidence, FeedbackButtons, MorningCat, PromptBox, SourceChip, useCopy } from "./MorningBriefParts";
import { briefDayLabel, type MorningBriefController } from "./useMorningBrief";
import type { BriefDay, BriefItem } from "./briefTypes";
import { BRIEF_V2_LAYOUTS, BriefV2View } from "./MorningBriefV2";
import { BRIEF_STANDUP_LAYOUTS, BriefStandupView, type BriefStandupLayout } from "./MorningBriefStandup";

/** Review candidates for the brief's list. Dev server only (?briefLayout=); production shows the sheet. */
export const BRIEF_LAYOUTS = ["sheet", "deck", "letter", "timeline", "drawer", "chat", "list", "gallery", ...BRIEF_V2_LAYOUTS, ...BRIEF_STANDUP_LAYOUTS] as const;
export type BriefLayout = (typeof BRIEF_LAYOUTS)[number];

export function resolveBriefLayout(search = typeof window === "undefined" ? "" : window.location.search, dev = import.meta.env.DEV): BriefLayout {
  const value = new URLSearchParams(search).get("briefLayout");
  return dev && (BRIEF_LAYOUTS as readonly string[]).includes(value ?? "") ? value as BriefLayout : "sheet";
}

export { BRIEF_MOTIONS, resolveBriefMotion, type BriefMotion } from "./briefMotion";

/**
 * The list covers the content panel, as Dayflow's brief does: the sidebar stays visible
 * and usable, and the brief takes the panel's place until it is closed.
 */
export function useContentPanelRect(active: boolean): CSSProperties | undefined {
  const [style, setStyle] = useState<CSSProperties | undefined>(undefined);
  useLayoutEffect(() => {
    if (!active) { setStyle(undefined); return; }
    const measure = () => {
      const panel = document.querySelector(".content");
      if (!panel) return setStyle(undefined);
      const rect = panel.getBoundingClientRect();
      // The Calendar button the sheet opens from and closes back into.
      const entry = document.querySelector(".morning-brief__entry")?.getBoundingClientRect();
      const origin = entry && entry.width > 0 && rect.width > 0 ? {
        "--brief-origin-x": entry.left + entry.width / 2 - rect.left + "px",
        "--brief-origin-y": entry.top + entry.height / 2 - rect.top + "px",
        "--brief-shrink-x": String(entry.width / rect.width),
        "--brief-shrink-y": String(entry.height / rect.height),
      } : {};
      setStyle({ top: rect.top, left: rect.left, width: rect.width, height: rect.height, ...origin } as CSSProperties);
    };
    measure();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    const panel = document.querySelector(".content");
    if (observer && panel) observer.observe(panel);
    window.addEventListener("resize", measure);
    return () => { observer?.disconnect(); window.removeEventListener("resize", measure); };
  }, [active]);
  return style;
}

/** Words only the review candidates use. They move into the translations once one is chosen. */
const REVIEW_COPY = {
  ko: {
    greeting: "좋은 아침이에요.",
    letterLede: (count: number, day: string) => day + "에 끝내지 못한 일이 " + count + "가지 있어요.",
    footnotes: "근거",
    copy: "프롬프트 복사",
    copied: "복사했어요",
    showEvidence: "근거 보기",
    hideEvidence: "근거 닫기",
    prev: "이전",
    next: "다음",
    stoppedAt: (time: string) => time + "에 멈춤",
    noTime: "시간 모름",
    timelineTitle: "어제 멈춘 곳",
    chatHello: (count: number) => "좋은 아침이에요! 어제 남은 일이 " + count + "가지 있어요. 하나씩 볼게요.",
    chatNext: "다음 거 보여줘",
    chatDone: "오늘은 여기까지",
    chatWhy: "왜 남았어?",
    signature: "Drifty가",
    screenCaption: "어제 멈춘 화면",
    screenOff: "화면 기록을 켜면 그때 화면이 보여요",
    stripSubtitle: (day: string, recorded: string) => day + " " + recorded + " 기록과 최근 에이전트 대화에서",
    duration: (hours: number, minutes: number) => (hours > 0 ? hours + "시간 " : "") + minutes + "분",
  },
  en: {
    greeting: "Good morning.",
    letterLede: (count: number, day: string) => count + " things were left open on " + day + ".",
    footnotes: "Evidence",
    copy: "Copy prompt",
    copied: "Copied",
    showEvidence: "Show evidence",
    hideEvidence: "Hide evidence",
    prev: "Back",
    next: "Next",
    stoppedAt: (time: string) => "Stopped at " + time,
    noTime: "Time unknown",
    timelineTitle: "Where you stopped",
    chatHello: (count: number) => "Good morning! " + count + " things were left open yesterday. Let's go one by one.",
    chatNext: "Show the next one",
    chatDone: "That's it for today",
    chatWhy: "Why is it open?",
    signature: "From Drifty",
    screenCaption: "Where you stopped",
    screenOff: "Turn on screen recording to see the screen from then",
    stripSubtitle: (day: string, recorded: string) => "From " + recorded + " recorded on " + day + " and your recent agent threads",
    duration: (hours: number, minutes: number) => (hours > 0 ? hours + "h " : "") + minutes + "m",
  },
};

function useReviewCopy() {
  const { effectiveLanguage } = useLocalization();
  return effectiveLanguage === "ko" ? REVIEW_COPY.ko : REVIEW_COPY.en;
}

export type BriefLayoutProps = {
  readonly brief: BriefDay;
  readonly items: readonly BriefItem[];
  readonly controller: MorningBriefController;
  readonly onClose: () => void;
  readonly icons: AppIconLookup;
};

export type AppIconLookup = Readonly<Record<string, string | null>>;

/**
 * A row's body that opens in place: it stays mounted so it can grow from nothing and fold back,
 * and while folded it is hidden from the keyboard and screen readers.
 */
export function Reveal({ open, children }: { readonly open: boolean; readonly children: ReactNode }) {
  return (
    <div className="mb-reveal" data-open={open || undefined} aria-hidden={!open || undefined}>
      <div className="mb-reveal__inner"><div className="mb-reveal__content">{children}</div></div>
    </div>
  );
}

const PIN_GAP_PERCENT = 4;

/** The header line for a list with the strip: the source day with how long it was recorded. */
function useStripSubtitle(brief: BriefDay): string | undefined {
  const { effectiveLanguage } = useLocalization();
  const c = useReviewCopy();
  const runs = brief.dayRuns ?? [];
  if (runs.length === 0) return undefined;
  const recorded = runs.reduce((sum, run) => sum + run.to - run.from, 0);
  return c.stripSubtitle(briefDayLabel(brief.sourceDay, effectiveLanguage), c.duration(Math.floor(recorded / 60), recorded % 60));
}

/**
 * Yesterday as one strip in the Calendar's category colours, with each item pinned at the
 * time its work stopped. The colour on the page comes from the person's own day.
 */
/**
 * Minutes after the source day's midnight a stop may sit at: the recorded day with an hour and a
 * half either side, or the whole logical day when nothing was recorded. Work that ended outside it,
 * like the night before, is not drawn on this day.
 */
export function dayWindow(brief: BriefDay): readonly [number, number] {
  const runs = brief.dayRuns ?? [];
  if (runs.length === 0) return [0, 28 * 60];
  return [Math.max(0, runs[0].from - 90), Math.min(28 * 60, runs[runs.length - 1].to + 90)];
}

/** What the strip can pin: an item to pick up or a piece of done work. */
export type StripEntry = Pick<BriefItem, "title" | "threads" | "apps">;

export function DayStrip({ brief, items, icons, active, hover = -1, onPick, marks = "pins" }: {
  readonly brief: BriefDay;
  readonly items: readonly StripEntry[];
  readonly icons: AppIconLookup;
  /** pins: an app icon per item above the track; ticks: a small mark on the track, for done work. */
  readonly marks?: "pins" | "ticks";
  readonly active: number;
  /** The list row under the pointer, so its pin lights up with it. */
  readonly hover?: number;
  readonly onPick: (index: number) => void;
}) {
  const { effectiveLanguage } = useLocalization();
  const c = useReviewCopy();
  const runs = brief.dayRuns ?? [];
  if (runs.length === 0) return null;
  const locale = DISPLAY_LANGUAGES.find((entry) => entry.value === effectiveLanguage)?.locale ?? "en-US";
  const [year, month, date] = brief.sourceDay.split("-").map(Number);
  const midnight = new Date(year, month - 1, date).getTime();
  const window = dayWindow(brief);
  const stops = items.flatMap((item, index) => {
    const at = latest(item.threads.map((thread) => thread.lastAt).filter((value): value is string => Boolean(value)));
    const minute = at ? (Date.parse(at) - midnight) / 60000 : NaN;
    // A thread that last moved away from this day has no place on it.
    return at && minute >= window[0] && minute < window[1] ? [{ item, index, at, minute }] : [];
  });
  const start = Math.floor(Math.min(runs[0].from, ...stops.map((stop) => stop.minute)) / 60) * 60;
  const end = Math.ceil(Math.max(runs[runs.length - 1].to, ...stops.map((stop) => stop.minute)) / 60) * 60;
  const span = Math.max(60, end - start);
  const percent = (minute: number) => ((minute - start) / span) * 100;
  const hourLabel = new Intl.DateTimeFormat(locale, { hour: "numeric" });
  const timeLabel = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" });
  const step = span > 12 * 60 ? 3 : 2;
  const ticks: number[] = [];
  for (let hour = Math.ceil(start / 60 / step) * step; hour * 60 <= end; hour += step) ticks.push(hour);
  // Pins that would touch sit one row higher.
  let lastLeft = -Infinity;
  let lastLevel = 1;
  const pins = [...stops].sort((a, b) => a.minute - b.minute).map((stop) => {
    const left = percent(stop.minute);
    const level = left - lastLeft < PIN_GAP_PERCENT && lastLevel === 0 ? 1 : 0;
    lastLeft = left;
    lastLevel = level;
    return { ...stop, left, level };
  });
  return (
    <section className="mb-strip" aria-label={briefDayLabel(brief.sourceDay, effectiveLanguage)}>
      <div className="mb-strip__chart" data-marks={marks}>
        {marks === "ticks" ? pins.map(({ item, index, at, left }) => (
          <span key={index} className="mb-strip__tick" style={{ left: left + "%" }} title={item.title + " · " + timeLabel.format(new Date(at))} />
        )) : null}
        {marks === "pins" ? pins.map(({ item, index, at, left, level }) => (
          <button
            key={index}
            type="button"
            className="mb-strip__pin"
            style={{ left: left + "%" }}
            data-level={level || undefined}
            data-hover={hover === index || undefined}
            aria-pressed={active === index}
            aria-label={item.title + " · " + c.stoppedAt(timeLabel.format(new Date(at)))}
            title={item.title + " · " + c.stoppedAt(timeLabel.format(new Date(at)))}
            onClick={() => onPick(index)}
          >
            {item.apps?.[0]
              ? <AppGlyph appName={item.apps[0]} iconSrc={icons[item.apps[0]] ?? null} size="sm" />
              : <span className="mb-strip__pin-num">{index + 1}</span>}
          </button>
        )) : null}
        <div className="mb-strip__track">
          {runs.map((run, index) => (
            <span
              key={index}
              className="mb-strip__run"
              style={{ left: percent(run.from) + "%", width: ((run.to - run.from) / span) * 100 + "%", background: "color-mix(in srgb, " + (CATEGORY_COLORS[run.category as keyof typeof CATEGORY_COLORS] ?? "var(--category-unknown)") + " 80%, var(--surface))" }}
            />
          ))}
        </div>
      </div>
      <div className="mb-strip__ticks" aria-hidden="true">
        {ticks.map((hour) => {
          const left = percent(hour * 60);
          return <span key={hour} style={{ left: left + "%" }} data-edge={left < 3 ? "start" : left > 97 ? "end" : undefined}>{hourLabel.format(new Date(2000, 0, 1, hour % 24))}</span>;
        })}
      </div>
    </section>
  );
}

/** The item's main app icon, with a second app tucked into its corner, or its number when no app was cited. */
export function ItemLead({ item, position, icons }: { readonly item: BriefItem; readonly position: number; readonly icons: AppIconLookup }) {
  const [app, second] = item.apps ?? [];
  if (!app) return <span className="morning-brief__num">{position}</span>;
  return (
    <span className="mb-app" title={[app, second].filter(Boolean).join(" · ")}>
      <AppGlyph appName={app} iconSrc={icons[app] ?? null} size="sm" />
      {second ? <span className="mb-app__second"><AppGlyph appName={second} iconSrc={icons[second] ?? null} size="sm" /></span> : null}
    </span>
  );
}

/**
 * Where the work stopped: a frame from the person's own screen recording, or, with
 * recording off, a card of the app and window it was in.
 */
export function ScreenShot({ item, icons, wide = false }: { readonly item: BriefItem; readonly icons: AppIconLookup; readonly wide?: boolean }) {
  const c = useReviewCopy();
  const timeOf = useTimeLabel();
  const time = timeOf(item);
  if (item.screen) {
    return (
      <figure className={"mb-shot" + (wide ? " mb-shot--wide" : "")}>
        <img src={item.screen.url} alt="" />
        <figcaption><span>{c.screenCaption}</span>{time ? <span>{time}</span> : null}<span className="mb-shot__window">{item.screen.window}</span></figcaption>
      </figure>
    );
  }
  const app = item.apps?.[0];
  const windowTitle = item.activity[0] ?? item.threads[0]?.title;
  if (!app && !windowTitle) return null;
  return (
    <figure className={"mb-shot mb-shot--card" + (wide ? " mb-shot--wide" : "")}>
      <div className="mb-window">
        {app ? <span className="mb-window__icon"><AppGlyph appName={app} iconSrc={icons[app] ?? null} size="lg" /></span> : null}
        <div className="mb-window__text">
          {windowTitle ? <strong>{windowTitle}</strong> : null}
          <span>{[app, time ? c.stoppedAt(time) : null].filter(Boolean).join(" · ")}</span>
        </div>
      </div>
      <figcaption className="mb-window__hint">{c.screenOff}</figcaption>
    </figure>
  );
}

function Kicker({ today }: { readonly today: string }) {
  const { effectiveLanguage, t } = useLocalization();
  return (
    <p className="morning-brief__kicker">
      {t("brief.header.kicker", { date: briefDayLabel(today, effectiveLanguage) })}
      <span className="status-badge status-badge--beta morning-brief__badge">{t("common.beta")}</span>
    </p>
  );
}

function useHeadline(count: number) {
  const { t } = useLocalization();
  return count === 0 ? t("brief.header.countNone") : count === 1 ? t("brief.header.countOne") : t("brief.header.count", { count: String(count) });
}

function Feedback({ brief, position, controller, labels = true }: { readonly brief: BriefDay; readonly position: number; readonly controller: MorningBriefController; readonly labels?: boolean }) {
  return <FeedbackButtons showLabels={labels} value={brief.feedback[String(position)]} onChange={(next) => controller.setFeedback(brief.day, position, next)} />;
}

function CopyButton({ item, onCopied, quiet = false }: { readonly item: BriefItem; readonly onCopied: () => void; readonly quiet?: boolean }) {
  const c = useReviewCopy();
  const { copied, copy } = useCopy(onCopied);
  if (!item.prompt) return null;
  return (
    <button type="button" className={quiet ? "morning-brief__link morning-brief__copy-link" : "modal-btn modal-btn--primary morning-brief__copy"} onClick={() => copy(item.prompt ?? "")}>
      {copied ? c.copied : c.copy}
    </button>
  );
}

function latest(values: readonly string[]): string | undefined {
  return [...values].sort()[values.length - 1];
}

function useTimeLabel() {
  const { effectiveLanguage } = useLocalization();
  const locale = DISPLAY_LANGUAGES.find((entry) => entry.value === effectiveLanguage)?.locale ?? "en-US";
  const format = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" });
  return (item: BriefItem) => {
    const at = latest(item.threads.map((thread) => thread.lastAt).filter((value): value is string => Boolean(value)));
    return at ? format.format(new Date(at)) : null;
  };
}

/** B. One card at a time, the prompt up front, evidence on request. */
function DeckLayout({ brief, items, controller }: BriefLayoutProps) {
  const c = useReviewCopy();
  const headline = useHeadline(items.length);
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);
  const item = items[index];
  const go = (next: number) => {
    if (next < 0 || next >= items.length) return;
    setIndex(next);
    setOpen(false);
    controller.reportWhy(next + 1);
  };
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowRight") go(index + 1);
    if (event.key === "ArrowLeft") go(index - 1);
  };
  return (
    <div className="mb-deck" onKeyDown={onKey}>
      <header className="mb-deck__head">
        <Kicker today={controller.today} />
        <h2 className="morning-brief__headline">{headline}</h2>
        <div className="mb-deck__dots">
          {items.map((entry, position) => (
            <button
              key={position}
              type="button"
              aria-label={position + 1 + ". " + entry.title}
              aria-current={position === index || undefined}
              data-feedback={brief.feedback[String(position + 1)] ?? undefined}
              onClick={() => go(position)}
            />
          ))}
        </div>
      </header>
      <article className="mb-deck__card" key={index} aria-live="polite">
        <p className="morning-brief__detail-count">{index + 1} / {items.length}</p>
        <h3 className="mb-deck__title">{item.title}</h3>
        <p className="morning-brief__detail-why">{item.why}</p>
        <PromptBox item={item} onCopied={() => controller.reportCopy(index + 1)} />
        <button type="button" className="morning-brief__link mb-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? c.hideEvidence : c.showEvidence}
        </button>
        {open ? <Evidence item={item} /> : null}
      </article>
      <footer className="mb-deck__nav">
        <Feedback brief={brief} position={index + 1} controller={controller} />
        <span className="morning-brief__spacer" />
        <button type="button" className="modal-btn modal-btn--secondary" disabled={index === 0} onClick={() => go(index - 1)}>{c.prev}</button>
        <button type="button" className="modal-btn modal-btn--primary morning-brief__initial" disabled={index === items.length - 1} onClick={() => go(index + 1)}>{c.next}</button>
      </footer>
    </div>
  );
}

/** C. A short note from Drifty, with the evidence as footnotes. */
function LetterLayout({ brief, items, controller }: BriefLayoutProps) {
  const c = useReviewCopy();
  const { effectiveLanguage } = useLocalization();
  return (
    <div className="mb-letter">
      <div className="mb-letter__paper">
        <Kicker today={controller.today} />
        <h2 className="mb-letter__greeting">{c.greeting}</h2>
        <p className="mb-letter__lede">{c.letterLede(items.length, briefDayLabel(brief.sourceDay, effectiveLanguage))}</p>
        <ol className="mb-letter__list">
          {items.map((item, index) => (
            <li key={index} data-feedback={brief.feedback[String(index + 1)] ?? undefined}>
              <h3 className="mb-letter__title">{item.title}<sup>{index + 1}</sup></h3>
              <p className="mb-letter__why">{item.why}</p>
              <div className="mb-letter__actions">
                <CopyButton item={item} quiet onCopied={() => controller.reportCopy(index + 1)} />
                <Feedback brief={brief} position={index + 1} controller={controller} labels={false} />
              </div>
            </li>
          ))}
        </ol>
        <div className="mb-letter__notes">
          <p className="morning-brief__label">{c.footnotes}</p>
          <ol>
            {items.map((item, index) => (
              <li key={index}>
                <sup>{index + 1}</sup>
                <div>
                  {item.openSignal ? <p className="mb-letter__signal">“{item.openSignal}”</p> : null}
                  <div className="morning-brief__sources">{item.threads.map((thread, key) => <SourceChip key={key} thread={thread} />)}</div>
                </div>
              </li>
            ))}
          </ol>
        </div>
        <div className="mb-letter__sign"><span>{c.signature}</span><MorningCat /></div>
      </div>
    </div>
  );
}

/** D. Yesterday as a timeline: each item pinned where its thread stopped. */
function TimelineLayout({ brief, items, controller, icons }: BriefLayoutProps) {
  const c = useReviewCopy();
  const timeOf = useTimeLabel();
  const order = items.map((item, index) => ({ index, at: latest(item.threads.map((thread) => thread.lastAt ?? "")) ?? "" }))
    .sort((a, b) => (a.at && b.at ? a.at.localeCompare(b.at) : a.at ? -1 : b.at ? 1 : a.index - b.index))
    .map((entry) => entry.index);
  const [selected, setSelected] = useState(order[0] ?? 0);
  const item = items[selected];
  const time = timeOf(item);
  return (
    <div className="morning-brief__sheet mb-tl">
      <aside className="morning-brief__rail">
        <BriefHeader today={controller.today} sourceDay={brief.sourceDay} count={items.length} />
        <p className="morning-brief__label mb-tl__caption">{c.timelineTitle}</p>
        <ol className="mb-tl__line">
          {order.map((index) => (
            <li key={index}>
              <button
                type="button"
                className={"mb-tl__node" + (index === selected ? " morning-brief__initial" : "")}
                aria-current={index === selected || undefined}
                data-feedback={brief.feedback[String(index + 1)] ?? undefined}
                onClick={() => { setSelected(index); controller.reportWhy(index + 1); }}
              >
                <span className="mb-tl__time">{timeOf(items[index]) ?? c.noTime}</span>
                <span className="mb-tl__dot" aria-hidden="true" />
                <span className="mb-tl__title">{items[index].title}</span>
              </button>
            </li>
          ))}
        </ol>
      </aside>
      <div className="morning-brief__pane">
        <article className="morning-brief__detail" key={selected} aria-live="polite">
          <p className="morning-brief__detail-count">{time ? c.stoppedAt(time) : c.noTime}</p>
          <h3 className="morning-brief__detail-title">{item.title}</h3>
          <p className="morning-brief__detail-why">{item.why}</p>
          <ScreenShot item={item} icons={icons} wide />
          <PromptBox item={item} onCopied={() => controller.reportCopy(selected + 1)} />
          <Evidence item={item} />
          <div className="morning-brief__detail-feedback"><Feedback brief={brief} position={selected + 1} controller={controller} /></div>
        </article>
      </div>
    </div>
  );
}

/** E. A drawer beside the Calendar: a compact list that opens one item in place. */
function DrawerLayout({ brief, items, controller }: BriefLayoutProps) {
  const [open, setOpen] = useState(0);
  return (
    <div className="mb-drawer">
      <BriefHeader today={controller.today} sourceDay={brief.sourceDay} count={items.length} />
      <ol className="mb-drawer__list">
        {items.map((item, index) => (
          <li key={index} data-open={open === index || undefined} data-feedback={brief.feedback[String(index + 1)] ?? undefined}>
            <button
              type="button"
              className={"mb-drawer__row" + (index === 0 ? " morning-brief__initial" : "")}
              aria-expanded={open === index}
              onClick={() => { setOpen(open === index ? -1 : index); if (open !== index) controller.reportWhy(index + 1); }}
            >
              <span className="morning-brief__num">{index + 1}</span>
              <span className="mb-drawer__titles"><strong>{item.title}</strong><span>{item.why}</span></span>
              <svg className="mb-drawer__chevron" viewBox="0 0 24 24" width={14} height={14} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
            </button>
            {open === index ? (
              <div className="mb-drawer__body">
                <PromptBox item={item} compact onCopied={() => controller.reportCopy(index + 1)} />
                <Evidence item={item} />
                <Feedback brief={brief} position={index + 1} controller={controller} />
              </div>
            ) : null}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** F. Drifty says it: the list arrives as a short conversation, one item at a time. */
function ChatLayout({ brief, items, controller, onClose, icons }: BriefLayoutProps) {
  const c = useReviewCopy();
  const [shown, setShown] = useState(1);
  const [why, setWhy] = useState<number | null>(null);
  return (
    <div className="mb-chat">
      <header className="mb-chat__head"><Kicker today={controller.today} /></header>
      <div className="mb-chat__log" aria-live="polite">
        <div className="mb-chat__msg">
          <span className="mb-chat__avatar"><MorningCat /></span>
          <p className="mb-chat__bubble">{c.chatHello(items.length)}</p>
        </div>
        {items.slice(0, shown).map((item, index) => (
          <div key={index} className="mb-chat__msg mb-chat__msg--card" data-feedback={brief.feedback[String(index + 1)] ?? undefined}>
            <span className="mb-chat__avatar" aria-hidden="true" />
            <div className="mb-chat__card">
              <p className="morning-brief__detail-count">{index + 1} / {items.length}</p>
              <h3 className="mb-chat__title">{item.title}</h3>
              <p className="mb-chat__why">{item.why}</p>
              <ScreenShot item={item} icons={icons} wide />
              <div className="mb-chat__actions">
                <CopyButton item={item} onCopied={() => controller.reportCopy(index + 1)} />
                <button type="button" className="morning-brief__link" aria-expanded={why === index} onClick={() => setWhy(why === index ? null : index)}>{c.chatWhy}</button>
                <span className="morning-brief__spacer" />
                <Feedback brief={brief} position={index + 1} controller={controller} labels={false} />
              </div>
              {why === index ? <Evidence item={item} /> : null}
            </div>
          </div>
        ))}
      </div>
      <div className="mb-chat__replies">
        {shown < items.length ? (
          <button type="button" className="mb-chat__reply morning-brief__initial" onClick={() => { setShown(shown + 1); controller.reportWhy(shown + 1); }}>{c.chatNext}</button>
        ) : null}
        <button type="button" className="mb-chat__reply" onClick={onClose}>{c.chatDone}</button>
      </div>
    </div>
  );
}

/** G. Every item visible at once; one opens in place with its prompt, evidence on request. */
function ListLayout({ brief, items, controller, icons }: BriefLayoutProps) {
  const c = useReviewCopy();
  const timeOf = useTimeLabel();
  const [open, setOpen] = useState(0);
  const [evidence, setEvidence] = useState(false);
  const [hover, setHover] = useState(-1);
  const stripSubtitle = useStripSubtitle(brief);
  return (
    <div className="mb-drawer mb-list">
      <BriefHeader today={controller.today} sourceDay={brief.sourceDay} count={items.length} subtitle={stripSubtitle} />
      <DayStrip
        brief={brief}
        items={items}
        icons={icons}
        active={open}
        hover={hover}
        onPick={(index) => { if (open !== index) { setOpen(index); setEvidence(false); controller.reportWhy(index + 1); } }}
      />
      <ol className="mb-drawer__list">
        {items.map((item, index) => {
          const time = timeOf(item);
          const folder = item.threads[0]?.folder;
          return (
            <li key={index} data-open={open === index || undefined} data-feedback={brief.feedback[String(index + 1)] ?? undefined} onMouseEnter={() => setHover(index)} onMouseLeave={() => setHover(-1)}>
              <button
                type="button"
                className={"mb-drawer__row" + (index === 0 ? " morning-brief__initial" : "")}
                aria-expanded={open === index}
                onClick={() => { setOpen(open === index ? -1 : index); setEvidence(false); if (open !== index) controller.reportWhy(index + 1); }}
              >
                <ItemLead item={item} position={index + 1} icons={icons} />
                <span className="mb-drawer__titles">
                  <strong>{item.title}</strong>
                  <span>{item.why}</span>
                  {time || folder ? <em className="mb-list__meta">{[time ? c.stoppedAt(time) : null, folder].filter(Boolean).join(" · ")}</em> : null}
                </span>
                <svg className="mb-drawer__chevron" viewBox="0 0 24 24" width={14} height={14} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
              </button>
              <Reveal open={open === index}>
                <div className="mb-drawer__body">
                  <div className="mb-list__work mb-list__work--shot">
                    <ScreenShot item={item} icons={icons} />
                    <PromptBox item={item} compact onCopied={() => controller.reportCopy(index + 1)} />
                  </div>
                  <div className="mb-list__foot">
                    <button type="button" className="morning-brief__link" aria-expanded={evidence && open === index} onClick={() => setEvidence(!evidence)}>{evidence && open === index ? c.hideEvidence : c.showEvidence}</button>
                    <span className="morning-brief__spacer" />
                    <Feedback brief={brief} position={index + 1} controller={controller} />
                  </div>
                  {evidence && open === index ? <Evidence item={item} /> : null}
                </div>
              </Reveal>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** H. Picture cards: each item led by the screen where it stopped, all at once. */
function GalleryLayout({ brief, items, controller, icons }: BriefLayoutProps) {
  const c = useReviewCopy();
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div className="mb-gallery">
      <BriefHeader today={controller.today} sourceDay={brief.sourceDay} count={items.length} />
      <ol className="mb-gallery__grid">
        {items.map((item, index) => (
          <li key={index} className="mb-gallery__card" data-feedback={brief.feedback[String(index + 1)] ?? undefined}>
            <ScreenShot item={item} icons={icons} />
            <div className="mb-gallery__body">
              <div className="mb-gallery__title">{item.screen ? <ItemLead item={item} position={index + 1} icons={icons} /> : null}<h3>{item.title}</h3></div>
              <p className="mb-gallery__why">{item.why}</p>
              <button type="button" className="morning-brief__link mb-gallery__more" aria-expanded={open === index} onClick={() => { setOpen(open === index ? null : index); if (open !== index) controller.reportWhy(index + 1); }}>{open === index ? c.hideEvidence : c.showEvidence}</button>
              {open === index ? <Evidence item={item} /> : null}
              <div className="mb-gallery__actions">
                <CopyButton item={item} onCopied={() => controller.reportCopy(index + 1)} />
                <span className="morning-brief__spacer" />
                <Feedback brief={brief} position={index + 1} controller={controller} labels={false} />
              </div>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function BriefLayoutView({ layout, ...props }: BriefLayoutProps & { readonly layout: Exclude<BriefLayout, "sheet"> }) {
  switch (layout) {
    case "deck": return <DeckLayout {...props} />;
    case "letter": return <LetterLayout {...props} />;
    case "timeline": return <TimelineLayout {...props} />;
    case "drawer": return <DrawerLayout {...props} />;
    case "chat": return <ChatLayout {...props} />;
    case "list": return <ListLayout {...props} />;
    case "gallery": return <GalleryLayout {...props} />;
    case "standup-a": case "standup-b": case "standup-c": case "standup-c1": case "standup-c2": case "standup-c3": case "standup-c4": case "standup-cn1": case "standup-cn2": case "standup-cn3": case "standup-cn4": case "standup-cn5": case "standup-cn6": case "standup-g1": case "standup-g2": case "standup-g3": case "standup-g4": case "standup-g5": case "standup-r1": case "standup-r2": case "standup-r3": case "standup-r4": case "standup-r5": case "standup-r6": case "standup-r7":
      return <BriefStandupView layout={layout as BriefStandupLayout} {...props} />;
    default: return <BriefV2View layout={layout} {...props} />;
  }
}
