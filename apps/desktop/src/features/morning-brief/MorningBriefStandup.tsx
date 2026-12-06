import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { shiftIsoDate } from "@drifty/domain";
import { AppGlyph } from "../../components/AppGlyph";
import type { ActivityCategory } from "@drifty/domain";
import { CATEGORY_COLORS } from "../../lib/activityLabels";
import { localizedCategoryLabel } from "../localization/activityTranslations";
import { useLocalization } from "../localization/LocalizationContext";
import { DISPLAY_LANGUAGES } from "../localization/languageCatalog";
import { DayStrip, Reveal, dayWindow, type AppIconLookup, type BriefLayoutProps } from "./MorningBriefLayouts";
import { BriefDayControl, BriefDayKicker, resolveBriefNav } from "./MorningBriefDayNav";
import { Evidence, FeedbackButtons, PROVIDER_NAMES, useCopy } from "./MorningBriefParts";
import { standupParts, standupText, type PlacedItem } from "./briefStandup";
import { briefDayLabel, type MorningBriefController } from "./useMorningBrief";
import type { BriefDay, BriefDone, BriefItemThread } from "./briefTypes";

/**
 * The morning standup, three review candidates that differ in the order of its parts
 * (?briefLayout=standup-*, dev server only). The words are review copy until one is chosen.
 * A note: yesterday, today, then what waits on the person, read top to bottom like the copy.
 * B inbox: what waits on the person first, as questions; yesterday last, as a receipt.
 * C split: yesterday on the left along the day it happened, today on the right.
 * C1-C4 keep C's left and right: two equal panels, one spine with done and open work on its
 * two sides, one row per project, and a narrow yesterday rail beside a wide today.
 */
export const BRIEF_STANDUP_LAYOUTS = ["standup-a", "standup-b", "standup-c", "standup-c1", "standup-c2", "standup-c3", "standup-c4"] as const;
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
    duration: (hours: number, minutes: number) => (hours > 0 ? hours + "시간 " : "") + minutes + "분",
    asked: "묻는 것",
    yesterdayWord: "어제",
    recordedShort: (time: string) => time + " 기록",
    recordedWord: "기록",
    counts: (waiting: number, next: number) => "답할 것 " + waiting + " · 이어갈 것 " + next,
    spineTitle: "어제 하루에서 오늘로",
    spineDone: "끝낸 일",
    spineOpen: "멈춘 일, 오늘 할 일",
    stoppedAt: (time: string) => time + "에 멈춤",
    noTimeToday: "시간 없는 일",
    projectsTitle: "프로젝트별 어제와 오늘",
    otherProject: "그 밖에",
    projectCounts: (done: number, waiting: number, next: number) => [done > 0 ? "한 일 " + done : "", waiting > 0 ? "답할 것 " + waiting : "", next > 0 ? "이어갈 것 " + next : ""].filter(Boolean).join(" · "),
    projectNoDone: "어제는 없어요",
    projectNoToday: "오늘은 없어요",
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
    duration: (hours: number, minutes: number) => (hours > 0 ? hours + "h " : "") + minutes + "m",
    asked: "Asked",
    yesterdayWord: "Yesterday",
    recordedShort: (time: string) => time + " recorded",
    recordedWord: "recorded",
    counts: (waiting: number, next: number) => waiting + " to answer · " + next + " to pick up",
    spineTitle: "From yesterday into today",
    spineDone: "Done",
    spineOpen: "Left open, for today",
    stoppedAt: (time: string) => "Stopped at " + time,
    noTimeToday: "No time",
    projectsTitle: "Yesterday and today by project",
    otherProject: "Other",
    projectCounts: (done: number, waiting: number, next: number) => [done > 0 ? done + " done" : "", waiting > 0 ? waiting + " to answer" : "", next > 0 ? next + " to pick up" : ""].filter(Boolean).join(" · "),
    projectNoDone: "Nothing yesterday",
    projectNoToday: "Nothing today",
  },
};

type StandupCopy = typeof COPY.ko;

/** The brief a standup layout shows, so its words can name the day it read. */
const StandupBriefContext = createContext<BriefDay | null>(null);

/**
 * When the day before had little or nothing recorded, the brief read the last day the person
 * worked; "yesterday" then names that day instead.
 */
function sourceDayCopy(base: StandupCopy, brief: BriefDay | null, language: string): StandupCopy {
  if (!brief || brief.sourceDay === shiftIsoDate(brief.day, -1)) return base;
  const locale = DISPLAY_LANGUAGES.find((entry) => entry.value === language)?.locale ?? "en-US";
  const [year, month, date] = brief.sourceDay.split("-").map(Number);
  const short = new Intl.DateTimeFormat(locale, { month: "long", day: "numeric" }).format(new Date(year, month - 1, date));
  return language === "ko"
    ? {
      ...base, yesterday: short + " 한 일", yesterdayPane: (day: string) => "마지막 기록 · " + day, textYesterday: (day: string) => day,
      noDone: "그날 끝낸 일은 기록에서 찾지 못했어요", yesterdayWord: short, spineTitle: short + "에서 오늘로", projectNoDone: "그날은 없어요",
    }
    : {
      ...base, yesterday: "Done on " + short, yesterdayPane: (day: string) => "Last recorded · " + day, textYesterday: (day: string) => day,
      noDone: "No finished work found in that day's records", yesterdayWord: short, spineTitle: "From " + short + " into today", projectNoDone: "Nothing that day",
    };
}

function useStandupCopy(): StandupCopy {
  const { effectiveLanguage } = useLocalization();
  const brief = useContext(StandupBriefContext);
  return sourceDayCopy(effectiveLanguage === "ko" ? COPY.ko : COPY.en, brief, effectiveLanguage);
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

/** The day and the headline, with stepping between days and the copy action; no beta mark or source line, the page says enough. */
function StandupHeader({ brief, title }: { readonly brief: BriefDay; readonly title: string }) {
  const variant = resolveBriefNav();
  return (
    <header className="morning-brief__hero sb-head">
      <div className="morning-brief__hero-text">
        <BriefDayKicker day={brief.day} variant={variant} />
        <h2 className="morning-brief__headline">{title}</h2>
      </div>
      <div className="sb-head__actions">
        <BriefDayControl variant={variant} />
        <StandupCopyButton brief={brief} />
      </div>
    </header>
  );
}

const EMPTY_DAY_COPY = {
  ko: {
    none: "이날 브리프는 없어요", noneBody: "그날 아침까지의 기록과 대화로 만들어요", make: "만들기",
    making: "만들고 있어요", makingBody: "1분쯤 걸려요", nothing: "이날은 정리할 일이 없었어요", noThreads: "이날은 읽을 대화가 없었어요",
  },
  en: {
    none: "No brief for this day", noneBody: "Made from that morning's records and conversations", make: "Make it",
    making: "Making it", makingBody: "This takes about a minute", nothing: "Nothing to sort out that day", noThreads: "No conversations to read that day",
  },
};

/** A day with nothing to show yet: make a past day's list, wait for one being made, or see why it could not be. */
export function StandupEmptyDay({ day, controller }: { readonly day: string; readonly controller: MorningBriefController }) {
  const { effectiveLanguage, t } = useLocalization();
  const c = effectiveLanguage === "ko" ? EMPTY_DAY_COPY.ko : EMPTY_DAY_COPY.en;
  const variant = resolveBriefNav();
  const brief = controller.briefFor(day);
  const running = controller.runningDay === day;
  const error = controller.errorFor(day);
  const isToday = day === controller.today;
  const providerName = controller.provider ? PROVIDER_NAMES[controller.provider] : "Codex";
  let state = "none";
  let title = c.none;
  let body: string | null = c.noneBody;
  let action: ReactNode = (
    <button type="button" className="modal-btn modal-btn--primary sb-emptyday__make" disabled={!controller.available || controller.runningDay !== null} onClick={() => controller.make(day)}>{c.make}</button>
  );
  if (running) {
    state = "running"; title = c.making; body = c.makingBody; action = <span className="sb-emptyday__bar" aria-hidden="true" />;
  } else if (error) {
    state = "error"; title = t(`brief.error.${error}.title`, { provider: providerName }); body = t(`brief.error.${error}.body`, { provider: providerName });
    action = <button type="button" className="modal-btn modal-btn--secondary" disabled={controller.runningDay !== null} onClick={() => (isToday ? controller.retry() : controller.make(day))}>{t("brief.retry")}</button>;
  } else if (brief) {
    state = "quiet"; title = brief.status === "no_threads" ? c.noThreads : c.nothing; body = null; action = null;
  } else if (isToday) {
    state = "waiting"; title = controller.available ? c.making : t("brief.needsCli"); body = controller.available ? c.makingBody : null;
    action = controller.available ? <span className="sb-emptyday__bar" aria-hidden="true" /> : null;
  }
  return (
    <div className="mb-drawer mb-list sb sb--wide sb--empty" data-state={state}>
      <header className="morning-brief__hero sb-head">
        <div className="morning-brief__hero-text">
          <BriefDayKicker day={day} variant={variant} />
          <h2 className="morning-brief__headline" role={state === "error" ? "alert" : undefined}>{title}</h2>
        </div>
        <div className="sb-head__actions"><BriefDayControl variant={variant} /></div>
      </header>
      <div className="sb-emptyday" role="status">
        {body ? <p className="sb-emptyday__body">{body}</p> : null}
        {action}
      </div>
    </div>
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
function ItemRow({ brief, entry, open, onToggle, controller, icons, first, askFirst = false, bare = false }: {
  readonly brief: BriefDay;
  readonly entry: PlacedItem;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly controller: MorningBriefController;
  readonly icons: AppIconLookup;
  readonly first: boolean;
  /** Lead with what the person is asked, the item's title under it. */
  readonly askFirst?: boolean;
  /** No icon or folder, where the row already sits under its project. */
  readonly bare?: boolean;
}) {
  const c = useStandupCopy();
  const clock = useClock();
  const { item, position } = entry;
  const leadsWithAsk = askFirst && Boolean(item.waiting);
  const time = clock(stopOf(item.threads, brief));
  const folder = bare ? undefined : item.threads[0]?.folder;
  return (
    <li data-open={open || undefined} data-bare={bare || undefined} data-waiting={item.waiting ? true : undefined} data-feedback={brief.feedback[String(position)] ?? undefined}>
      <button type="button" className={"mb-drawer__row" + (first ? " morning-brief__initial" : "")} aria-expanded={open} onClick={onToggle}>
        {bare ? <span className="sb-mark" data-waiting={item.waiting ? true : undefined} aria-hidden="true" /> : <Lead apps={item.apps} threads={item.threads} icons={icons} />}
        <span className="mb-drawer__titles">
          <strong>{leadsWithAsk ? item.waiting : item.title}</strong>
          {leadsWithAsk ? <span className="sb-about">{item.title}</span> : item.waiting ? <span className="sb-ask"><b>{c.asked}</b>{item.waiting}</span> : <span>{item.why}</span>}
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

function ItemList({ brief, entries, controller, icons, open, setOpen, firstPosition, askFirst = false, bare = false }: {
  readonly brief: BriefDay;
  readonly entries: readonly PlacedItem[];
  readonly controller: MorningBriefController;
  readonly icons: AppIconLookup;
  readonly open: number;
  readonly setOpen: (position: number) => void;
  readonly firstPosition: number;
  readonly askFirst?: boolean;
  readonly bare?: boolean;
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
          askFirst={askFirst}
          bare={bare}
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


/** Measures each label after layout and whenever it resizes (a row opening), so stacked labels never touch. */
function useHeights(count: number) {
  const nodes = useRef<(HTMLElement | null)[]>([]);
  const [heights, setHeights] = useState<readonly number[]>([]);
  useLayoutEffect(() => {
    const read = () => {
      const next = nodes.current.slice(0, count).map((node) => node?.offsetHeight ?? RIBBON_LABEL_GUESS);
      setHeights((previous) => (next.length === previous.length && next.every((value, index) => value === previous[index]) ? previous : next));
    };
    read();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(read) : null;
    nodes.current.slice(0, count).forEach((node) => { if (node) observer?.observe(node); });
    return () => observer?.disconnect();
  }, [count]);
  return { nodes, heights };
}

/** Puts labels in time order next to their dots, each pushed down just enough to clear the one above. */
function stackLabels(stops: readonly { readonly minute: number }[], heights: readonly number[], y: (minute: number) => number) {
  let floor = -Infinity;
  return stops.map((stop, index) => {
    const dot = y(stop.minute);
    const top = Math.max(dot - 12, floor);
    floor = top + (heights[index] ?? RIBBON_LABEL_GUESS) + RIBBON_LABEL_GAP;
    return { dot, top, bottom: floor };
  });
}

/** Today's work for the split candidates: what waits on the person first, led by the question. */
function TodayLists({ brief, controller, icons, open, setOpen, waitingLabel, nextLabel }: {
  readonly brief: BriefDay;
  readonly controller: MorningBriefController;
  readonly icons: AppIconLookup;
  readonly open: number;
  readonly setOpen: (position: number) => void;
  readonly waitingLabel?: string;
  readonly nextLabel?: string;
}) {
  const c = useStandupCopy();
  const parts = standupParts(brief);
  const first = (parts.waiting[0] ?? parts.next[0])?.position ?? -1;
  return (
    <>
      <Section label={waitingLabel ?? c.waiting} count={parts.waiting.length}>
        {parts.waiting.length > 0 ? <ItemList brief={brief} entries={parts.waiting} controller={controller} icons={icons} open={open} setOpen={setOpen} firstPosition={first} askFirst /> : <Empty>{c.noWaiting}</Empty>}
      </Section>
      <Section label={nextLabel ?? c.today} count={parts.next.length}>
        {parts.next.length > 0 ? <ItemList brief={brief} entries={parts.next} controller={controller} icons={icons} open={open} setOpen={setOpen} firstPosition={first} /> : <Empty>{c.noNext}</Empty>}
      </Section>
    </>
  );
}

function useRecorded(brief: BriefDay) {
  const c = useStandupCopy();
  const runs = brief.dayRuns ?? [];
  const recorded = runs.reduce((sum, run) => sum + run.to - run.from, 0);
  return recorded > 0 ? c.duration(Math.floor(recorded / 60), recorded % 60) : null;
}

/** C1. Two equal panels, yesterday and today, like the day note's settled 5:5 frame. */
function HalvesLayout({ brief, controller, icons }: BriefLayoutProps) {
  const c = useStandupCopy();
  const { effectiveLanguage } = useLocalization();
  const parts = standupParts(brief);
  const recorded = useRecorded(brief);
  const [open, setOpen] = useState(-1);
  return (
    <div className="mb-drawer mb-list sb sb--wide sb--halves">
      <StandupHeader brief={brief} title={c.splitTitle} />
      <div className="sb-halves">
        <section className="sb-half">
          <header className="sb-half__head">
            <h3>{c.yesterdayWord}</h3>
            <p>{[briefDayLabel(brief.sourceDay, effectiveLanguage), recorded ? c.recordedShort(recorded) : null].filter(Boolean).join(" · ")}</p>
          </header>
          <DayStrip brief={brief} items={parts.done} icons={icons} active={-1} onPick={() => undefined} marks="ticks" />
          <Section label={c.yesterday} count={parts.done.length}>
            {parts.done.length > 0 ? <DoneList brief={brief} done={parts.done} /> : <Empty>{c.noDone}</Empty>}
          </Section>
        </section>
        <section className="sb-half">
          <header className="sb-half__head">
            <h3>{c.todayPane}</h3>
            <p>{[briefDayLabel(shiftIsoDate(brief.sourceDay, 1), effectiveLanguage), c.counts(parts.waiting.length, parts.next.length)].join(" · ")}</p>
          </header>
          <TodayLists brief={brief} controller={controller} icons={icons} open={open} setOpen={setOpen} />
        </section>
      </div>
    </div>
  );
}

const SPINE_HEIGHT = 520;

/** C2. Yesterday as one spine: done work on its left at the time it finished, today's work on its right where it stopped. */
function SpineLayout(props: BriefLayoutProps) {
  const { brief, controller, icons } = props;
  const c = useStandupCopy();
  const clock = useClock();
  const { effectiveLanguage } = useLocalization();
  const locale = DISPLAY_LANGUAGES.find((entry) => entry.value === effectiveLanguage)?.locale ?? "en-US";
  const hourLabel = new Intl.DateTimeFormat(locale, { hour: "numeric" });
  const parts = standupParts(brief);
  const runs = brief.dayRuns ?? [];
  const minute = dayClock(brief.sourceDay);
  const done = parts.done.map((entry) => ({ entry, at: stopOf(entry.threads, brief) }));
  const today = [...parts.waiting, ...parts.next].map((entry) => ({ entry, at: stopOf(entry.item.threads, brief) }));
  const leftTimed = done.filter((stop): stop is { entry: BriefDone; at: string } => Boolean(stop.at)).map((stop) => ({ ...stop, minute: minute(stop.at) })).sort((a, b) => a.minute - b.minute);
  const rightTimed = today.filter((stop): stop is { entry: PlacedItem; at: string } => Boolean(stop.at)).map((stop) => ({ ...stop, minute: minute(stop.at) })).sort((a, b) => a.minute - b.minute);
  const left = useHeights(leftTimed.length);
  const right = useHeights(rightTimed.length);
  const [open, setOpen] = useState(-1);
  const minutes = [...runs.flatMap((run) => [run.from, run.to]), ...leftTimed.map((stop) => stop.minute), ...rightTimed.map((stop) => stop.minute)];
  // Nothing to hang on the spine (all of it ended the night before or after): the two panels say it better.
  if (minutes.length === 0 || leftTimed.length + rightTimed.length === 0) return <HalvesLayout {...props} />;
  const start = Math.floor(Math.min(...minutes) / 60) * 60;
  const end = Math.ceil(Math.max(...minutes) / 60) * 60;
  const span = Math.max(60, end - start);
  const y = (value: number) => ((value - start) / span) * SPINE_HEIGHT;
  const step = span > 12 * 60 ? 3 : 2;
  const ticks: number[] = [];
  for (let hour = Math.ceil(start / 60 / step) * step; hour * 60 <= end; hour += step) ticks.push(hour);
  const lp = stackLabels(leftTimed, left.heights, y);
  const rp = stackLabels(rightTimed, right.heights, y);
  const height = Math.max(SPINE_HEIGHT, ...lp.map((place) => place.bottom), ...rp.map((place) => place.bottom));
  const looseDone = done.filter((stop) => !stop.at).map((stop) => stop.entry);
  const looseToday = today.filter((stop) => !stop.at).map((stop) => stop.entry);
  const curve = (from: number, to: number, mirror: boolean) => mirror
    ? "M28 " + from + " C 12 " + from + ", 16 " + to + ", 0 " + to
    : "M0 " + from + " C 16 " + from + ", 12 " + to + ", 28 " + to;
  return (
    <div className="mb-drawer mb-list sb sb--wide sb--spine">
      <StandupHeader brief={brief} title={c.spineTitle} />
      <div className="sb-spine__heads" aria-hidden="true">
        <span>{c.spineDone}</span><span>{briefDayLabel(brief.sourceDay, effectiveLanguage)}</span><span>{c.spineOpen}</span>
      </div>
      <div className="sb-spine" style={{ height }}>
        <div className="sb-spine__grid" aria-hidden="true">
          {ticks.map((hour) => <span key={hour} style={{ top: y(hour * 60) }}><em>{hourLabel.format(new Date(2000, 0, 1, hour % 24))}</em></span>)}
        </div>
        <ol className="sb-spine__col sb-spine__col--done" aria-label={c.yesterday}>
          {leftTimed.map((stop, index) => (
            <li key={index} ref={(node) => { left.nodes.current[index] = node; }} style={{ top: lp[index]?.top ?? 0 }}>
              <span className="sb-spine__text"><strong>{stop.entry.title}</strong><em>{clock(stop.at)}</em></span>
              <CheckGlyph />
            </li>
          ))}
        </ol>
        <svg className="sb-spine__links" height={height} aria-hidden="true">
          {leftTimed.map((_, index) => lp[index] ? <path key={index} d={curve(lp[index].top + 12, lp[index].dot, false)} /> : null)}
        </svg>
        <div className="sb-spine__axis" aria-hidden="true">
          <div className="sb-spine__track">
            {runs.map((run, index) => (
              <span key={index} style={{ top: y(run.from), height: Math.max(1, y(run.to) - y(run.from)), background: "color-mix(in srgb, " + (CATEGORY_COLORS[run.category as keyof typeof CATEGORY_COLORS] ?? "var(--category-unknown)") + " 80%, var(--surface))" }} />
            ))}
          </div>
          {lp.map((place, index) => <span key={"d" + index} className="sb-spine__dot" data-side="done" style={{ top: place.dot }} />)}
          {rp.map((place, index) => <span key={"o" + index} className="sb-spine__dot" data-side="open" data-waiting={rightTimed[index].entry.item.waiting ? true : undefined} style={{ top: place.dot }} />)}
        </div>
        <svg className="sb-spine__links" height={height} aria-hidden="true">
          {rightTimed.map((_, index) => rp[index] ? <path key={index} d={curve(rp[index].top + 12, rp[index].dot, true)} /> : null)}
        </svg>
        <ol className="sb-spine__col sb-spine__col--open" aria-label={c.todayPane}>
          {rightTimed.map((stop, index) => {
            const { item, position } = stop.entry;
            const isOpen = open === position;
            return (
              <li key={position} ref={(node) => { right.nodes.current[index] = node; }} style={{ top: rp[index]?.top ?? 0 }} data-waiting={item.waiting ? true : undefined} data-open={isOpen || undefined}>
                <button type="button" className={"sb-spine__item" + (index === 0 ? " morning-brief__initial" : "")} aria-expanded={isOpen} onClick={() => { setOpen(isOpen ? -1 : position); if (!isOpen) controller.reportWhy(position); }}>
                  <strong>{item.waiting ?? item.title}</strong>
                  <span>{item.waiting ? item.title : item.why}</span>
                  <em>{c.stoppedAt(clock(stop.at) ?? "")}</em>
                </button>
                {isOpen ? (
                  <div className="sb-spine__detail">
                    {item.waiting ? <p className="sb-why">{item.why}</p> : null}
                    <Evidence item={item} />
                    <FeedbackButtons showLabels value={brief.feedback[String(position)]} onChange={(next) => controller.setFeedback(brief.day, position, next)} />
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
      </div>
      {looseDone.length > 0 || looseToday.length > 0 ? (
        <div className="sb-spine__loose">
          <div>{looseDone.length > 0 ? <><p className="sb-section__label">{c.noTime}</p><DoneList brief={brief} done={looseDone} compact /></> : null}</div>
          <div>{looseToday.length > 0 ? <><p className="sb-section__label">{c.noTimeToday}</p><ItemList brief={brief} entries={looseToday} controller={controller} icons={icons} open={open} setOpen={setOpen} firstPosition={-1} askFirst /></> : null}</div>
        </div>
      ) : null}
    </div>
  );
}

/** C3. One row per project: what got done there yesterday on the left, what it needs today on the right. */
function ProjectsLayout({ brief, controller, icons }: BriefLayoutProps) {
  const c = useStandupCopy();
  const parts = standupParts(brief);
  const [open, setOpen] = useState(-1);
  type Group = { name: string; done: BriefDone[]; waiting: PlacedItem[]; next: PlacedItem[] };
  const groups = new Map<string, Group>();
  const group = (folder: string | undefined) => {
    const name = folder || c.otherProject;
    const found = groups.get(name) ?? { name, done: [], waiting: [], next: [] };
    groups.set(name, found);
    return found;
  };
  parts.done.forEach((entry) => group(entry.threads[0]?.folder).done.push(entry));
  parts.waiting.forEach((entry) => group(entry.item.threads[0]?.folder).waiting.push(entry));
  parts.next.forEach((entry) => group(entry.item.threads[0]?.folder).next.push(entry));
  const ordered = [...groups.values()].sort((a, b) =>
    (a.name === c.otherProject ? 1 : 0) - (b.name === c.otherProject ? 1 : 0)
    || b.waiting.length - a.waiting.length
    || (b.waiting.length + b.next.length + b.done.length) - (a.waiting.length + a.next.length + a.done.length));
  const first = (ordered.find((entry) => entry.waiting.length + entry.next.length > 0)?.waiting[0] ?? ordered.find((entry) => entry.next.length > 0)?.next[0])?.position ?? -1;
  return (
    <div className="mb-drawer mb-list sb sb--wide sb--projects">
      <StandupHeader brief={brief} title={c.projectsTitle} />
      <div className="sb-projects__head" aria-hidden="true"><span>{c.yesterday}</span><span>{c.todayPane}</span></div>
      <div className="sb-projects">
        {ordered.map((entry) => (
          <section key={entry.name} className="sb-project">
            <h3 className="sb-project__name">{entry.name}<span className="sb-project__counts">{c.projectCounts(entry.done.length, entry.waiting.length, entry.next.length)}</span></h3>
            <div className="sb-project__cols">
              <div className="sb-project__done">{entry.done.length > 0 ? <DoneList brief={brief} done={entry.done} compact /> : <Empty>{c.projectNoDone}</Empty>}</div>
              <div className="sb-project__today">
                {entry.waiting.length + entry.next.length > 0
                  ? <ItemList brief={brief} entries={[...entry.waiting, ...entry.next]} controller={controller} icons={icons} open={open} setOpen={setOpen} firstPosition={first} askFirst bare />
                  : <Empty>{c.projectNoToday}</Empty>}
              </div>
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

/** Yesterday's categories as one proportion bar, with the three largest named. */
function CategoryBar({ brief }: { readonly brief: BriefDay }) {
  const c = useStandupCopy();
  const { t } = useLocalization();
  const totals = new Map<string, number>();
  for (const run of brief.dayRuns ?? []) totals.set(run.category, (totals.get(run.category) ?? 0) + run.to - run.from);
  const sorted = [...totals.entries()].sort((a, b) => b[1] - a[1]);
  const sum = sorted.reduce((total, [, minutes]) => total + minutes, 0);
  if (sum === 0) return null;
  const color = (category: string) => "color-mix(in srgb, " + (CATEGORY_COLORS[category as keyof typeof CATEGORY_COLORS] ?? "var(--category-unknown)") + " 80%, var(--surface))";
  return (
    <div className="sb-cats">
      <div className="sb-cats__bar" aria-hidden="true">{sorted.map(([category, minutes]) => <span key={category} style={{ width: (minutes / sum) * 100 + "%", background: color(category) }} />)}</div>
      <ul className="sb-cats__legend">
        {sorted.slice(0, 3).map(([category, minutes]) => (
          <li key={category}><i style={{ background: color(category) }} />{localizedCategoryLabel(category as ActivityCategory, t)}<em>{c.duration(Math.floor(minutes / 60), minutes % 60)}</em></li>
        ))}
      </ul>
    </div>
  );
}

/** C4. Today wide, led by its questions; yesterday a narrow rail of the record and what got done. */
function RailLayout({ brief, controller, icons }: BriefLayoutProps) {
  const c = useStandupCopy();
  const { effectiveLanguage } = useLocalization();
  const parts = standupParts(brief);
  const recorded = useRecorded(brief);
  const [open, setOpen] = useState(-1);
  return (
    <div className="mb-drawer mb-list sb sb--wide sb--rail">
      <StandupHeader brief={brief} title={c.inboxTitle(parts.waiting.length, parts.next.length)} />
      <div className="sb-railsplit">
        <aside className="sb-rail">
          <p className="sb-rail__day">{c.yesterdayPane(briefDayLabel(brief.sourceDay, effectiveLanguage))}</p>
          {recorded ? <p className="sb-rail__big">{recorded}<small>{c.recordedWord}</small></p> : null}
          <CategoryBar brief={brief} />
          <DayStrip brief={brief} items={parts.done} icons={icons} active={-1} onPick={() => undefined} marks="ticks" />
          <p className="sb-section__label">{c.yesterday}<span className="sb-section__count">{parts.done.length}</span></p>
          {parts.done.length > 0 ? <DoneList brief={brief} done={parts.done} compact /> : <Empty>{c.noDone}</Empty>}
        </aside>
        <section className="sb-railtoday">
          {parts.waiting.length > 0 ? (
            <Section label={c.waiting} count={parts.waiting.length}>
              <ol className="sb-cards">
                {parts.waiting.map((entry, index) => <AskCard key={entry.position} brief={brief} entry={entry} controller={controller} icons={icons} first={index === 0} />)}
              </ol>
            </Section>
          ) : null}
          <Section label={c.today} count={parts.next.length}>
            {parts.next.length > 0 ? <ItemList brief={brief} entries={parts.next} controller={controller} icons={icons} open={open} setOpen={setOpen} firstPosition={parts.waiting.length > 0 ? -1 : parts.next[0].position} /> : <Empty>{c.noNext}</Empty>}
          </Section>
        </section>
      </div>
    </div>
  );
}

function StandupLayout({ layout, ...props }: BriefLayoutProps & { readonly layout: BriefStandupLayout }) {
  switch (layout) {
    case "standup-a": return <NoteLayout {...props} />;
    case "standup-b": return <InboxLayout {...props} />;
    case "standup-c1": return <HalvesLayout {...props} />;
    case "standup-c2": return <SpineLayout {...props} />;
    case "standup-c3": return <ProjectsLayout {...props} />;
    case "standup-c4": return <RailLayout {...props} />;
    default: return <SplitLayout {...props} />;
  }
}

export function BriefStandupView(props: BriefLayoutProps & { readonly layout: BriefStandupLayout }) {
  return <StandupBriefContext.Provider value={props.brief}><StandupLayout {...props} /></StandupBriefContext.Provider>;
}
