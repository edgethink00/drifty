import { useState, type CSSProperties } from "react";
import type { AppIconMap } from "@drifty/domain";
import { buildDonutArcSegments } from "../../lib/donutArcPath";
import { CATEGORY_COLORS, PRODUCTIVITY_COLORS } from "../../lib/activityLabels";
import { DONUT_CIRCUMFERENCE } from "../insights/insightData";
import { useLocalization } from "../localization/LocalizationContext";
import { localizedCategoryLabel } from "../localization/activityTranslations";
import { DEEP_FOCUS_MIN_SECONDS, type HomeBlock, type HomeDayWork, type HomeModel, type HomeWork } from "./homeModel";
import { formatClock, formatDuration, type HomeLang } from "./homeCards";
import { ItemIcon } from "./homeVoice";
import "./home-ds.css";
import "./home-pickup.css";

/*
 * Home as "pick up where you left off" (owner review 2026-12-03, after
 * Microsoft Recall's home) and as Timing's Activities. Dev-server preview only.
 *   r1  work cards with the last saved screen, the day's figures, the day as a strip
 *   r2  the same without saved screens (recording is optional; most people have none)
 *   t1  where the time went as a category → app → title tree, the day beside it
 */

export type PickupConcept = "r1" | "r2" | "t1";
export const PICKUP_CONCEPTS: readonly PickupConcept[] = ["r1", "r2", "t1"];

const L = (lang: HomeLang, ko: string, en: string) => (lang === "ko" ? ko : en);
const DAY_MS = 24 * 3_600_000;

function greeting(model: HomeModel, lang: HomeLang): string {
  if (model.phase === "morning") return L(lang, "좋은 아침이에요", "Good morning");
  if (model.phase === "evening") return L(lang, "오늘도 수고했어요", "Nice work today");
  return L(lang, "좋은 오후예요", "Good afternoon");
}

/** The saved screen stands in here as a drawn window, since the browser preview has no recordings. */
function ScreenStandIn({ work }: { readonly work: HomeWork }) {
  const app = work.appName.toLowerCase();
  const kind = /code|cursor|xcode|terminal|iterm|warp/.test(app) ? "code" : /figma|sketch|framer/.test(app) ? "design" : work.siteDomain ? "web" : "doc";
  return (
    <span className={"pk-screen pk-screen--" + kind} aria-hidden="true">
      <span className="pk-screen__bar"><i /><i /><i /><b>{work.label}</b></span>
      <span className="pk-screen__body">
        {kind === "code" ? [72, 54, 88, 40, 66, 30, 80, 58, 46].map((width, index) => <span key={index} className="pk-screen__code" style={{ width: width + "%", marginLeft: (index % 3) * 8 + "%" }} />) : null}
        {kind === "design" ? <><span className="pk-screen__frame" /><span className="pk-screen__frame pk-screen__frame--b" /><span className="pk-screen__panel" /></> : null}
        {kind === "web" ? <><span className="pk-screen__hero" /><span className="pk-screen__line" /><span className="pk-screen__line pk-screen__line--s" /><span className="pk-screen__tiles"><i /><i /><i /></span></> : null}
        {kind === "doc" ? <><span className="pk-screen__title" /><span className="pk-screen__line" /><span className="pk-screen__line" /><span className="pk-screen__line pk-screen__line--s" /><span className="pk-screen__line" /></> : null}
      </span>
    </span>
  );
}

function Dial({ ratio, tone = "var(--flow-tone-focus)" }: { readonly ratio: number; readonly tone?: string }) {
  const entries = ratio > 0.004 ? [{ key: "v", ratio: Math.min(1, ratio) }] : [];
  const arcs = buildDonutArcSegments(entries, (entry) => entry.ratio, 50, 50, 40, 0 / DONUT_CIRCUMFERENCE);
  return (
    <svg className="pk-dial" viewBox="0 0 100 100" aria-hidden="true">
      <circle className="flow-compact-productivity-circle__track" cx="50" cy="50" r="40" />
      {arcs.map(({ entry, pathData }) => <path key={entry.key} className="flow-compact-productivity-circle__segment" d={pathData} stroke={tone} />)}
    </svg>
  );
}

function WorkCard({ work, lang, appIcons, withScreen, asOfMs, onOpen }: { readonly work: HomeWork; readonly lang: HomeLang; readonly appIcons: AppIconMap; readonly withScreen: boolean; readonly asOfMs: number; readonly onOpen: () => void }) {
  // Saved screens stay 24 hours by default; an older card falls back to its icon.
  const screen = withScreen && asOfMs - work.lastMs < DAY_MS;
  const meta = (work.source !== work.label ? work.source + " · " : "") + formatDuration(work.seconds, lang);
  return (
    <button type="button" className={"pk-card" + (screen ? " pk-card--screen" : "")} onClick={onOpen}>
      {screen ? <ScreenStandIn work={work} /> : null}
      <span className="pk-card__head">
        <ItemIcon item={work} appIcons={appIcons} />
        <span className="pk-card__title">{work.label}</span>
      </span>
      <span className="pk-card__meta">{meta}</span>
      <span className="pk-card__when">{L(lang, formatClock(work.lastMs) + "까지", "until " + formatClock(work.lastMs))}</span>
    </button>
  );
}

function DayStrip({ work, model, lang, onOpen }: { readonly work: HomeDayWork; readonly model: HomeModel; readonly lang: HomeLang; readonly onOpen: () => void }) {
  if (work.blocks.length === 0) return null;
  const first = new Date(work.blocks[0].startMs); first.setMinutes(0, 0, 0);
  const lastMs = Math.max(...work.blocks.map((block) => block.endMs));
  const end = new Date(work.day === model.today ? Math.max(lastMs, model.asOfMs) : lastMs); end.setMinutes(60, 0, 0);
  const from = first.getTime(); const span = end.getTime() - from;
  const hours: number[] = []; for (let at = from; at <= end.getTime(); at += 3_600_000) hours.push(at);
  const step = hours.length > 12 ? 2 : 1;
  const x = (ms: number) => ((ms - from) / span) * 100;
  return (
    <button type="button" className="pk-block pk-strip" onClick={onOpen}>
      <span className="pk-head"><span className="insight-section__label">{work.day === model.today ? L(lang, "오늘 흐름", "Today") : L(lang, "어제 흐름", "Yesterday")}</span><span className="pk-link">{L(lang, "캘린더에서 보기 →", "Open in Calendar →")}</span></span>
      <span className="pk-strip__track">
        {work.blocks.map((block) => <i key={block.startMs} style={{ left: x(block.startMs) + "%", width: Math.max(0.4, x(block.endMs) - x(block.startMs)) + "%", background: PRODUCTIVITY_COLORS[block.productivity === "unknown" ? "neutral" : block.productivity] }} />)}
        {work.day === model.today ? <b className="pk-strip__now" style={{ left: x(model.asOfMs) + "%" }} /> : null}
      </span>
      <span className="pk-strip__axis">{hours.map((at, index) => index % step === 0 ? <span key={at} style={{ left: x(at) + "%" }}>{new Date(at).getHours()}</span> : null)}</span>
    </button>
  );
}

function Figures({ model, lang }: { readonly model: HomeModel; readonly lang: HomeLang }) {
  const morning = model.work.today.tracked === 0 && model.yesterday;
  const slice = morning ? model.yesterday!.slice : model.now;
  const goal = Math.min(1, slice.focus / model.goalSeconds);
  const qualityReady = !morning && model.now.focus >= DEEP_FOCUS_MIN_SECONDS;
  const quality = qualityReady ? model.deepFocusSeconds / model.now.focus : 0;
  const longest = morning ? null : model.pattern.longestFocus;
  const tiles = [
    { key: "focus", name: morning ? L(lang, "어제 집중", "Focus yesterday") : L(lang, "집중", "Focus"), figure: formatDuration(slice.focus, lang), sub: L(lang, "목표 " + formatDuration(model.goalSeconds, lang) + " · " + Math.round(goal * 100) + "%", "Goal " + formatDuration(model.goalSeconds, lang) + " · " + Math.round(goal * 100) + "%"), dial: goal },
    { key: "quality", name: L(lang, "집중 품질", "Focus quality"), figure: qualityReady ? Math.round(quality * 100) + "%" : "\u2014", sub: longest ? L(lang, "가장 긴 집중 " + formatDuration(longest.seconds, lang), "Longest " + formatDuration(longest.seconds, lang)) : L(lang, "25분 넘게 집중하면 보여요", "After 25 minutes of focus"), dial: quality },
    { key: "drift", name: morning ? L(lang, "어제 딴짓", "Drift yesterday") : L(lang, "딴짓", "Drift"), figure: formatDuration(slice.drift, lang), sub: !morning && model.topDrift ? L(lang, "대부분 " + model.topDrift.label, "Mostly " + model.topDrift.label) : L(lang, "기록 " + formatDuration(slice.tracked, lang) + " 중", "of " + formatDuration(slice.tracked, lang)), dial: slice.tracked > 0 ? slice.drift / slice.tracked : 0, tone: "var(--flow-tone-drift)" },
  ];
  return (
    <section className="pk-block pk-figures" aria-label={L(lang, "오늘 숫자", "Today's figures")}>
      {tiles.map((tile) => (
        <div key={tile.key} className="pk-figure">
          <Dial ratio={tile.dial} tone={tile.tone} />
          <span className="pk-figure__text"><span className="pk-figure__name">{tile.name}</span><span className="pk-figure__value">{tile.figure}</span><span className="pk-figure__sub">{tile.sub}</span></span>
        </div>
      ))}
    </section>
  );
}

export function PickupHome({ concept, model, lang, appIcons, onOpenDay }: { readonly concept: "r1" | "r2"; readonly model: HomeModel; readonly lang: HomeLang; readonly appIcons: AppIconMap; readonly onOpenDay: () => void }) {
  const today = model.work.today;
  const work = today.cards.length > 0 || !model.work.yesterday ? today : model.work.yesterday;
  const isToday = work.day === model.today;
  return (
    <div className="page hf pk">
      <div className="pg-head"><h1>{greeting(model, lang)}</h1></div>
      <section className="pk-section" aria-label={L(lang, "이어서 하기", "Pick up")}>
        <div className="pk-head"><span className="insight-section__label">{isToday ? L(lang, "이어서 하기", "Pick up where you left off") : L(lang, "어제 하던 일", "Yesterday's work")}</span><span className="pk-meta">{L(lang, "최근에 본 순서", "Most recent first")}</span></div>
        <div className={"pk-cards" + (concept === "r1" ? " pk-cards--screen" : "")}>
          {work.cards.map((card) => <WorkCard key={card.id} work={card} lang={lang} appIcons={appIcons} withScreen={concept === "r1"} asOfMs={model.asOfMs} onOpen={onOpenDay} />)}
        </div>
      </section>
      <Figures model={model} lang={lang} />
      <DayStrip work={work} model={model} lang={lang} onOpen={onOpenDay} />
      {isToday && model.work.yesterday && model.work.yesterday.cards.length > 0 ? (
        <section className="pk-section" aria-label={L(lang, "어제 하던 일", "Yesterday's work")}>
          <div className="pk-head"><span className="insight-section__label">{L(lang, "어제 하던 일", "Yesterday's work")}</span><span className="pk-meta">{L(lang, "저장된 화면은 24시간 뒤 지워져요", "Saved screens leave after 24 hours")}</span></div>
          <div className="pk-cards pk-cards--small">
            {model.work.yesterday.cards.map((card) => <WorkCard key={card.id} work={card} lang={lang} appIcons={appIcons} withScreen={false} asOfMs={model.asOfMs} onOpen={onOpenDay} />)}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function Timeline({ work, model, lang, appIcons, onOpen }: { readonly work: HomeDayWork; readonly model: HomeModel; readonly lang: HomeLang; readonly appIcons: AppIconMap; readonly onOpen: () => void }) {
  const blocks: readonly HomeBlock[] = work.blocks;
  if (blocks.length === 0) return <p className="pk-empty">{L(lang, "아직 기록이 없어요", "Nothing recorded yet")}</p>;
  const first = new Date(blocks[0].startMs); first.setMinutes(0, 0, 0);
  const lastMs = Math.max(...blocks.map((block) => block.endMs));
  const end = new Date(work.day === model.today ? Math.max(lastMs, model.asOfMs) : lastMs); end.setMinutes(60, 0, 0);
  const from = first.getTime(); const span = end.getTime() - from;
  const y = (ms: number) => ((ms - from) / span) * 100;
  const hours: number[] = []; for (let at = from; at < end.getTime(); at += 3_600_000) hours.push(at);
  return (
    <div className="pk-tl" role="list" aria-label={L(lang, "하루 흐름", "The day")}>
      {hours.map((at) => <span key={at} className="pk-tl__hour" style={{ top: y(at) + "%" }}><span>{new Date(at).getHours()}</span></span>)}
      {blocks.map((block) => {
        const height = y(block.endMs) - y(block.startMs);
        return (
          <button key={block.startMs} type="button" role="listitem" className={"pk-tl__block" + (height < 3.2 ? " is-thin" : "")} style={{ top: y(block.startMs) + "%", height: height + "%", "--pk-tone": CATEGORY_COLORS[block.category] } as CSSProperties} onClick={onOpen} title={block.item.label + " · " + formatDuration(block.endMs - block.startMs, lang)}>
            {height >= 3.2 ? <><ItemIcon item={block.item} appIcons={appIcons} /><span>{block.item.label}</span></> : null}
          </button>
        );
      })}
      {work.day === model.today ? <b className="pk-tl__now" style={{ top: y(model.asOfMs) + "%" }} /> : null}
    </div>
  );
}

export function TimingHome({ model, lang, appIcons, onOpenDay }: { readonly model: HomeModel; readonly lang: HomeLang; readonly appIcons: AppIconMap; readonly onOpenDay: () => void }) {
  const { t } = useLocalization();
  const [day, setDay] = useState<"today" | "yesterday">(() => (model.work.today.tracked === 0 && model.work.yesterday ? "yesterday" : "today"));
  const work = day === "today" || !model.work.yesterday ? model.work.today : model.work.yesterday;
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const [openApps, setOpenApps] = useState<Record<string, boolean>>(() => Object.fromEntries(work.tree.slice(0, 2).map((category) => [category.category + "/" + (category.apps[0]?.item.id ?? ""), true])));
  const top = Math.max(1, ...work.tree.map((category) => category.seconds));
  const slice = day === "today" || !model.yesterday ? model.now : model.yesterday.slice;
  return (
    <div className="page hf pk pk--t">
      <div className="pg-head pk-thead">
        <h1>{day === "today" ? L(lang, "오늘 ", "Today, ") : L(lang, "어제 ", "Yesterday, ")}<span className="pk-thead__figure">{formatDuration(work.tracked, lang)}</span></h1>
        <span className="pk-thead__split">
          {(["focus", "drift", "neutral"] as const).map((key) => <span key={key}><i className={"productivity-dot productivity-dot--" + key} aria-hidden="true" />{key === "focus" ? L(lang, "집중", "Focus") : key === "drift" ? L(lang, "딴짓", "Drift") : L(lang, "중립", "Neutral")} <b>{formatDuration(slice[key], lang)}</b></span>)}
        </span>
        <div className="seg" role="group" aria-label={L(lang, "보는 날", "Day")}>
          {(["today", "yesterday"] as const).map((key) => <button key={key} type="button" aria-pressed={day === key} className={day === key ? "on" : undefined} onClick={() => setDay(key)}>{key === "today" ? L(lang, "오늘", "Today") : L(lang, "어제", "Yesterday")}</button>)}
        </div>
      </div>
      <div className="pk-tgrid">
        <section className="pk-block pk-tree" aria-label={L(lang, "어디에 썼나", "Where the time went")}>
          <ul>
            {work.tree.map((category) => {
              const open = !closed[category.category];
              return (
                <li key={category.category}>
                  <button type="button" className="pk-row pk-row--cat" aria-expanded={open} onClick={() => setClosed((current) => ({ ...current, [category.category]: open }))}>
                    <span className="pk-row__dur">{formatDuration(category.seconds, lang)}</span>
                    <span className={"pk-chev" + (open ? " is-open" : "")} aria-hidden="true" />
                    <i className="pk-row__dot" style={{ background: CATEGORY_COLORS[category.category] }} />
                    <span className="pk-row__name">{localizedCategoryLabel(category.category, t)}</span>
                    <span className="pk-row__bar" aria-hidden="true"><span style={{ width: (category.seconds / top) * 100 + "%", background: CATEGORY_COLORS[category.category] }} /></span>
                  </button>
                  {open ? (
                    <ul>
                      {category.apps.slice(0, 4).map((app) => {
                        const key = category.category + "/" + app.item.id;
                        const appOpen = Boolean(openApps[key]) && app.titles.length > 0;
                        return (
                          <li key={app.item.id}>
                            <button type="button" className="pk-row pk-row--app" aria-expanded={app.titles.length > 0 ? appOpen : undefined} onClick={() => app.titles.length > 0 && setOpenApps((current) => ({ ...current, [key]: !appOpen }))}>
                              <span className="pk-row__dur">{formatDuration(app.seconds, lang)}</span>
                              <span className={"pk-chev" + (appOpen ? " is-open" : "") + (app.titles.length === 0 ? " is-none" : "")} aria-hidden="true" />
                              <ItemIcon item={app.item} appIcons={appIcons} />
                              <span className="pk-row__name">{app.item.label}</span>
                            </button>
                            {appOpen ? (
                              <ul>
                                {app.titles.slice(0, 3).map((title) => (
                                  <li key={title.id}><span className="pk-row pk-row--title"><span className="pk-row__dur">{formatDuration(title.seconds, lang)}</span><span className="pk-row__name">{title.label}</span></span></li>
                                ))}
                              </ul>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
        <section className="pk-block pk-tside" aria-label={L(lang, "하루 흐름", "The day")}>
          <div className="pk-head"><span className="insight-section__label">{L(lang, "흐름", "The day")}</span><button type="button" className="pk-link" onClick={onOpenDay}>{L(lang, "캘린더 →", "Calendar →")}</button></div>
          <Timeline work={work} model={model} lang={lang} appIcons={appIcons} onOpen={onOpenDay} />
        </section>
      </div>
    </div>
  );
}
