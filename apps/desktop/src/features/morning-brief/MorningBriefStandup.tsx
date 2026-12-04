import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { shiftIsoDate } from "@drifty/domain";
import { AppGlyph } from "../../components/AppGlyph";
import { CATEGORY_COLORS } from "../../lib/activityLabels";
import { useLocalization } from "../localization/LocalizationContext";
import { DISPLAY_LANGUAGES } from "../localization/languageCatalog";
import { DayStrip, Reveal, dayWindow, type AppIconLookup, type BriefLayoutProps } from "./MorningBriefLayouts";
import { Evidence, FeedbackButtons, useCopy } from "./MorningBriefParts";
import { standupParts, standupText, type PlacedItem } from "./briefStandup";
import { briefDayLabel, type MorningBriefController } from "./useMorningBrief";
import type { BriefDay, BriefDone, BriefItemThread } from "./briefTypes";

/**
 * The morning standup, three review candidates that differ in the order of its parts
 * (?briefLayout=standup-*, dev server only). The words are review copy until one is chosen.
 * A note: yesterday, today, then what waits on the person, read top to bottom like the copy.
 * B inbox: what waits on the person first, as questions; yesterday last, as a receipt.
 * C split: yesterday on the left along the day it happened, today on the right.
 */
export const BRIEF_STANDUP_LAYOUTS = ["standup-a", "standup-b", "standup-c"] as const;
export type BriefStandupLayout = (typeof BRIEF_STANDUP_LAYOUTS)[number];

const COPY = {
  ko: {
    noteTitle: "오늘 스탠드업",
    inboxTitle: (waiting: number, next: number) => waiting > 0 ? "답할 것 " + waiting + "개" + (next > 0 ? ", 이어갈 것 " + next + "개" : "") : next > 0 ? "이어갈 것 " + next + "개" : "오늘은 조용해요",
    splitTitle: "어제와 오늘",
    yesterday: "어제 한 일",
    today: "오늘 이어서 할 일",
    waiting: "내 답을 기다리는 일",
    todayPane: "오늘",
    yesterdayPane: (day: string) => "어제 · " + day,
    copy: "스탠드업 복사",
    copied: "복사했어요",
    copyHint: "어제 한 일, 오늘 할 일, 기다리는 일을 그대로 복사해요",
    textYesterday: (day: string) => "어제 (" + day + ")",
    textToday: "오늘",
    textWaiting: "내 답을 기다리는 일",
    noDone: "어제 끝낸 일은 기록에서 찾지 못했어요",
    noNext: "이어서 할 일은 없어요",
    noWaiting: "지금 기다리는 답은 없어요",
    noTime: "그 밖에",
    subtitle: (day: string, recorded: string) => day + " " + recorded + " 기록과 최근 에이전트 대화에서",
    duration: (hours: number, minutes: number) => (hours > 0 ? hours + "시간 " : "") + minutes + "분",
    asked: "묻는 것",
  },
  en: {
    noteTitle: "Today's standup",
    inboxTitle: (waiting: number, next: number) => waiting > 0 ? waiting + " to answer" + (next > 0 ? ", " + next + " to pick up" : "") : next > 0 ? next + " to pick up" : "A quiet morning",
    splitTitle: "Yesterday and today",
    yesterday: "Done yesterday",
    today: "Pick up today",
    waiting: "Waiting on me",
    todayPane: "Today",
    yesterdayPane: (day: string) => "Yesterday · " + day,
    copy: "Copy standup",
    copied: "Copied",
    copyHint: "Copy what you did, what's next and what waits on you",
    textYesterday: (day: string) => "Yesterday (" + day + ")",
    textToday: "Today",
    textWaiting: "Waiting on me",
    noDone: "No finished work found in yesterday's records",
    noNext: "Nothing to pick up",
    noWaiting: "Nothing is waiting on you",
    noTime: "Also",
    subtitle: (day: string, recorded: string) => "From " + recorded + " recorded on " + day + " and your recent agent threads",
    duration: (hours: number, minutes: number) => (hours > 0 ? hours + "h " : "") + minutes + "m",
    asked: "Asked",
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

/** When an entry's threads last moved, if that was within the recorded day (give or take a little). */
function stopOf(threads: readonly BriefItemThread[], brief: BriefDay): string | undefined {
  const minute = dayClock(brief.sourceDay);
  const [from, to] = dayWindow(brief);
  return threads
    .map((thread) => thread.lastAt)
    .filter((at): at is string => Boolean(at) && minute(at as string) >= from && minute(at as string) < to)
    .sort()
    .pop();
}

function useClock() {
  const { effectiveLanguage } = useLocalization();
  const locale = DISPLAY_LANGUAGES.find((entry) => entry.value === effectiveLanguage)?.locale ?? "en-US";
  const format = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" });
  return (iso: string | undefined) => (iso ? format.format(new Date(iso)) : null);
}

/** The app an entry happened in: its first cited app, or the agent's own app. */
function Lead({ apps, threads, icons, size = "sm" }: { readonly apps?: readonly string[]; readonly threads: readonly BriefItemThread[]; readonly icons: AppIconLookup; readonly size?: "sm" | "md" }) {
  const app = apps?.[0] ?? agentApp(threads[0], icons);
  if (!app) return <span className="sb-lead sb-lead--none" aria-hidden="true" />;
  return <span className="mb-app sb-lead" data-size={size} title={app}><AppGlyph appName={app} iconSrc={icons[app] ?? null} size="sm" /></span>;
}

function CheckGlyph() {
  return (
    <svg className="sb-check" viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" /><path d="m8.5 12.5 2.5 2.5 4.5-5" />
    </svg>
  );
}

function StandupCopyButton({ brief }: { readonly brief: BriefDay }) {
  const c = useStandupCopy();
  const { effectiveLanguage } = useLocalization();
  const { copied, copy } = useCopy(() => undefined);
  const text = () => standupText(brief, { yesterday: c.textYesterday(briefDayLabel(brief.sourceDay, effectiveLanguage)), today: c.textToday, waiting: c.textWaiting });
  return (
    <button type="button" className="modal-btn modal-btn--secondary sb-copy" title={c.copyHint} data-copied={copied || undefined} onClick={() => copy(text())}>
      <svg viewBox="0 0 24 24" width={15} height={15} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {copied ? <path d="m5 12.5 4.5 4.5L19 7.5" /> : <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" /></>}
      </svg>
      <span>{copied ? c.copied : c.copy}</span>
    </button>
  );
}

function StandupHeader({ brief, title }: { readonly brief: BriefDay; readonly title: string }) {
  const { effectiveLanguage, t } = useLocalization();
  const c = useStandupCopy();
  const runs = brief.dayRuns ?? [];
  const recorded = runs.reduce((sum, run) => sum + run.to - run.from, 0);
  const day = briefDayLabel(brief.sourceDay, effectiveLanguage);
  return (
    <header className="morning-brief__hero sb-head">
      <div className="morning-brief__hero-text">
        <p className="morning-brief__kicker">
          {t("brief.header.kicker", { date: briefDayLabel(shiftIsoDate(brief.sourceDay, 1), effectiveLanguage) })}
          <span className="status-badge status-badge--beta morning-brief__badge">{t("common.beta")}</span>
        </p>
        <h2 className="morning-brief__headline">{title}</h2>
        <p className="morning-brief__subtitle">{recorded > 0 ? c.subtitle(day, c.duration(Math.floor(recorded / 60), recorded % 60)) : t("brief.subtitle", { date: day })}</p>
      </div>
      <StandupCopyButton brief={brief} />
    </header>
  );
}

function Section({ label, count, children, className }: { readonly label: string; readonly count: number; readonly children: ReactNode; readonly className?: string }) {
  return (
    <section className={"sb-section" + (className ? " " + className : "")}>
      <h3 className="sb-section__label">{label}<span className="sb-section__count">{count}</span></h3>
      {children}
    </section>
  );
}

function Empty({ children }: { readonly children: ReactNode }) {
  return <p className="sb-empty">{children}</p>;
}

/** Yesterday's done work as a checklist: what got done, then when. */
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

/** One of today's items: the action, then the question it waits on or why it is open; opens in place for the evidence. */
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
  const time = clock(stopOf(item.threads, brief));
  const folder = item.threads[0]?.folder;
  return (
    <li data-open={open || undefined} data-waiting={item.waiting ? true : undefined} data-feedback={brief.feedback[String(position)] ?? undefined}>
      <button type="button" className={"mb-drawer__row" + (first ? " morning-brief__initial" : "")} aria-expanded={open} onClick={onToggle}>
        <Lead apps={item.apps} threads={item.threads} icons={icons} />
        <span className="mb-drawer__titles">
          <strong>{item.title}</strong>
          {item.waiting ? <span className="sb-ask"><b>{c.asked}</b>{item.waiting}</span> : <span>{item.why}</span>}
          {time || folder ? <em className="mb-list__meta">{[time, folder].filter(Boolean).join(" · ")}</em> : null}
        </span>
        <svg className="mb-drawer__chevron" viewBox="0 0 24 24" width={14} height={14} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      <Reveal open={open}>
        <div className="mb-drawer__body">
          {item.waiting ? <p className="sb-why">{item.why}</p> : null}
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

function ItemList({ brief, entries, controller, icons, open, setOpen, firstPosition }: {
  readonly brief: BriefDay;
  readonly entries: readonly PlacedItem[];
  readonly controller: MorningBriefController;
  readonly icons: AppIconLookup;
  readonly open: number;
  readonly setOpen: (position: number) => void;
  readonly firstPosition: number;
}) {
  return (
    <ol className="mb-drawer__list sb-items">
      {entries.map((entry) => (
        <ItemRow
          key={entry.position}
          brief={brief}
          entry={entry}
          open={open === entry.position}
          first={entry.position === firstPosition}
          onToggle={() => { setOpen(open === entry.position ? -1 : entry.position); if (open !== entry.position) controller.reportWhy(entry.position); }}
          controller={controller}
          icons={icons}
        />
      ))}
    </ol>
  );
}

/** A. Yesterday, today, then what waits on you: the page reads like the standup it copies. */
function NoteLayout({ brief, controller, icons }: BriefLayoutProps) {
  const c = useStandupCopy();
  const parts = standupParts(brief);
  const [open, setOpen] = useState(-1);
  const first = (parts.next[0] ?? parts.waiting[0])?.position ?? -1;
  return (
    <div className="mb-drawer mb-list sb sb--note">
      <StandupHeader brief={brief} title={c.noteTitle} />
      <DayStrip brief={brief} items={parts.done} icons={icons} active={-1} onPick={() => undefined} marks="ticks" />
      <Section label={c.yesterday} count={parts.done.length}>
        {parts.done.length > 0 ? <DoneList brief={brief} done={parts.done} compact /> : <Empty>{c.noDone}</Empty>}
      </Section>
      <Section label={c.today} count={parts.next.length}>
        {parts.next.length > 0 ? <ItemList brief={brief} entries={parts.next} controller={controller} icons={icons} open={open} setOpen={setOpen} firstPosition={first} /> : <Empty>{c.noNext}</Empty>}
      </Section>
      <Section label={c.waiting} count={parts.waiting.length}>
        {parts.waiting.length > 0 ? <ItemList brief={brief} entries={parts.waiting} controller={controller} icons={icons} open={open} setOpen={setOpen} firstPosition={first} /> : <Empty>{c.noWaiting}</Empty>}
      </Section>
    </div>
  );
}

/** A question an agent left for the person, led by the question itself. */
function AskCard({ brief, entry, controller, icons, first }: { readonly brief: BriefDay; readonly entry: PlacedItem; readonly controller: MorningBriefController; readonly icons: AppIconLookup; readonly first: boolean }) {
  const clock = useClock();
  const { item, position } = entry;
  const thread = item.threads.find((candidate) => candidate.lastAgent) ?? item.threads[0];
  const time = clock(stopOf(item.threads, brief));
  return (
    <li className="sb-card" data-feedback={brief.feedback[String(position)] ?? undefined}>
      <p className={"sb-card__ask" + (first ? " morning-brief__initial" : "")} tabIndex={first ? -1 : undefined}>{item.waiting}</p>
      <div className="sb-card__about">
        <Lead apps={item.apps} threads={item.threads} icons={icons} />
        <span className="sb-card__title">{item.title}</span>
        {time || thread?.folder ? <span className="mb-list__meta">{[thread?.folder, time].filter(Boolean).join(" · ")}</span> : null}
        <span className="morning-brief__spacer" />
        <FeedbackButtons value={brief.feedback[String(position)]} onChange={(next) => controller.setFeedback(brief.day, position, next)} />
      </div>
      {thread?.lastAgent ? <blockquote className="sb-card__said">{thread.lastAgent}</blockquote> : null}
    </li>
  );
}

/** B. What waits on you first, as the questions themselves; yesterday last, as a receipt. */
function InboxLayout({ brief, controller, icons }: BriefLayoutProps) {
  const c = useStandupCopy();
  const parts = standupParts(brief);
  const [open, setOpen] = useState(-1);
  return (
    <div className="mb-drawer mb-list sb sb--inbox">
      <StandupHeader brief={brief} title={c.inboxTitle(parts.waiting.length, parts.next.length)} />
      {parts.waiting.length > 0 ? (
        <Section label={c.waiting} count={parts.waiting.length}>
          <ol className="sb-cards">
            {parts.waiting.map((entry, index) => <AskCard key={entry.position} brief={brief} entry={entry} controller={controller} icons={icons} first={index === 0} />)}
          </ol>
        </Section>
      ) : null}
      {parts.next.length > 0 ? (
        <Section label={c.today} count={parts.next.length}>
          <ItemList brief={brief} entries={parts.next} controller={controller} icons={icons} open={open} setOpen={setOpen} firstPosition={parts.waiting.length > 0 ? -1 : parts.next[0].position} />
        </Section>
      ) : null}
      <Section label={c.yesterday} count={parts.done.length} className="sb-receipt">
        <DayStrip brief={brief} items={parts.done} icons={icons} active={-1} onPick={() => undefined} marks="ticks" />
        {parts.done.length > 0 ? <DoneList brief={brief} done={parts.done} compact /> : <Empty>{c.noDone}</Empty>}
      </Section>
    </div>
  );
}

const RIBBON_HEIGHT = 440;
const RIBBON_LABEL_GAP = 10;
const RIBBON_LABEL_GUESS = 40;

/** Yesterday standing up: the day as a ribbon in its category colours, done work pinned where it finished. */
function DayRibbon({ brief, done }: { readonly brief: BriefDay; readonly done: readonly BriefDone[] }) {
  const c = useStandupCopy();
  const clock = useClock();
  const { effectiveLanguage } = useLocalization();
  const locale = DISPLAY_LANGUAGES.find((entry) => entry.value === effectiveLanguage)?.locale ?? "en-US";
  const hourLabel = new Intl.DateTimeFormat(locale, { hour: "numeric" });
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
  // Nothing to pin on the day (all of it ended the night before or after): the plain list says it better.
  if (minutes.length === 0 || timed.length === 0) return <DoneList brief={brief} done={done} />;
  const start = Math.floor(Math.min(...minutes) / 60) * 60;
  const end = Math.ceil(Math.max(...minutes) / 60) * 60;
  const span = Math.max(60, end - start);
  const y = (value: number) => ((value - start) / span) * RIBBON_HEIGHT;
  const step = span > 12 * 60 ? 3 : 2;
  const ticks: number[] = [];
  for (let hour = Math.ceil(start / 60 / step) * step; hour * 60 <= end; hour += step) ticks.push(hour);
  // Labels keep their order and move down just enough not to touch, by their measured heights.
  let floor = -Infinity;
  const placed = [...timed].sort((a, b) => a.minute - b.minute).map((stop, index) => {
    const dot = y(stop.minute);
    const top = Math.max(dot - 12, floor);
    floor = top + (heights[index] ?? RIBBON_LABEL_GUESS) + RIBBON_LABEL_GAP;
    return { ...stop, dot, top };
  });
  const height = Math.max(RIBBON_HEIGHT, floor);
  return (
    <div className="sb-ribbon">
      <div className="sb-ribbon__chart" style={{ height }}>
        <div className="sb-ribbon__ticks" aria-hidden="true">
          {ticks.map((hour) => <span key={hour} style={{ top: y(hour * 60) }}>{hourLabel.format(new Date(2000, 0, 1, hour % 24))}</span>)}
        </div>
        <div className="sb-ribbon__track" aria-hidden="true">
          {runs.map((run, index) => (
            <span key={index} style={{ top: y(run.from), height: Math.max(1, y(run.to) - y(run.from)), background: "color-mix(in srgb, " + (CATEGORY_COLORS[run.category as keyof typeof CATEGORY_COLORS] ?? "var(--category-unknown)") + " 80%, var(--surface))" }} />
          ))}
        </div>
        <svg className="sb-ribbon__links" width="28" height={height} aria-hidden="true">
          {placed.map((stop, index) => <path key={index} d={"M0 " + stop.dot + " C 14 " + stop.dot + ", 14 " + (stop.top + 12) + ", 28 " + (stop.top + 12)} />)}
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
      {untimed.length > 0 ? (
        <div className="sb-ribbon__untimed">
          <p className="sb-section__label">{c.noTime}</p>
          <DoneList brief={brief} done={untimed.map((stop) => stop.entry)} compact />
        </div>
      ) : null}
    </div>
  );
}

/** C. Yesterday on the left along the day it happened, today on the right with its questions first. */
function SplitLayout({ brief, controller, icons }: BriefLayoutProps) {
  const c = useStandupCopy();
  const { effectiveLanguage } = useLocalization();
  const parts = standupParts(brief);
  const [open, setOpen] = useState(-1);
  const first = (parts.waiting[0] ?? parts.next[0])?.position ?? -1;
  return (
    <div className="mb-drawer mb-list sb sb--split">
      <StandupHeader brief={brief} title={c.splitTitle} />
      <div className="sb-split">
        <section className="sb-pane sb-pane--yesterday">
          <h3 className="sb-pane__title">{c.yesterdayPane(briefDayLabel(brief.sourceDay, effectiveLanguage))}</h3>
          <p className="sb-section__label">{c.yesterday}<span className="sb-section__count">{parts.done.length}</span></p>
          {parts.done.length > 0 ? <DayRibbon brief={brief} done={parts.done} /> : <Empty>{c.noDone}</Empty>}
        </section>
        <section className="sb-pane sb-pane--today">
          <h3 className="sb-pane__title">{c.todayPane}</h3>
          <Section label={c.waiting} count={parts.waiting.length}>
            {parts.waiting.length > 0 ? <ItemList brief={brief} entries={parts.waiting} controller={controller} icons={icons} open={open} setOpen={setOpen} firstPosition={first} /> : <Empty>{c.noWaiting}</Empty>}
          </Section>
          <Section label={c.today} count={parts.next.length}>
            {parts.next.length > 0 ? <ItemList brief={brief} entries={parts.next} controller={controller} icons={icons} open={open} setOpen={setOpen} firstPosition={first} /> : <Empty>{c.noNext}</Empty>}
          </Section>
        </section>
      </div>
    </div>
  );
}

export function BriefStandupView({ layout, ...props }: BriefLayoutProps & { readonly layout: BriefStandupLayout }) {
  switch (layout) {
    case "standup-a": return <NoteLayout {...props} />;
    case "standup-b": return <InboxLayout {...props} />;
    default: return <SplitLayout {...props} />;
  }
}
