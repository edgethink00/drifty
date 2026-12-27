import { useEffect, useMemo, useState, type CSSProperties } from "react";
import codexIcon from "../../assets/agent-tools/codex_light.svg";
import claudeIcon from "../../assets/agent-tools/claude-ai-icon.svg";
import driftyIcon from "../../assets/drifty-icon.png";
import { useLocalization } from "../localization/LocalizationContext";
import { GuidePhrases } from "../onboarding/guideLineBreaks";
import { BriefGlyph } from "./MorningBriefEntry";
import { PROVIDER_NAMES } from "./MorningBriefParts";
import { UseMark, useClock, usePlaceName, useSpan, type AppIconLookup } from "./MorningBriefStandup";
import { previewAppIcons } from "./briefFixture";
import type { BriefProvider, BriefRecord, BriefStretch } from "./briefTypes";
import type { MorningBriefController } from "./useMorningBrief";

/**
 * The introduction: a card in the middle of the app, as Drifty's own introduction after setup is,
 * that grows out of the Calendar's briefing button and goes back into it. Three pages, one thing on
 * each: yesterday, the button with what it left for today, and what makes it, with the choice.
 * It is drawn from the person's own yesterday on this computer; nothing is sent before the choice.
 */
export const INTRO_LAST_PAGE = 2;

type Ends = readonly [number, number];

/** The day's first and last recorded minute, ending at the day's own end. */
function dayEnds(record: BriefRecord): Ends | null {
  if (record.dayRuns.length === 0) return null;
  const from = Math.min(...record.dayRuns.map((run) => run.from));
  const to = Math.min(Math.max(...record.dayRuns.map((run) => run.to)), 24 * 60 + record.dayStartMinutes);
  return [from, Math.max(from + 60, to)];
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

/** Review copy: moves to the translations, in every language, once the owner settles the flow. */
const DRAFT = {
  ko: {
    day: (span: string, time: string, place: string) => `어제는 ${span}, ${time}에 ${place}에서 멈췄어요.`,
    listTitle: "이어서 할 일이 아침마다 와 있어요",
    listBody: "캘린더 위 버튼에 남은 개수가 보여요. 누르면 브리핑이 열려요.",
  },
  en: {
    day: (span: string, time: string, place: string) => `Yesterday was ${span}. It stopped at ${time}, in ${place}.`,
    listTitle: "What to pick up is there each morning",
    listBody: "The button above your Calendar shows how many are left. Press it to open the briefing.",
  },
} as const;

function ProviderIcon({ provider }: { readonly provider: BriefProvider | null }) {
  const icon = provider === "claude" ? claudeIcon : provider === "cloud" ? driftyIcon : codexIcon;
  return <img src={icon} alt="" data-agent={provider ?? "codex"} />;
}

const HOURS = { x: 52, y: 238, w: 320, h: 150 } as const;
const LIST = { x: 52, y: 104, w: 320, row: 64 } as const;

/** One picture a page. The app the day stopped in moves from its hour to the first of today's work. */
function Stage({ page, record, provider, icons }: { readonly page: number; readonly record: BriefRecord | null; readonly provider: BriefProvider | null; readonly icons: AppIconLookup }) {
  const name = usePlaceName();
  const grid = useMemo(() => (record ? dayGrid(record) : null), [record]);
  const stops = useMemo(() => (record ? dayStops(record, 3) : []), [record]);
  const hours = useMemo(() => {
    const minutes = Array.from({ length: grid?.hours ?? 0 }, () => 0);
    for (const tile of grid?.tiles ?? []) minutes[tile.hour] += tile.to - tile.from;
    return minutes.map((value) => Math.min(60, value));
  }, [grid]);
  const stopped = grid && stops[0] ? Math.min(grid.hours - 1, Math.max(0, Math.floor((stops[0].minute - 1) / 60) - grid.first)) : -1;
  const tall = (value: number) => (value > 0 ? Math.max(8, (value / 60) * HOURS.h) : 0);
  const from = { x: HOURS.x + ((stopped + 0.5) / Math.max(1, hours.length)) * HOURS.w, y: HOURS.y + 36 };
  // The button and its list sit in the middle together, however many there are.
  const drop = ((3 - stops.length) * LIST.row) / 2;
  return (
    <div className="mbn-stage" data-page={page} aria-hidden="true">
      <div className="mbn-stage__art">
        <div className="mbn-hours" style={{ left: HOURS.x, top: HOURS.y - HOURS.h, width: HOURS.w, height: HOURS.h }}>
          {hours.map((value, index) => <span key={index}><i data-stopped={index === stopped || undefined} style={{ height: tall(value), animationDelay: 260 + index * 26 + "ms" }} /></span>)}
        </div>
        <span className="mbn-button" style={{ left: LIST.x, top: LIST.y + drop - 52 }}><BriefGlyph size={20} />{stops.length}</span>
        <div className="mbn-work" style={{ left: LIST.x, top: LIST.y + drop, width: LIST.w, height: LIST.row * stops.length }}>
          {stops.map((stop, index) => <strong key={index} style={{ top: LIST.row * index, "--mbn-row": LIST.row + "px" } as CSSProperties}>{stop.use.title || name(stop.use)}</strong>)}
        </div>
        {stops.map((stop, index) => {
          const at = page === 0 && index === 0 ? from : { x: LIST.x + 38, y: LIST.y + drop + LIST.row * (index + 0.5) };
          return <span key={index} className="mbn-app" data-first={index === 0 || undefined} style={{ transform: `translate(${at.x}px, ${at.y}px) translate(-50%, -50%)` }}><UseMark use={stop.use} icons={icons} /></span>;
        })}
        <span className="mbn-by"><ProviderIcon provider={provider} /></span>
      </div>
    </div>
  );
}

export function MorningBriefIntro({ page, skipped, onPage, onSkip, controller, icons: loadedIcons, on, onEnable, onOff, onLater, onShow }: {
  readonly page: number;
  /** Skipped to the choice: the page between is left out of the progress. */
  readonly skipped: boolean;
  readonly onPage: (page: number) => void;
  readonly onSkip: () => void;
  readonly controller: MorningBriefController;
  readonly icons: AppIconLookup;
  /** Already on for this person (a CLI they connected in Drifty): the choice is to see it or turn it off. */
  readonly on: boolean;
  readonly onEnable: () => void;
  readonly onOff: () => void;
  readonly onLater: () => void;
  /** Already on: from the introduction to the briefing. */
  readonly onShow: () => void;
}) {
  const { provider, readRecord, today } = controller;
  const { effectiveLanguage, t } = useLocalization();
  const c = effectiveLanguage === "ko" ? DRAFT.ko : DRAFT.en;
  const span = useSpan();
  const clock = useClock();
  const name = usePlaceName();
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
  const stop = useMemo(() => (record && record.seconds > 0 ? dayStops(record, 1)[0] : undefined), [record]);
  const makerName = provider ? PROVIDER_NAMES[provider] : "";
  const copy = [
    { title: t("brief.intro.title"), body: record && stop ? c.day(span(record.seconds), clock(stop.use.to) ?? "", name(stop.use)) : t("brief.intro.lead") },
    { title: c.listTitle, body: c.listBody },
    provider === null ? { title: t("brief.intro.noneTitle"), body: t("brief.needsCli") }
      : provider === "cloud" ? { title: t("brief.intro.cloudTitle"), body: t("brief.intro.cloudBody") }
        : { title: t("brief.intro.cliTitle", { provider: makerName }), body: t("brief.intro.cliBody", { provider: makerName }) },
  ][page];
  const last = page === INTRO_LAST_PAGE;
  const pages = skipped ? [0, INTRO_LAST_PAGE] : [0, 1, INTRO_LAST_PAGE];
  return (
    <div className="mbn" data-keyboard={keyboard || undefined} data-read={record ? "" : undefined}>
      <div className="mbn-left">
        <div className="mbn-head">
          <span className="mbn-name"><BriefGlyph size={16} />{t("brief.nav")}</span>
          <div className="mbn-dots">
            {pages.map((value, index) => (
              <button key={value} type="button" aria-current={value === page ? "step" : undefined} aria-label={t("postOnboarding.sidebarGuide.progress", { current: index + 1, total: pages.length })} onClick={() => onPage(value)}><i /></button>
            ))}
          </div>
        </div>
        <div className="mbn-words" key={page} role="status" aria-live="polite">
          <h2><GuidePhrases text={copy.title} language={effectiveLanguage} /></h2>
          <p><GuidePhrases text={copy.body} language={effectiveLanguage} /></p>
        </div>
        <div className="mbn-actions">
          {last ? (
            <button type="button" className={"app-btn app-btn--quiet" + (provider === null ? " morning-brief__initial" : "")} onClick={provider === null ? onLater : onOff}>{provider === null ? t("brief.intro.later") : t("onboarding.extreme.keepOff")}</button>
          ) : (
            <button type="button" className="app-btn app-btn--quiet" onClick={() => (page === 0 ? onSkip() : onPage(page - 1))}>{t(page === 0 ? "brief.intro.skip" : "postOnboarding.sidebarGuide.back")}</button>
          )}
          {last && provider === null ? null : (
            <button type="button" className="app-btn app-btn--primary morning-brief__initial" onClick={() => (!last ? onPage(page + 1) : on ? onShow() : onEnable())}>
              {!last ? t("postOnboarding.sidebarGuide.next") : t(on ? "brief.intro.show" : "brief.intro.enable")}
              {last ? null : <svg viewBox="0 0 16 16" width={13} height={13} aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>}
            </button>
          )}
        </div>
      </div>
      <Stage page={page} record={record} provider={provider} icons={icons} />
    </div>
  );
}
