import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { formatLocalizedCompactHourLabel } from "../../lib/formatting";
import codexIcon from "../../assets/agent-tools/codex_light.svg";
import claudeIcon from "../../assets/agent-tools/claude-ai-icon.svg";
import driftyIcon from "../../assets/drifty-icon.png";
import { DISPLAY_LANGUAGES } from "../localization/languageCatalog";
import { useLocalization } from "../localization/LocalizationContext";
import { GuidePhrases } from "../onboarding/guideLineBreaks";
import { PROVIDER_NAMES } from "./MorningBriefParts";
import { UseMark, categoryColor, useClock, usePlaceName, useSpan, useStandupCopy, type AppIconLookup } from "./MorningBriefStandup";
import { previewAppIcons } from "./briefFixture";
import type { BriefProvider, BriefRecord, BriefStretch } from "./briefTypes";
import type { MorningBriefController } from "./useMorningBrief";

/**
 * The introduction is a card in the middle of the app, as Drifty's own introduction after setup is.
 * The owner is choosing its picture (?briefIntro=, dev server); every one is drawn from the person's
 * own yesterday on this computer, with nothing sent before the choice.
 *   clean     the introduction's card in three pages, one thing on each: the day's hours, today's
 *             work, what makes it
 *   story     the same three pages, drawn from the whole Calendar day
 *   half      the card is the day: yesterday fills its left, its last hour runs into today
 *   calendar  two Calendar days side by side, what stopped carried into today
 *   sheet     the briefing itself rising into the card
 *   line      the apps of the day in order, ending where today opens
 *   anchor    a small card under the Calendar's briefing button
 */
export const INTRO_LAYOUTS = ["clean", "story", "half", "calendar", "sheet", "line", "anchor"] as const;
export type IntroLayout = (typeof INTRO_LAYOUTS)[number];

/** What makes it and what goes there, always on screen before the choice. */
function Maker({ provider }: { readonly provider: BriefProvider | null }) {
  const { t } = useLocalization();
  const name = provider ? PROVIDER_NAMES[provider] : "";
  const copy = provider === null
    ? { title: t("brief.intro.noneTitle"), body: t("brief.needsCli") }
    : provider === "cloud"
      ? { title: t("brief.intro.cloudTitle"), body: t("brief.intro.cloudBody") }
      : { title: t("brief.intro.cliTitle", { provider: name }), body: t("brief.intro.cliBody", { provider: name }) };
  const icon = provider === "codex" ? codexIcon : provider === "claude" ? claudeIcon : provider === "cloud" ? driftyIcon : null;
  return (
    <div className="mbn-maker">
      {icon ? <img src={icon} alt="" data-agent={provider} /> : null}
      <div><strong>{copy.title}</strong><p>{copy.body}</p></div>
    </div>
  );
}

function Actions({ on, provider, onEnable, onLater, onShow }: IntroActions & { readonly provider: BriefProvider | null }) {
  const { t } = useLocalization();
  return (
    <div className="mbn-actions">
      <button type="button" className={"app-btn app-btn--quiet" + (provider === null ? " morning-brief__initial" : "")} onClick={onLater}>
        {on ? t("brief.intro.skip") : t("brief.intro.later")}
      </button>
      {provider === null ? null : (
        <button type="button" className="app-btn app-btn--primary morning-brief__initial" onClick={on ? onShow : onEnable}>
          {on ? t("brief.intro.show") : t("brief.intro.enable")}
        </button>
      )}
    </div>
  );
}

function Words() {
  const { effectiveLanguage, t } = useLocalization();
  return (
    <div className="mbn-words">
      <h2><GuidePhrases text={t("brief.intro.title")} language={effectiveLanguage} /></h2>
      <p><GuidePhrases text={t("brief.intro.lead")} language={effectiveLanguage} /></p>
    </div>
  );
}

type Ends = readonly [number, number];

/** The day's first and last recorded minute, ending at the day's own end. */
function dayEnds(record: BriefRecord): Ends | null {
  if (record.dayRuns.length === 0) return null;
  const from = Math.min(...record.dayRuns.map((run) => run.from));
  const to = Math.min(Math.max(...record.dayRuns.map((run) => run.to)), 24 * 60 + record.dayStartMinutes);
  return [from, Math.max(from + 60, to)];
}

/** Yesterday as one flat band, left to right. */
function DayBand({ record, ends }: { readonly record: BriefRecord; readonly ends: Ends }) {
  const [from, to] = ends;
  const at = (minute: number) => ((Math.min(minute, to) - from) / (to - from)) * 100;
  return (
    <div className="mbn-band" aria-hidden="true">
      {record.dayRuns.map((run, index) => (
        <i key={index} style={{ left: at(run.from) + "%", width: Math.max(0.15, at(run.to) - at(run.from)) + "%", background: categoryColor(run.category) }} />
      ))}
    </div>
  );
}

type Tile = { readonly hour: number; readonly from: number; readonly to: number; readonly category: string };
type DayGrid = { readonly first: number; readonly hours: number; readonly tiles: readonly Tile[] };

/** The day cut at every hour, as the Calendar and the introduction after setup draw it. */
export function dayGrid(record: BriefRecord): DayGrid | null {
  const ends = dayEnds(record);
  if (!ends) return null;
  const first = Math.floor(ends[0] / 60);
  const hours = Math.max(1, Math.ceil(ends[1] / 60) - first);
  const tiles: Tile[] = [];
  for (const run of record.dayRuns) {
    const to = Math.min(run.to, ends[1]);
    for (let at = run.from; at < to;) {
      const hour = Math.floor(at / 60);
      const until = Math.min(to, (hour + 1) * 60);
      tiles.push({ hour: hour - first, from: at - hour * 60, to: until - hour * 60, category: run.category });
      at = until;
    }
  }
  return { first, hours, tiles };
}

/** Work the day stayed on for long, with the minute it last stopped. */
export type Stop = { readonly use: BriefStretch; readonly minute: number };

/** The last long stretch of each piece of work, the latest first: what the day left off. */
export function dayStops(record: BriefRecord, limit: number): Stop[] {
  const midnight = new Date(record.sourceDay + "T00:00:00").getTime();
  const seen = new Set<string>();
  const stops: Stop[] = [];
  // Only work has a title; a day without titles is named by its places.
  const titled = record.stretches.filter((use) => use.title);
  for (const use of [...(titled.length > 0 ? titled : record.stretches)].sort((a, b) => Date.parse(b.to) - Date.parse(a.to))) {
    const key = use.title || use.site || use.app;
    if (seen.has(key)) continue;
    seen.add(key);
    stops.push({ use, minute: (new Date(use.to).getTime() - midnight) / 60_000 });
  }
  return stops.slice(0, limit);
}

/** Someone with nothing recorded yesterday sees a sample day, as the introduction after setup shows one. */
function sampleRecord(sourceDay: string): BriefRecord {
  const at = (hour: number, minute: number) => new Date(sourceDay + "T" + String(hour).padStart(2, "0") + ":" + String(minute).padStart(2, "0") + ":00").toISOString();
  const run = (from: number, to: number, category: BriefRecord["dayRuns"][number]["category"]) => ({ from, to, category });
  return {
    sourceDay, dayStartMinutes: 240, seconds: 0, uses: [],
    dayRuns: [run(552, 566, "communication"), run(568, 664, "workspace"), run(664, 678, "utility"), run(678, 760, "workspace"), run(782, 868, "workspace"),
      run(872, 900, "entertainment"), run(900, 942, "workspace"), run(980, 1010, "learning"), run(1010, 1100, "workspace")],
    stretches: [
      { app: "Figma", site: "", seconds: 5160, from: at(13, 2), to: at(14, 28), title: "Pricing page" },
      { app: "Notes", site: "", seconds: 2520, from: at(15, 0), to: at(15, 42), title: "Launch notes" },
      { app: "Visual Studio Code", site: "", seconds: 5400, from: at(16, 50), to: at(18, 20), title: "reminders.ts" },
    ],
  };
}

/** Review copy: moves to the translations, in every language, once a picture is chosen. */
const DRAFT = {
  ko: {
    dayTitle: (span: string) => span ? `어제는 ${span}이었어요` : "어제 하루예요",
    dayBody: (time: string, place: string) => `${time}, ${place}에서 멈췄어요.`,
    nextTitle: "오늘은 거기서 이어가요",
    nextBody: "아침마다 이어서 할 일이 먼저 정리돼 있어요.",
    until: (time: string) => `${time}까지`,
    today: "오늘",
  },
  en: {
    dayTitle: (span: string) => span ? `Yesterday was ${span}` : "This was yesterday",
    dayBody: (time: string, place: string) => `It stopped at ${time}, in ${place}.`,
    nextTitle: "Today picks up there",
    nextBody: "Each morning, what to pick up is already sorted out.",
    until: (time: string) => `until ${time}`,
    today: "Today",
  },
} as const;

function useDraft() {
  const { effectiveLanguage } = useLocalization();
  return effectiveLanguage === "ko" ? DRAFT.ko : DRAFT.en;
}

function useHourName() {
  const { effectiveLanguage } = useLocalization();
  return (hour: number) => formatLocalizedCompactHourLabel(hour % 24, effectiveLanguage);
}

function useDate() {
  const { effectiveLanguage } = useLocalization();
  const locale = DISPLAY_LANGUAGES.find((entry) => entry.value === effectiveLanguage)?.locale ?? "en-US";
  return (day: string) => new Intl.DateTimeFormat(locale, { month: "long", day: "numeric", weekday: "short" }).format(new Date(day + "T12:00:00"));
}

const Arrow = ({ size = 16 }: { readonly size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6" /></svg>
);

function ProviderIcon({ provider }: { readonly provider: BriefProvider | null }) {
  const icon = provider === "claude" ? claudeIcon : provider === "cloud" ? driftyIcon : codexIcon;
  return <img src={icon} alt="" data-agent={provider ?? "codex"} />;
}

type IntroActions = {
  /** Already on for this person (a CLI they connected in Drifty): shown once, with the briefing in place of the choice. */
  readonly on: boolean;
  readonly onEnable: () => void;
  readonly onLater: () => void;
  /** Already on: from the introduction to the briefing. */
  readonly onShow: () => void;
};

type PictureProps = {
  /** Null while it is being read. */
  readonly record: BriefRecord | null;
  readonly provider: BriefProvider | null;
  readonly today: string;
  readonly icons: AppIconLookup;
  readonly actions: IntroActions;
};

/* ---- story ---- */

const STAGE = { w: 456, h: 424 } as const;
/** Yesterday's window and today's list on the stage, page by page: left, top and scale. */
const DAY_AT = [{ x: 33, y: 62, k: 1 }, { x: -118, y: 62, k: 1 }, { x: 16, y: 149, k: 0.42 }] as const;
const LIST_AT = [{ x: 380, y: 78, k: 1 }, { x: 84, y: 78, k: 1 }, { x: 270, y: 145, k: 0.5 }] as const;
const DAY = { w: 390, h: 300, left: 20, top: 24, right: 20, bottom: 40 } as const;
const LIST = { w: 340, h: 268, row: 80, top: 14 } as const;
const placed = (at: { readonly x: number; readonly y: number; readonly k: number }) => ({ transform: `translate(${at.x}px, ${at.y}px) scale(${at.k})` });

/** The introduction's three pages: words and buttons on the left, one picture on the right. */
function Pages({ record, provider, actions, children }: Omit<PictureProps, "icons" | "today"> & { readonly children: (page: number) => ReactNode }) {
  const { effectiveLanguage, t } = useLocalization();
  const c = useDraft();
  const span = useSpan();
  const clock = useClock();
  const name = usePlaceName();
  const [page, setPage] = useState(0);
  const providerName = provider ? PROVIDER_NAMES[provider] : "";
  const last = useMemo(() => (record ? dayStops(record, 1)[0] : undefined), [record]);
  const copy = [
    { title: c.dayTitle(record && record.seconds > 0 ? span(record.seconds) : ""), body: last ? c.dayBody(clock(last.use.to) ?? "", name(last.use)) : t("brief.intro.lead") },
    { title: c.nextTitle, body: c.nextBody },
    provider === null ? { title: t("brief.intro.noneTitle"), body: t("brief.needsCli") }
      : provider === "cloud" ? { title: t("brief.intro.cloudTitle"), body: t("brief.intro.cloudBody") }
        : { title: t("brief.intro.cliTitle", { provider: providerName }), body: t("brief.intro.cliBody", { provider: providerName }) },
  ][page];
  const lastPage = page === 2;
  return (
    <>
      <div className="mbn-story__left">
        <div className="mbn-dots" aria-label={t("postOnboarding.sidebarGuide.progress", { current: page + 1, total: 3 })}>
          {[0, 1, 2].map((index) => <i key={index} data-active={index === page || undefined} />)}
        </div>
        <div className="mbn-words" key={page} role="status" aria-live="polite">
          <h2><GuidePhrases text={copy.title} language={effectiveLanguage} /></h2>
          <p><GuidePhrases text={copy.body} language={effectiveLanguage} /></p>
        </div>
        <div className="mbn-actions">
          <button type="button" className="app-btn app-btn--quiet" onClick={() => (page === 0 ? actions.onLater() : setPage(page - 1))}>
            {page > 0 ? t("postOnboarding.sidebarGuide.back") : actions.on ? t("brief.intro.skip") : t("brief.intro.later")}
          </button>
          {lastPage && provider === null ? null : (
            <button type="button" className="app-btn app-btn--primary morning-brief__initial" onClick={() => (!lastPage ? setPage(page + 1) : actions.on ? actions.onShow() : actions.onEnable())}>
              {!lastPage ? t("postOnboarding.sidebarGuide.next") : actions.on ? t("brief.intro.show") : t("brief.intro.enable")}
              {lastPage ? null : <svg viewBox="0 0 16 16" width={13} height={13} aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>}
            </button>
          )}
        </div>
      </div>
      {children(page)}
    </>
  );
}

/** Yesterday's Calendar window, today's list and what makes it, moving between the pages. */
function Story(props: PictureProps) {
  const { record, provider, icons } = props;
  return <Pages {...props}>{(page) => <StoryStage page={page} record={record} provider={provider} icons={icons} />}</Pages>;
}

function StoryStage({ page, record, provider, icons }: Omit<PictureProps, "actions" | "today"> & { readonly page: number }) {
  const c = useDraft();
  const clock = useClock();
  const name = usePlaceName();
  const hour = useHourName();
  const grid = useMemo(() => (record ? dayGrid(record) : null), [record]);
  const stops = useMemo(() => (record ? dayStops(record, 3) : []), [record]);
  const plot = { w: DAY.w - DAY.left - DAY.right, h: DAY.h - DAY.top - DAY.bottom };
  const pin = (stop: Stop, index: number) => {
    if (page === 0 && grid) {
      const column = Math.min(grid.hours - 1, Math.max(0, Math.floor((stop.minute - 1) / 60) - grid.first));
      return { x: DAY_AT[0].x + DAY.left + ((column + 0.5) / grid.hours) * plot.w, y: DAY_AT[0].y + DAY.top + (((stop.minute - 1) % 60) / 60) * plot.h, k: index === 0 ? 1 : 0.8 };
    }
    const at = LIST_AT[page === 2 ? 2 : 1];
    return { x: at.x + 40 * at.k, y: at.y + (LIST.top + LIST.row * (index + 0.5)) * at.k, k: at.k };
  };
  return (
    <div className="mbn-stage" data-page={page} aria-hidden="true">
      <div className="mbn-stage__art" style={{ width: STAGE.w, height: STAGE.h }}>
        <svg className="mbn-flow" viewBox={`0 0 ${STAGE.w} ${STAGE.h}`}><path d="M180 212H274" /></svg>
        <div className="mbn-day" style={{ width: DAY.w, height: DAY.h, ...placed(DAY_AT[page]) }}>
          <div className="mbn-day__plot" style={{ inset: `${DAY.top}px ${DAY.right}px ${DAY.bottom}px ${DAY.left}px`, "--mbn-hours": grid?.hours ?? 12 } as CSSProperties}>
            {grid?.tiles.map((tile, index) => (
              <i key={index} style={{ left: (tile.hour / grid.hours) * 100 + "%", width: 100 / grid.hours + "%", top: (tile.from / 60) * 100 + "%", height: ((tile.to - tile.from) / 60) * 100 + "%", background: categoryColor(tile.category, 90), animationDelay: tile.hour * 28 + "ms" }} />
            ))}
          </div>
          {grid ? <div className="mbn-day__hours" style={{ left: DAY.left, right: DAY.right }}>
            {Array.from({ length: grid.hours }, (_, index) => grid.first + index).filter((value) => value % 3 === 0).map((value) => (
              <span key={value} style={{ left: ((value - grid.first) / grid.hours) * 100 + "%" }}>{hour(value)}</span>
            ))}
          </div> : null}
        </div>
        <div className="mbn-list" style={{ width: LIST.w, height: LIST.h, ...placed(LIST_AT[page]) }}>
          {stops.map((stop, index) => (
            <div key={index} style={{ top: LIST.top + LIST.row * index, height: LIST.row }} data-first={index === 0 || undefined}>
              <strong>{stop.use.title || name(stop.use)}</strong><em>{stop.use.title ? name(stop.use) + " · " : ""}{c.until(clock(stop.use.to) ?? "")}</em><Arrow />
            </div>
          ))}
        </div>
        <span className="mbn-maker-icon"><ProviderIcon provider={provider} /></span>
        {stops.map((stop, index) => {
          const at = pin(stop, index);
          return <span key={index} className="mbn-pin" style={{ transform: `translate(${at.x}px, ${at.y}px) translate(-50%, -50%) scale(${at.k})`, transitionDelay: index * 45 + "ms", zIndex: 9 - index }}><UseMark use={stop.use} icons={icons} /></span>;
        })}
      </div>
    </div>
  );
}

/* ---- clean ---- */

const HOURS = { x: 48, y: 276, w: 360, h: 188 } as const;
const WORK = { x: 48, w: 360, row: 84 } as const;

/** One thing a page: the hours of yesterday, the work it left for today, what makes the briefing. */
function Clean(props: PictureProps) {
  const { record, provider, icons } = props;
  return <Pages {...props}>{(page) => <CleanStage page={page} record={record} provider={provider} icons={icons} />}</Pages>;
}

function CleanStage({ page, record, provider, icons }: Omit<PictureProps, "actions" | "today"> & { readonly page: number }) {
  const name = usePlaceName();
  const grid = useMemo(() => (record ? dayGrid(record) : null), [record]);
  const stops = useMemo(() => (record ? dayStops(record, 3) : []), [record]);
  const hours = useMemo(() => {
    const minutes = Array.from({ length: grid?.hours ?? 0 }, () => 0);
    for (const tile of grid?.tiles ?? []) minutes[tile.hour] += tile.to - tile.from;
    return minutes.map((value) => Math.min(60, value));
  }, [grid]);
  const top = (STAGE.h - WORK.row * stops.length) / 2;
  // The hour the day left off in, where the first of today's work comes from.
  const stopped = grid && stops[0] ? Math.min(grid.hours - 1, Math.max(0, Math.floor((stops[0].minute - 1) / 60) - grid.first)) : -1;
  const tall = (value: number) => (value > 0 ? Math.max(8, (value / 60) * HOURS.h) : 0);
  const from = { x: HOURS.x + ((stopped + 0.5) / Math.max(1, hours.length)) * HOURS.w, y: HOURS.y + 38 };
  return (
    <div className="mbn-stage" data-page={page} aria-hidden="true">
      <div className="mbn-stage__art" style={{ width: STAGE.w, height: STAGE.h }}>
        <div className="mbn-hours" style={{ left: HOURS.x, top: HOURS.y - HOURS.h, width: HOURS.w, height: HOURS.h }}>
          {hours.map((value, index) => <span key={index}><i data-stopped={index === stopped || undefined} style={{ height: tall(value), animationDelay: index * 26 + "ms" }} /></span>)}
        </div>
        <div className="mbn-work" style={{ left: WORK.x, top, width: WORK.w, height: WORK.row * stops.length }}>
          {stops.map((stop, index) => <strong key={index} style={{ top: WORK.row * index, height: WORK.row }}>{stop.use.title || name(stop.use)}</strong>)}
        </div>
        {stops.map((stop, index) => {
          const at = page === 0 && index === 0 ? from : { x: WORK.x + 46, y: top + WORK.row * (index + 0.5) };
          return <span key={index} className="mbn-app" data-first={index === 0 || undefined} style={{ transform: `translate(${at.x}px, ${at.y}px) translate(-50%, -50%)` }}><UseMark use={stop.use} icons={icons} /></span>;
        })}
        <span className="mbn-by"><ProviderIcon provider={provider} /></span>
      </div>
    </div>
  );
}

/* ---- half ---- */

/** Where the day's last hour sits in the card's height, so it can run on into today beside it. */
const HALF_LAST = 0.58;

function Half({ record, provider, icons, actions }: PictureProps) {
  const s = useStandupCopy();
  const name = usePlaceName();
  const clock = useClock();
  const grid = useMemo(() => (record ? dayGrid(record) : null), [record]);
  const stops = useMemo(() => (record ? dayStops(record, 4) : []), [record]);
  const hours = grid?.hours ?? 12;
  const row = HALF_LAST / hours;
  const top = HALF_LAST - row;
  return (
    <>
      <div className="mbn-half__day" aria-hidden="true" style={{ "--mbn-row": row * 100 + "%" } as CSSProperties}>
        {grid?.tiles.map((tile, index) => (
          <i key={index} style={{ top: tile.hour * row * 100 + "%", height: row * 100 + "%", left: (tile.from / 60) * 100 + "%", width: ((tile.to - tile.from) / 60) * 100 + "%", background: categoryColor(tile.category, 90), animationDelay: tile.hour * 34 + "ms" }} />
        ))}
        {grid ? stops.map((stop, index) => (
          <span key={index} className="mbn-half__name" style={{ top: (Math.min(hours, Math.max(1, Math.ceil(stop.minute / 60) - grid.first)) - 0.5) * row * 100 + "%" }}>
            <UseMark use={stop.use} icons={icons} />{name(stop.use)}<em>{clock(stop.use.to)}</em>
          </span>
        )) : null}
      </div>
      <div className="mbn-half__next" aria-hidden="true" style={{ top: top * 100 + "%" }}><span>{s.today}</span><Arrow size={18} /></div>
      <div className="mbn-half__top"><Words /></div>
      <div className="mbn-half__bottom"><Maker provider={provider} /><Actions provider={provider} {...actions} /></div>
    </>
  );
}

/* ---- calendar ---- */

function TwoDays({ record, provider, today, icons, actions }: PictureProps) {
  const date = useDate();
  const name = usePlaceName();
  const clock = useClock();
  const hour = useHourName();
  const grid = useMemo(() => (record ? dayGrid(record) : null), [record]);
  const stops = useMemo(() => (record ? dayStops(record, 3) : []), [record]);
  const first = grid?.first ?? 8;
  const hours = Math.max(grid?.hours ?? 12, 8);
  const at = (minute: number) => ((minute - first * 60) / (hours * 60)) * 100;
  const start = first + Math.max(1, Math.round(hours * 0.28));
  return (
    <>
      <div className="mbn-cal" aria-hidden="true">
        <div className="mbn-cal__window">
          <div className="mbn-cal__hours">
            {Array.from({ length: hours }, (_, index) => first + index).filter((value) => value % 3 === 0).map((value) => <span key={value} style={{ top: at(value * 60) + "%" }}>{hour(value)}</span>)}
          </div>
          <section>
            <h3>{record ? date(record.sourceDay) : null}</h3>
            <div className="mbn-cal__column">
              {record?.dayRuns.map((run, index) => <i key={index} style={{ top: at(run.from) + "%", height: Math.max(0.3, at(run.to) - at(run.from)) + "%", background: categoryColor(run.category, 90) }} />)}
              {stops.map((stop, index) => (
                <span key={index} className="mbn-cal__name" style={{ top: at(stop.minute) + "%" }}><UseMark use={stop.use} icons={icons} />{name(stop.use)}</span>
              ))}
            </div>
          </section>
          <section data-today="">
            <h3>{date(today)}</h3>
            <div className="mbn-cal__column">
              <b style={{ top: at(start * 60) + "%" }} />
              {stops.map((stop, index) => (
                <span key={index} className="mbn-cal__next" data-first={index === 0 || undefined} style={{ top: `calc(${at(start * 60)}% + ${14 + index * 54}px)`, animationDelay: 520 + index * 110 + "ms" }}>
                  <UseMark use={stop.use} icons={icons} /><strong>{stop.use.title || name(stop.use)}</strong>
                </span>
              ))}
            </div>
          </section>
        </div>
      </div>
      <div className="mbn-cal__copy">
        <Words />
        <Maker provider={provider} />
        <Actions provider={provider} {...actions} />
      </div>
    </>
  );
}

/* ---- sheet ---- */

function Sheet({ record, provider, icons, actions }: PictureProps) {
  const s = useStandupCopy();
  const c = useDraft();
  const name = usePlaceName();
  const clock = useClock();
  const stops = useMemo(() => (record ? dayStops(record, 3) : []), [record]);
  const ends = record ? dayEnds(record) : null;
  const at = (minute: number) => (ends ? ((Math.min(minute, ends[1]) - ends[0]) / (ends[1] - ends[0])) * 100 : 0);
  return (
    <>
      <Words />
      <Actions provider={provider} {...actions} />
      <Maker provider={provider} />
      <div className="mbn-paper" aria-hidden="true">
        <section>
          <h3>{s.yesterday}</h3>
          <div className="mbn-paper__day">
            {record?.dayRuns.map((run, index) => <i key={index} style={{ top: at(run.from) + "%", height: Math.max(0.4, at(run.to) - at(run.from)) + "%", background: categoryColor(run.category, 90) }} />)}
            {stops.map((stop, index) => <span key={index} style={{ top: at(stop.minute) + "%" }}>{clock(stop.use.to)}</span>)}
          </div>
        </section>
        <section>
          <h3>{s.today}</h3>
          {stops.map((stop, index) => (
            <div key={index} className="mbn-paper__row" data-first={index === 0 || undefined} style={{ animationDelay: 620 + index * 90 + "ms" }}>
              <UseMark use={stop.use} icons={icons} />
              <div><strong>{stop.use.title || name(stop.use)}</strong><p>{stop.use.title ? name(stop.use) + " · " : ""}{c.until(clock(stop.use.to) ?? "")}</p></div>
              <Arrow size={18} />
            </div>
          ))}
        </section>
      </div>
    </>
  );
}

/* ---- line ---- */

function Line({ record, provider, icons, actions }: PictureProps) {
  const clock = useClock();
  const name = usePlaceName();
  const c = useDraft();
  const ends = record ? dayEnds(record) : null;
  const stops = useMemo(() => (record ? dayStops(record, 4).reverse() : []), [record]);
  return (
    <>
      <div className="mbn-line" aria-hidden="true">
        <ol>
          {stops.map((stop, index) => (
            <li key={index} style={{ animationDelay: 120 + index * 110 + "ms" }}><UseMark use={stop.use} icons={icons} /><strong>{name(stop.use)}</strong><em>{clock(stop.use.to)}</em></li>
          ))}
          <li data-today="" style={{ animationDelay: 120 + stops.length * 110 + "ms" }}><span className="mbn-line__today"><Arrow size={26} /></span><strong>{c.today}</strong></li>
        </ol>
        {record && ends ? <DayBand record={record} ends={ends} /> : <div className="mbn-band" />}
      </div>
      <Words />
      <Maker provider={provider} />
      <Actions provider={provider} {...actions} />
    </>
  );
}

/** The introduction: what the briefing gives, what makes it and what is sent there, over the person's own yesterday. */
export function MorningBriefIntro({ layout, controller, icons: loadedIcons, ...actions }: IntroActions & {
  readonly layout: IntroLayout;
  readonly controller: MorningBriefController;
  readonly icons: AppIconLookup;
}) {
  const { provider, readRecord, today } = controller;
  // This computer's own records only; no conversation is read and nothing is sent.
  useEffect(() => { readRecord(today); }, [readRecord, today]);
  const read = controller.recordFor(today);
  const record = useMemo(() => (read && (read.dayRuns.length === 0 || read.stretches.length === 0) ? sampleRecord(read.sourceDay) : read), [read]);
  // Design review only: the review's own icons for the day's places.
  const icons = useMemo(() => ({ ...loadedIcons, ...previewAppIcons(record?.stretches.map((use) => use.app), record?.stretches.map((use) => use.site).filter(Boolean)) }), [loadedIcons, record]);
  // It opens on its button; the focus ring waits until the person uses the keyboard.
  const [keyboard, setKeyboard] = useState(false);
  useEffect(() => {
    const mark = (event: KeyboardEvent) => { if (!event.metaKey && !event.ctrlKey) setKeyboard(true); };
    window.addEventListener("keydown", mark, true);
    return () => window.removeEventListener("keydown", mark, true);
  }, []);
  const props = { record, provider, today, icons, actions };
  const ends = record ? dayEnds(record) : null;
  return (
    <div className={"mbn mbn-" + layout} data-keyboard={keyboard || undefined} data-read={record ? "" : undefined}>
      {layout === "clean" ? <Clean {...props} />
        : layout === "story" ? <Story {...props} />
        : layout === "half" ? <Half {...props} />
          : layout === "calendar" ? <TwoDays {...props} />
            : layout === "sheet" ? <Sheet {...props} />
              : layout === "line" ? <Line {...props} />
                : <>
                  {record && ends ? <DayBand record={record} ends={ends} /> : null}
                  <Words />
                  <Maker provider={provider} />
                  <Actions provider={provider} {...actions} />
                </>}
    </div>
  );
}
