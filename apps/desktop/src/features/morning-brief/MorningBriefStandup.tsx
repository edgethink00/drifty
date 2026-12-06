import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { shiftIsoDate } from "@drifty/domain";
import { AppGlyph } from "../../components/AppGlyph";
import type { ActivityCategory } from "@drifty/domain";
import { CATEGORY_COLORS } from "../../lib/activityLabels";
import { localizedCategoryLabel } from "../localization/activityTranslations";
import { useLocalization } from "../localization/LocalizationContext";
import { DISPLAY_LANGUAGES } from "../localization/languageCatalog";
import { DayStrip, Reveal, dayWindow, type AppIconLookup, type BriefLayoutProps } from "./MorningBriefLayouts";
import { Evidence, FeedbackButtons, useCopy } from "./MorningBriefParts";
import { standupParts, standupText, type PlacedItem } from "./briefStandup";
import { briefDayLabel, type MorningBriefController } from "./useMorningBrief";
import type { BriefDay, BriefDayRun, BriefDone, BriefItemThread } from "./briefTypes";

/**
 * The morning standup, three review candidates that differ in the order of its parts
 * (?briefLayout=standup-*, dev server only). The words are review copy until one is chosen.
 * A note: yesterday, today, then what waits on the person, read top to bottom like the copy.
 * B inbox: what waits on the person first, as questions; yesterday last, as a receipt.
 * C split: yesterday on the left along the day it happened, today on the right.
 * C1-C4 keep C's left and right: two equal panels, one spine with done and open work on its
 * two sides, one row per project, and a narrow yesterday rail beside a wide today.
 */
export const BRIEF_STANDUP_LAYOUTS = [
  "standup-a", "standup-b", "standup-c", "standup-c1", "standup-c2", "standup-c3", "standup-c4",
  "standup-cn1", "standup-cn2", "standup-cn3", "standup-cn4", "standup-cn5", "standup-cn6",
  "standup-g1", "standup-g2", "standup-g3", "standup-g4", "standup-g5",
  "standup-r1", "standup-r2", "standup-r3", "standup-r4", "standup-r5", "standup-r6", "standup-r7",
  "standup-x-muted", "standup-x-flow", "standup-x-cylinder", "standup-x-seam", "standup-x-boldwash", "standup-x-rulerwash", "standup-x-mono", "standup-x-caps", "standup-x-caps1",
] as const;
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
    noDone: "어제 끝낸 일은 기록에서 찾지 못했어요",
    noNext: "이어서 할 일은 없어요",
    noWaiting: "지금 기다리는 답은 없어요",
    noTime: "그 밖에",
    duration: (hours: number, minutes: number) => (hours > 0 ? hours + "시간 " : "") + minutes + "분",
    hours: (hours: number) => hours + "시간",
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
    noDone: "No finished work found in yesterday's records",
    noNext: "Nothing to pick up",
    noWaiting: "Nothing is waiting on you",
    noTime: "Also",
    duration: (hours: number, minutes: number) => (hours > 0 ? hours + "h " : "") + minutes + "m",
    hours: (hours: number) => hours + "h",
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
  const text = () => standupText(brief, { yesterday: c.textYesterday(briefDayLabel(brief.sourceDay, effectiveLanguage)), today: c.textToday });
  return (
    <button type="button" className="modal-btn modal-btn--secondary sb-copy" title={c.copyHint} data-copied={copied || undefined} onClick={() => copy(text())}>
      <svg viewBox="0 0 24 24" width={15} height={15} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {copied ? <path d="m5 12.5 4.5 4.5L19 7.5" /> : <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" /></>}
      </svg>
      <span>{copied ? c.copied : c.copy}</span>
    </button>
  );
}

/** The date and the headline, with the copy action; no beta mark or source line, the page says enough. */
function StandupHeader({ brief, title }: { readonly brief: BriefDay; readonly title: string }) {
  const { effectiveLanguage, t } = useLocalization();
  return (
    <header className="morning-brief__hero sb-head">
      <div className="morning-brief__hero-text">
        <p className="morning-brief__kicker">{t("brief.header.kicker", { date: briefDayLabel(shiftIsoDate(brief.sourceDay, 1), effectiveLanguage) })}</p>
        <h2 className="morning-brief__headline">{title}</h2>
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
function ItemRow({ brief, entry, open, onToggle, controller, icons, first, bare = false }: {
  readonly brief: BriefDay;
  readonly entry: PlacedItem;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly controller: MorningBriefController;
  readonly icons: AppIconLookup;
  readonly first: boolean;
  /** No icon or folder, where the row already sits under its project. */
  readonly bare?: boolean;
}) {
  const clock = useClock();
  const { item, position } = entry;
  const time = clock(stopOf(item.threads, brief));
  const folder = bare ? undefined : item.threads[0]?.folder;
  return (
    <li data-open={open || undefined} data-bare={bare || undefined} data-feedback={brief.feedback[String(position)] ?? undefined}>
      <button type="button" className={"mb-drawer__row" + (first ? " morning-brief__initial" : "")} aria-expanded={open} onClick={onToggle}>
        {bare ? <span className="sb-mark" aria-hidden="true" /> : <Lead apps={item.apps} threads={item.threads} icons={icons} />}
        <span className="mb-drawer__titles">
          <strong>{item.title}</strong>
          <span>{item.why}</span>
          {time || folder ? <em className="mb-list__meta">{[time, folder].filter(Boolean).join(" · ")}</em> : null}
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

function ItemList({ brief, entries, controller, icons, open, setOpen, firstPosition, bare = false }: {
  readonly brief: BriefDay;
  readonly entries: readonly PlacedItem[];
  readonly controller: MorningBriefController;
  readonly icons: AppIconLookup;
  readonly open: number;
  readonly setOpen: (position: number) => void;
  readonly firstPosition: number;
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
/** A stretch with nothing recorded at least this long folds into a short break on the folded axis. */
const RIBBON_FOLD_MINUTES = 120;
const RIBBON_BREAK = 30;

/**
 * C and its five fine-tuned candidates (?briefLayout=standup-cn1…5, dev server only): the same
 * split, the axis drawn differently. cn1 tidies the links into elbows with coloured dots and puts
 * each time over its title, cn2 adds the day's total and colour legend, cn3 thickens the ribbon and
 * sets the work as small notes over hour lines, cn4 folds long empty stretches, cn5 gives today
 * more room and leads its questions with what is asked; cn6 puts cn2, cn4 and cn5 together.
 * g1…g5 keep C's links and labels and draw the day another way: hour cells, a stream that widens
 * with the work, a lane per category, sittings, and a dot every ten minutes.
 */
type SplitTune = "c" | "cn1" | "cn2" | "cn3" | "cn4" | "cn5" | "cn6" | "g1" | "g2" | "g3" | "g4" | "g5" | "r1" | "r2" | "r3" | "r4" | "r5" | "r6" | "r7"
  | "x-muted" | "x-flow" | "x-cylinder" | "x-seam" | "x-boldwash" | "x-rulerwash" | "x-mono" | "x-caps" | "x-caps1";
/**
 * C's one ribbon dressed seven ways (r1…r7): thick, bare, watercolour, a glass tube, an hour ruler,
 * hatched rest, an outline; and eight more kept from a round of twelve (x-*): muted colours, ink,
 * rings at the day's first and last record, a stitch, a pencil tip, a cylinder, bold and ruled watercolour.
 */
type RibbonSkin = "thick" | "bare" | "blend" | "glass" | "ruler" | "hatch" | "outline"
  | "muted" | "flow" | "cylinder" | "seam" | "boldwash" | "rulerwash" | "mono" | "caps" | "caps1";
const SKIN_WIDTH: Record<RibbonSkin, number> = {
  thick: 18, bare: 6, blend: 12, glass: 16, ruler: 8, hatch: 10, outline: 10,
  muted: 8, flow: 12, cylinder: 12, seam: 10, boldwash: 16, rulerwash: 12, mono: 8, caps: 8, caps1: 8,
};
/** How strongly a skin paints the category colours (the default is categoryColor's own). */
const SKIN_STRENGTH: Partial<Record<RibbonSkin, number>> = { muted: 45 };
const WASH_SKINS: readonly RibbonSkin[] = ["blend", "boldwash", "rulerwash"];
const RULER_SKINS: readonly RibbonSkin[] = ["ruler", "rulerwash"];
type RibbonStyle = { readonly links: "curve" | "elbow"; readonly summary?: boolean; readonly notes?: boolean; readonly fold?: boolean; readonly graph?: RibbonGraphKind; readonly skin?: RibbonSkin };
const RIBBON_STYLES: Record<SplitTune, RibbonStyle> = {
  c: { links: "curve" },
  cn1: { links: "elbow" },
  cn2: { links: "elbow", summary: true },
  cn3: { links: "elbow", notes: true },
  cn4: { links: "elbow", fold: true },
  cn5: { links: "elbow" },
  cn6: { links: "elbow", summary: true, fold: true },
  g1: { links: "curve", graph: "hours" },
  g2: { links: "curve", graph: "stream" },
  g3: { links: "curve", graph: "lanes" },
  g4: { links: "curve", graph: "sessions" },
  g5: { links: "curve", graph: "dots" },
  r1: { links: "curve", skin: "thick" },
  r2: { links: "curve", skin: "bare" },
  r3: { links: "curve", skin: "blend" },
  r4: { links: "curve", skin: "glass" },
  r5: { links: "curve", skin: "ruler" },
  r6: { links: "curve", skin: "hatch" },
  r7: { links: "curve", skin: "outline" },
  "x-muted": { links: "curve", skin: "muted" },
  "x-flow": { links: "curve", skin: "flow" },
  "x-cylinder": { links: "curve", skin: "cylinder" },
  "x-seam": { links: "curve", skin: "seam" },
  "x-boldwash": { links: "curve", skin: "boldwash" },
  "x-rulerwash": { links: "curve", skin: "rulerwash" },
  "x-mono": { links: "curve", skin: "mono" },
  "x-caps": { links: "curve", skin: "caps" },
  "x-caps1": { links: "curve", skin: "caps1" },
};

/**
 * One watercolour ribbon: every twenty minutes takes the colour of what the time around it was
 * mostly, as strong as how much of it was recorded, and the stops blend into each other.
 */
function blendedRibbon(runs: readonly BriefDayRun[], axis: RibbonAxis, height: number): string {
  const at = (minute: number) => Math.min(100, Math.max(0, (axis.y(minute) / height) * 100)).toFixed(2) + "%";
  const stops: string[] = ["transparent 0%"];
  for (let bin = axis.start; bin < axis.end; bin += 20) {
    const around = [...minutesIn(runs, bin - 10, bin + 30).entries()].sort((a, b) => b[1] - a[1]);
    const share = Math.min(1, [...minutesIn(runs, bin, bin + 20).values()].reduce((sum, minutes) => sum + minutes, 0) / 20);
    const colour = around[0] && share > 0.05 ? "color-mix(in srgb, " + categoryColor(around[0][0], 100) + " " + Math.round(25 + share * 75) + "%, transparent)" : "transparent";
    stops.push(colour + " " + at(bin + 10));
  }
  stops.push("transparent 100%");
  return "linear-gradient(to bottom, " + stops.join(", ") + ")";
}

function categoryColor(category: string, strength = 80): string {
  return "color-mix(in srgb, " + (CATEGORY_COLORS[category as keyof typeof CATEGORY_COLORS] ?? "var(--category-unknown)") + " " + strength + "%, var(--surface))";
}

type RibbonAxis = {
  readonly y: (minute: number) => number;
  readonly height: number;
  readonly ticks: readonly number[];
  readonly breaks: readonly { readonly y: number; readonly minutes: number }[];
  /** The first and last whole hour the axis shows. */
  readonly start: number;
  readonly end: number;
  /** The drawn stretches of the axis: one for a straight day, one per kept stretch when folded. */
  readonly parts: readonly { readonly top: number; readonly height: number }[];
};

/** The day from its first to its last record, straight, or with long empty stretches folded into breaks. */
function ribbonAxis(minutes: readonly number[], runs: readonly { from: number; to: number }[], fold: boolean): RibbonAxis {
  const start = Math.floor(Math.min(...minutes) / 60) * 60;
  const end = Math.ceil(Math.max(...minutes) / 60) * 60;
  if (!fold) {
    const span = Math.max(60, end - start);
    const step = span > 12 * 60 ? 3 : 2;
    const ticks: number[] = [];
    for (let hour = Math.ceil(start / 60 / step) * step; hour * 60 <= end; hour += step) ticks.push(hour * 60);
    return { y: (value) => ((value - start) / span) * RIBBON_HEIGHT, height: RIBBON_HEIGHT, ticks, breaks: [], start, end: start + span, parts: [{ top: 0, height: RIBBON_HEIGHT }] };
  }
  const stretches = [...runs.map((run) => [run.from, run.to] as const), ...minutes.map((value) => [value, value] as const)].sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [from, to] of stretches) {
    const last = merged[merged.length - 1];
    if (last && from - last[1] < RIBBON_FOLD_MINUTES) last[1] = Math.max(last[1], to);
    else merged.push([from, to]);
  }
  const parts = merged.map(([from, to]) => [Math.floor(from / 60) * 60, Math.max(Math.ceil(to / 60) * 60, Math.floor(from / 60) * 60 + 60)] as [number, number]);
  const active = parts.reduce((sum, [from, to]) => sum + to - from, 0);
  const scale = (RIBBON_HEIGHT - RIBBON_BREAK * (parts.length - 1)) / Math.max(60, active);
  const offsets: number[] = [];
  let offset = 0;
  for (const [from, to] of parts) { offsets.push(offset); offset += (to - from) * scale + RIBBON_BREAK; }
  const y = (value: number) => {
    for (let index = 0; index < parts.length; index += 1) {
      const [from, to] = parts[index];
      if (value < from) return index === 0 ? 0 : offsets[index] - RIBBON_BREAK / 2;
      if (value <= to) return offsets[index] + (value - from) * scale;
    }
    return offset - RIBBON_BREAK;
  };
  const step = active > 12 * 60 ? 3 : 2;
  // A break names how long nothing was recorded, so the hours right beside it step aside.
  const breaks = merged.slice(1).map(([from], index) => ({ y: offsets[index + 1] - RIBBON_BREAK / 2, minutes: from - merged[index][1] }));
  const ticks = parts.flatMap(([from, to]) => {
    const hours: number[] = [];
    for (let hour = Math.ceil(from / 60 / step) * step; hour * 60 <= to; hour += step) hours.push(hour * 60);
    return hours.length > 0 ? hours : [from];
  }).filter((tick) => breaks.every((gap) => Math.abs(y(tick) - gap.y) > 22));
  return { y, height: offset - RIBBON_BREAK, ticks, breaks, start: parts[0][0], end: parts[parts.length - 1][1], parts: parts.map(([from, to], index) => ({ top: offsets[index], height: (to - from) * scale })) };
}

/** Five other ways to draw the day itself (g1…g5), with C's own links and labels. */
type RibbonGraphKind = "hours" | "stream" | "lanes" | "sessions" | "dots";
const GRAPH_WIDTH: Record<Exclude<RibbonGraphKind, "lanes">, number> = { hours: 30, stream: 40, sessions: 12, dots: 8 };
const LANE_WIDTH = 7;
const LANE_GAP = 4;
const OTHER_LANE = "__other";

/** Minutes of each category inside [from, to). */
function minutesIn(runs: readonly BriefDayRun[], from: number, to: number): Map<string, number> {
  const out = new Map<string, number>();
  for (const run of runs) {
    const overlap = Math.min(run.to, to) - Math.max(run.from, from);
    if (overlap > 0) out.set(run.category, (out.get(run.category) ?? 0) + overlap);
  }
  return out;
}

/** The day's categories by time spent; past the third they share one lane. */
function rankedCategories(runs: readonly BriefDayRun[]): readonly string[] {
  const totals = minutesIn(runs, -Infinity, Infinity);
  return [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([category]) => category);
}

function graphLanes(runs: readonly BriefDayRun[]): readonly string[] {
  const ranked = rankedCategories(runs);
  return ranked.length > 4 ? [...ranked.slice(0, 3), OTHER_LANE] : ranked;
}

function graphWidth(kind: RibbonGraphKind, runs: readonly BriefDayRun[]): number {
  if (kind !== "lanes") return GRAPH_WIDTH[kind];
  const lanes = graphLanes(runs).length;
  return Math.max(1, lanes) * LANE_WIDTH + Math.max(0, lanes - 1) * LANE_GAP;
}

function RibbonGraph({ kind, runs, axis, height }: { readonly kind: RibbonGraphKind; readonly runs: readonly BriefDayRun[]; readonly axis: RibbonAxis; readonly height: number }) {
  const width = graphWidth(kind, runs);
  const order = rankedCategories(runs);
  const box = (key: string | number, top: number, bottom: number, left: number, w: number, background: string, className?: string) => (
    <span key={key} className={className} style={{ top, height: Math.max(1, bottom - top), left, width: w, background }} />
  );
  const shapes: ReactNode[] = [];
  if (kind === "hours") {
    // One cell per hour, filled across by how much of the hour was recorded and with what.
    for (let hour = axis.start; hour < axis.end; hour += 60) {
      const parts = [...minutesIn(runs, hour, hour + 60).entries()].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]));
      const top = axis.y(hour) + 1;
      const bottom = axis.y(hour + 60) - 1;
      shapes.push(
        <span key={hour} className="sb-graph__hour" style={{ top, height: Math.max(2, bottom - top) }}>
          {parts.map(([category, minutes]) => <i key={category} style={{ width: (minutes / 60) * 100 + "%", background: categoryColor(category) }} />)}
        </span>,
      );
    }
  } else if (kind === "stream") {
    // Wider where more of each quarter hour was recorded, smoothed into one stream coloured by what it was mostly.
    const bins: { at: number; share: number; main: string }[] = [];
    for (let bin = Math.floor(axis.start / 15) * 15; bin < axis.end; bin += 15) {
      const parts = [...minutesIn(runs, bin, bin + 15).entries()];
      // The colour follows what the surrounding hour was mostly, so quick switches do not stripe the stream.
      const around = [...minutesIn(runs, bin - 22.5, bin + 37.5).entries()].sort((a, b) => b[1] - a[1]);
      bins.push({ at: bin + 7.5, share: Math.min(1, parts.reduce((sum, [, minutes]) => sum + minutes, 0) / 15), main: around[0]?.[0] ?? "" });
    }
    const smooth = bins.map((bin, index) => {
      const near = bins.slice(Math.max(0, index - 1), index + 2);
      return near.reduce((sum, entry) => sum + entry.share, 0) / near.length;
    });
    const half = width / 2;
    const points = bins.map((bin, index) => ({ y: axis.y(bin.at), w: smooth[index] > 0.02 ? Math.max(1.5, smooth[index] * half) : 0 }));
    const side = (sign: 1 | -1, list: typeof points) => list.map((point, index) => {
      const x = half + sign * point.w;
      if (index === 0) return (sign === 1 ? "M" : "L") + x + " " + point.y;
      const before = list[index - 1];
      const midY = (before.y + point.y) / 2;
      return "C" + (half + sign * before.w) + " " + midY + " " + x + " " + midY + " " + x + " " + point.y;
    }).join(" ");
    const path = side(1, points) + " " + side(-1, [...points].reverse()) + " Z";
    const gradient = "sb-stream-" + Math.round(axis.start) + "-" + bins.length;
    shapes.push(
      <svg key="stream" className="sb-graph__stream" width={width} height={height}>
        <defs>
          <linearGradient id={gradient} x1="0" y1="0" x2="0" y2={height} gradientUnits="userSpaceOnUse">
            {bins.filter((bin) => bin.main).map((bin) => <stop key={bin.at} offset={Math.min(1, Math.max(0, axis.y(bin.at) / height))} stopColor={categoryColor(bin.main, 100)} />)}
          </linearGradient>
        </defs>
        <line x1={half} x2={half} y1={0} y2={height} />
        <path d={path} fill={"url(#" + gradient + ")"} />
      </svg>,
    );
  } else if (kind === "lanes") {
    const lanes = graphLanes(runs);
    lanes.forEach((lane, index) => shapes.push(box("lane" + lane, 0, height, index * (LANE_WIDTH + LANE_GAP), LANE_WIDTH, "var(--surface-strong)", "sb-graph__lane")));
    runs.forEach((run, index) => {
      const lane = lanes.indexOf(run.category) >= 0 ? lanes.indexOf(run.category) : lanes.indexOf(OTHER_LANE);
      if (lane >= 0) shapes.push(box(index, axis.y(run.from), axis.y(run.to), lane * (LANE_WIDTH + LANE_GAP), LANE_WIDTH, categoryColor(run.category)));
    });
  } else if (kind === "sessions") {
    // Runs less than ten minutes apart are one sitting, drawn in the colour it was mostly spent on.
    const sorted = [...runs].sort((a, b) => a.from - b.from);
    const sittings: { from: number; to: number }[] = [];
    for (const run of sorted) {
      const last = sittings[sittings.length - 1];
      if (last && run.from - last.to <= 10) last.to = Math.max(last.to, run.to);
      else sittings.push({ from: run.from, to: run.to });
    }
    shapes.push(<span key="spine" className="sb-graph__spine" />);
    sittings.forEach((sitting, index) => {
      const main = [...minutesIn(runs, sitting.from, sitting.to).entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "unknown";
      const top = axis.y(sitting.from);
      shapes.push(box(index, top, Math.max(top + 4, axis.y(sitting.to)), 0, width, categoryColor(main, 90), "sb-graph__sitting"));
    });
  } else {
    // A bead for every quarter hour: coloured when most of it was recorded, faint when not.
    for (let slot = Math.floor(axis.start / 15) * 15; slot < axis.end; slot += 15) {
      const parts = [...minutesIn(runs, slot, slot + 15).entries()].sort((a, b) => b[1] - a[1]);
      const total = parts.reduce((sum, [, minutes]) => sum + minutes, 0);
      shapes.push(<i key={slot} className="sb-graph__dot" data-on={total >= 5 || undefined} style={{ top: axis.y(slot + 7.5), ...(total >= 5 ? { background: categoryColor(parts[0][0], 95) } : {}) }} />);
    }
  }
  return <div className="sb-graph" data-kind={kind} style={{ width, height }} aria-hidden="true">{shapes}</div>;
}

/** The lanes' key, in lane order, over the chart. */
function LaneKey({ runs }: { readonly runs: readonly BriefDayRun[] }) {
  const c = useStandupCopy();
  const { t } = useLocalization();
  return (
    <ul className="sb-ribbon__legend sb-graph__key">
      {graphLanes(runs).map((lane) => (
        <li key={lane}><i style={{ background: lane === OTHER_LANE ? "var(--text-faint)" : categoryColor(lane) }} />{lane === OTHER_LANE ? c.otherProject : localizedCategoryLabel(lane as ActivityCategory, t)}</li>
      ))}
    </ul>
  );
}

/** Yesterday standing up: the day as a ribbon in its category colours, done work pinned where it happened. */
function DayRibbon({ brief, done, tune = "c" }: { readonly brief: BriefDay; readonly done: readonly BriefDone[]; readonly tune?: SplitTune }) {
  const c = useStandupCopy();
  const style = RIBBON_STYLES[tune];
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
  // C itself falls back to the plain list when nothing can be pinned; its candidates keep the day and list the work beside it.
  if (minutes.length === 0 || (timed.length === 0 && tune === "c")) return <DoneList brief={brief} done={done} />;
  const axis = ribbonAxis(minutes, runs, Boolean(style.fold));
  // The caps skins name the times of the day's first and last record; caps rings them too. caps1
  // ends the day at its own end (a record running past it belongs to the next day) and says 새벽.
  const plainCaps = style.skin === "caps1";
  const dayEnd = 24 * 60 + (brief.dayStartMinutes ?? 240);
  const caps = (style.skin === "caps" || plainCaps) && runs.length > 0
    ? [Math.min(...runs.map((run) => run.from)), Math.min(Math.max(...runs.map((run) => run.to)), plainCaps ? dayEnd : Infinity)]
    : null;
  const capFormat = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" });
  const dawn = plainCaps && effectiveLanguage === "ko";
  const hourText = (hour: number) => {
    const h = hour % 24;
    if (dawn && h === 0) return "자정";
    if (dawn && h < 6) return "새벽 " + h + "시";
    return hourLabel.format(new Date(2000, 0, 1, h));
  };
  const clockAt = (minute: number) => {
    const h = Math.floor(minute / 60) % 24;
    const m = Math.round(minute % 60);
    if (dawn && h < 6) return "새벽 " + (h === 0 ? 12 : h) + ":" + String(m).padStart(2, "0");
    return capFormat.format(new Date(2000, 0, 1, h, m));
  };
  const colourAt = (value: number) => {
    const run = runs.find((entry) => value >= entry.from && value <= entry.to);
    return run ? categoryColor(run.category, 100) : "var(--text-faint)";
  };
  // Labels keep their order and move down just enough not to touch, by their measured heights.
  let floor = -Infinity;
  const placed = [...timed].sort((a, b) => a.minute - b.minute).map((stop, index) => {
    const dot = axis.y(stop.minute);
    const top = Math.max(dot - (style.links === "elbow" ? 9 : 12), floor);
    floor = top + (heights[index] ?? RIBBON_LABEL_GUESS) + RIBBON_LABEL_GAP;
    return { ...stop, dot, top };
  });
  const height = Math.max(axis.height, floor);
  const link = (dot: number, top: number) => style.links === "elbow"
    ? (Math.abs(dot - (top + 9)) < 1 ? "M0 " + dot + " H28" : "M0 " + dot + " H10 Q14 " + dot + ", 14 " + (dot + Math.sign(top + 9 - dot) * 4) + " V" + (top + 9 - Math.sign(top + 9 - dot) * 4) + " Q14 " + (top + 9) + ", 18 " + (top + 9) + " H28")
    : "M0 " + dot + " C 14 " + dot + ", 14 " + (top + 12) + ", 28 " + (top + 12);
  const besideOnly = timed.length === 0;
  return (
    <div
      className="sb-ribbon"
      data-links={style.links}
      data-notes={style.notes || undefined}
      data-graph={style.graph}
      data-skin={style.skin}
      style={style.graph ? { "--graph-w": graphWidth(style.graph, runs) + "px" } as CSSProperties : style.skin ? { "--track-w": SKIN_WIDTH[style.skin] + "px" } as CSSProperties : undefined}
    >
      {style.graph === "lanes" ? <LaneKey runs={runs} /> : null}
      <div className="sb-ribbon__chart" style={{ height }}>
        {style.notes ? (
          <div className="sb-ribbon__grid" aria-hidden="true">{axis.ticks.map((tick) => <span key={tick} style={{ top: axis.y(tick) }} />)}</div>
        ) : null}
        <div className="sb-ribbon__ticks" aria-hidden="true">
          {axis.ticks.filter((tick) => !caps || caps.every((cap) => Math.abs(axis.y(tick) - axis.y(cap)) > 16)).map((tick) => <span key={tick} style={{ top: axis.y(tick) }}>{hourText(Math.floor(tick / 60))}</span>)}
          {caps ? caps.map((cap) => <span key={"cap" + cap} className="sb-ribbon__captime" style={{ top: axis.y(cap) }}>{clockAt(cap)}</span>) : null}
        </div>
        {caps && !plainCaps ? caps.map((cap) => <i key={"ring" + cap} className="sb-ribbon__cap" style={{ top: axis.y(cap) }} aria-hidden="true" />) : null}
        {style.graph ? <RibbonGraph kind={style.graph} runs={runs} axis={axis} height={height} /> : null}
        {style.skin && RULER_SKINS.includes(style.skin) ? (
          <div className="sb-ribbon__ruler" aria-hidden="true">
            {Array.from({ length: Math.max(0, Math.round((axis.end - axis.start) / 30)) + 1 }, (_, index) => axis.start + index * 30).map((minute) => (
              <i key={minute} data-minor={minute % 60 !== 0 || undefined} style={{ top: axis.y(minute) }} />
            ))}
          </div>
        ) : null}
        <div className="sb-ribbon__track" data-folded={axis.breaks.length > 0 || undefined} hidden={Boolean(style.graph)} aria-hidden="true">
          {axis.breaks.length > 0 ? axis.parts.map((part, index) => <i key={"part" + index} className="sb-ribbon__part" style={{ top: part.top, height: part.height }} />) : null}
          {style.skin === "bare" ? <i className="sb-ribbon__rest" /> : null}
          {style.skin && WASH_SKINS.includes(style.skin)
            ? <i className="sb-ribbon__blend" style={{ background: blendedRibbon(runs, axis, height) }} />
            : runs.map((run, index) => {
              const rank = style.skin === "mono" ? rankedCategories(runs).indexOf(run.category) : -1;
              const colour = style.skin === "mono"
                ? "color-mix(in srgb, var(--text) " + (rank === 0 ? 58 : rank === 1 ? 36 : 20) + "%, transparent)"
                : categoryColor(run.category, (style.skin && SKIN_STRENGTH[style.skin]) ?? 80);
              return <span key={index} style={{ top: axis.y(run.from), height: Math.max(1, axis.y(run.to) - axis.y(run.from)), background: colour, "--run": colour } as CSSProperties} />;
            })}
        </div>
        {axis.breaks.map((gap, index) => (
          <span key={"gap" + index} className="sb-ribbon__gap" style={{ top: gap.y }} aria-hidden="true">{gap.minutes >= 60 ? c.hours(Math.round(gap.minutes / 60)) : c.duration(0, gap.minutes)}</span>
        ))}
        <svg className="sb-ribbon__links" width="28" height={height} aria-hidden="true">
          {placed.map((stop, index) => <path key={index} d={link(stop.dot, stop.top)} />)}
        </svg>
        {placed.map((stop, index) => (
          <span key={"dot" + index} className="sb-ribbon__dot" style={{ top: stop.dot, ...(style.links === "elbow" ? { background: colourAt(stop.minute) } : {}) }} aria-hidden="true" />
        ))}
        <ol className="sb-ribbon__stops">
          {placed.map((stop, index) => (
            <li key={index} ref={(node) => { labels.current[index] = node; }} style={{ top: stop.top }}>
              {style.links === "elbow"
                ? <span className="sb-ribbon__text"><em>{clock(stop.at)}</em><strong>{stop.entry.title}</strong></span>
                : <span className="sb-ribbon__text"><strong>{stop.entry.title}</strong><em>{clock(stop.at)}</em></span>}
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

/** The day's total and what its colours mean, over the ribbon (cn2). */
function RibbonSummary({ brief }: { readonly brief: BriefDay }) {
  const c = useStandupCopy();
  const { t } = useLocalization();
  const recorded = useRecorded(brief);
  const totals = new Map<string, number>();
  for (const run of brief.dayRuns ?? []) totals.set(run.category, (totals.get(run.category) ?? 0) + run.to - run.from);
  const sorted = [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  return (
    <div className="sb-ribbon__sum">
      {recorded ? <p className="sb-ribbon__total"><b>{recorded}</b>{c.recordedWord}</p> : null}
      <ul className="sb-ribbon__legend">
        {sorted.map(([category, minutes]) => (
          <li key={category}><i style={{ background: categoryColor(category) }} />{localizedCategoryLabel(category as ActivityCategory, t)}<em>{c.duration(Math.floor(minutes / 60), minutes % 60)}</em></li>
        ))}
      </ul>
    </div>
  );
}

/** C. Yesterday on the left along the day it happened, today on the right with its questions first. */
function SplitLayout({ brief, controller, icons, tune = "c" }: BriefLayoutProps & { readonly tune?: SplitTune }) {
  const c = useStandupCopy();
  const { effectiveLanguage } = useLocalization();
  const parts = standupParts(brief);
  const [open, setOpen] = useState(-1);
  const first = (parts.waiting[0] ?? parts.next[0])?.position ?? -1;
  return (
    <div className="mb-drawer mb-list sb sb--split" data-tune={tune}>
      <StandupHeader brief={brief} title={c.splitTitle} />
      <div className="sb-split">
        <section className="sb-pane sb-pane--yesterday">
          <h3 className="sb-pane__title">{c.yesterdayPane(briefDayLabel(brief.sourceDay, effectiveLanguage))}</h3>
          {RIBBON_STYLES[tune].summary ? <RibbonSummary brief={brief} /> : null}
          <p className="sb-section__label">{c.yesterday}<span className="sb-section__count">{parts.done.length}</span></p>
          {parts.done.length > 0 ? <DayRibbon brief={brief} done={parts.done} tune={tune} /> : <Empty>{c.noDone}</Empty>}
        </section>
        <section className="sb-pane sb-pane--today">
          <h3 className="sb-pane__title">{c.todayPane}</h3>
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
      {parts.waiting.length > 0 ? (
        <Section label={waitingLabel ?? c.waiting} count={parts.waiting.length}>
          <ItemList brief={brief} entries={parts.waiting} controller={controller} icons={icons} open={open} setOpen={setOpen} firstPosition={first} />
        </Section>
      ) : null}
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
          <div>{looseToday.length > 0 ? <><p className="sb-section__label">{c.noTimeToday}</p><ItemList brief={brief} entries={looseToday} controller={controller} icons={icons} open={open} setOpen={setOpen} firstPosition={-1} /></> : null}</div>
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
                  ? <ItemList brief={brief} entries={[...entry.waiting, ...entry.next]} controller={controller} icons={icons} open={open} setOpen={setOpen} firstPosition={first} bare />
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

export function BriefStandupView({ layout, ...props }: BriefLayoutProps & { readonly layout: BriefStandupLayout }) {
  switch (layout) {
    case "standup-a": return <NoteLayout {...props} />;
    case "standup-b": return <InboxLayout {...props} />;
    case "standup-c1": return <HalvesLayout {...props} />;
    case "standup-c2": return <SpineLayout {...props} />;
    case "standup-c3": return <ProjectsLayout {...props} />;
    case "standup-c4": return <RailLayout {...props} />;
    case "standup-cn1": return <SplitLayout {...props} tune="cn1" />;
    case "standup-cn2": return <SplitLayout {...props} tune="cn2" />;
    case "standup-cn3": return <SplitLayout {...props} tune="cn3" />;
    case "standup-cn4": return <SplitLayout {...props} tune="cn4" />;
    case "standup-cn5": return <SplitLayout {...props} tune="cn5" />;
    case "standup-cn6": return <SplitLayout {...props} tune="cn6" />;
    case "standup-g1": return <SplitLayout {...props} tune="g1" />;
    case "standup-g2": return <SplitLayout {...props} tune="g2" />;
    case "standup-g3": return <SplitLayout {...props} tune="g3" />;
    case "standup-g4": return <SplitLayout {...props} tune="g4" />;
    case "standup-g5": return <SplitLayout {...props} tune="g5" />;
    case "standup-r1": return <SplitLayout {...props} tune="r1" />;
    case "standup-r2": return <SplitLayout {...props} tune="r2" />;
    case "standup-r3": return <SplitLayout {...props} tune="r3" />;
    case "standup-r4": return <SplitLayout {...props} tune="r4" />;
    case "standup-r5": return <SplitLayout {...props} tune="r5" />;
    case "standup-r6": return <SplitLayout {...props} tune="r6" />;
    case "standup-r7": return <SplitLayout {...props} tune="r7" />;
    default: return layout.startsWith("standup-x-") ? <SplitLayout {...props} tune={layout.slice("standup-".length) as SplitTune} /> : <SplitLayout {...props} />;
  }
}
