import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { AppIconMap, ProductivityDuration } from "@drifty/domain";
import { buildDonutArcSegments } from "../../lib/donutArcPath";
import { CATEGORY_COLORS } from "../../lib/activityLabels";
import { DONUT_CIRCUMFERENCE } from "../insights/insightData";
import { CompactRingChart } from "../dashboard/CompactRingChart";
import { CompactClassificationBar } from "../dashboard/CompactClassificationBar";
import { YourDayUsageSummary } from "../dashboard/YourDayUsageSummary";
import type { AppUsagePanelItem } from "../dashboard/AppUsagePanel";
import { buildProductivityCenterPercent, buildProductivityRingEntries } from "../dashboard/FlowCompactSplitChart";
import type { PhoneTimeBlock } from "../phone-time/phoneFlowCells";
import { useLocalization } from "../localization/LocalizationContext";
import { localizedCategoryLabel, localizedProductivityLabel } from "../localization/activityTranslations";
import { DEEP_FOCUS_MIN_SECONDS, type HomeBlock, type HomeDayWork, type HomeModel, type HomeTreeCategory, type HomeWork } from "./homeModel";
import { formatClock, formatDuration, formatShortDuration, type HomeLang } from "./homeCards";
import { ItemIcon } from "./homeVoice";
import { SettingsSelect } from "../settings/SettingsSelect";
import "./home-ds.css";
import "./home-f7.css";
import "../dashboard/your-day-rows.css";
import "../dashboard/your-day-notes.css";
import "../flow-chart/flow-chart.css";
import "./home-pickup.css";

/*
 * Home as "pick up where you left off" and as Timing's Activities (owner
 * review 2026-12-03). Second round: three cards in Rize's early 1×3 rhythm,
 * the saved screen at the bottom of a card, and only the app's settled parts
 * for figures: Your Day's productivity donut (CompactRingChart), the goal and
 * focus-quality dials on its track, the last-seven-days columns. Timing's
 * tree gains the device axis (this Mac, iPhone). Dev-server preview only.
 */

export type PickupConcept = "r1a" | "r1b" | "r1c" | "r1d" | "r2a" | "r2b" | "t1a" | "t1b" | "k1" | "k2";
export const PICKUP_CONCEPTS: readonly PickupConcept[] = ["r1a", "r1b", "r1c", "r1d", "r2a", "r2b", "t1a", "t1b", "k1", "k2"];

const L = (lang: HomeLang, ko: string, en: string) => (lang === "ko" ? ko : en);
const DAY_MS = 24 * 3_600_000;
const WEEKDAYS = { ko: ["일", "월", "화", "수", "목", "금", "토"], en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] };

function greeting(model: HomeModel, lang: HomeLang): string {
  if (model.phase === "morning") return L(lang, "좋은 아침이에요", "Good morning");
  if (model.phase === "evening") return L(lang, "오늘도 수고했어요", "Nice work today");
  return L(lang, "좋은 오후예요", "Good afternoon");
}

/*
 * The browser preview has no recordings, so the demo cards show screens made
 * from the repository's own files (scripted editor, Figma and GitHub mockups).
 * They are plain paths the dev server serves from the source tree, so a
 * production build never bundles them.
 */
const PREVIEW_SCREEN_BY_LABEL: Record<string, string> = {
  appusagepanel: "code-appusagepanel", flowchartview: "code-flowchartview", aisetuppanel: "code-aisetuppanel", dashboardpage: "code-dashboardpage",
  categoryrhythm: "figma-category-rhythm", pricingemptystates: "figma-pricing",
};

function previewScreenOf(work: HomeWork): string | null {
  if (!import.meta.env.DEV) return null;
  const slug = work.label.toLowerCase().replace(/\.tsx?$/, "").replace(/[^a-z0-9]+/g, "");
  const name = PREVIEW_SCREEN_BY_LABEL[slug] ?? (work.siteDomain === "github.com" ? "web-github-pr" : null);
  return name ? "/src/features/home/preview-screens/" + name + ".jpg" : null;
}

/** The saved screen: a screenshot when the preview has one, else a drawn window. */
function ScreenStandIn({ work }: { readonly work: HomeWork }) {
  const shot = previewScreenOf(work);
  if (shot) return <span className="pk-screen pk-screen--shot" aria-hidden="true"><img src={shot} alt="" loading="lazy" /></span>;
  const app = work.appName.toLowerCase();
  const kind = /code|cursor|xcode|terminal|iterm|warp/.test(app) ? "code" : /figma|sketch|framer/.test(app) ? "design" : work.siteDomain ? "web" : "doc";
  return (
    <span className={"pk-screen pk-screen--" + kind} aria-hidden="true">
      {kind === "code" || kind === "design" ? <span className="pk-screen__side" /> : null}
      <span className="pk-screen__body">
        {kind === "code" ? [62, 44, 70, 36, 58, 28, 66].map((width, index) => <span key={index} className="pk-screen__line" style={{ width: width + "%", marginLeft: (index % 3) * 6 + "%" }} />) : null}
        {kind === "design" ? <span className="pk-screen__frames"><i /><i /></span> : null}
        {kind === "web" ? <><span className="pk-screen__hero" /><span className="pk-screen__line" style={{ width: "70%" }} /><span className="pk-screen__line" style={{ width: "48%" }} /></> : null}
        {kind === "doc" ? <><span className="pk-screen__line pk-screen__line--title" style={{ width: "46%" }} /><span className="pk-screen__line" style={{ width: "88%" }} /><span className="pk-screen__line" style={{ width: "80%" }} /><span className="pk-screen__line" style={{ width: "62%" }} /></> : null}
      </span>
    </span>
  );
}

/** One share on Your Day's donut track and arc (the F7 dial). */
function Dial({ ratio }: { readonly ratio: number }) {
  const entries = ratio > 0.004 ? [{ key: "v", ratio: Math.min(1, ratio) }] : [];
  const arcs = buildDonutArcSegments(entries, (entry) => entry.ratio, 50, 50, 40, 0 / DONUT_CIRCUMFERENCE);
  return (
    <svg className="h7-dial" viewBox="0 0 100 100" aria-hidden="true">
      <circle className="flow-compact-productivity-circle__track" cx="50" cy="50" r="40" />
      {arcs.map(({ entry, pathData }) => <path key={entry.key} className="flow-compact-productivity-circle__segment" d={pathData} stroke="var(--flow-tone-focus)" />)}
    </svg>
  );
}

/** When this work happened today, as ticks on the day: what a card shows without a saved screen. */
function WhenStrip({ work, day, model }: { readonly work: HomeWork; readonly day: HomeDayWork; readonly model: HomeModel }) {
  const own = day.blocks.filter((block) => block.item.id === work.id);
  const from = new Date(day.blocks[0]?.startMs ?? work.firstMs); from.setMinutes(0, 0, 0);
  const endMs = day.day === model.today ? model.asOfMs : Math.max(...day.blocks.map((block) => block.endMs));
  const span = Math.max(3_600_000, endMs - from.getTime());
  const x = (ms: number) => ((ms - from.getTime()) / span) * 100;
  return (
    <span className="pk-when" aria-hidden="true">
      <span className="pk-when__track">{own.map((block) => <i key={block.startMs} style={{ left: x(block.startMs) + "%", width: Math.max(1.5, x(block.endMs) - x(block.startMs)) + "%" }} />)}</span>
      <span className="pk-when__axis"><span>{formatClock(from.getTime())}</span><span>{formatClock(endMs)}</span></span>
    </span>
  );
}

type CardBottom = "top" | "bleed" | "inset" | "big" | "when" | "none";

/** The day's longest pieces of work, as many as the view holds, most recently touched first. */
function pickCards(cards: readonly HomeWork[], count: number): HomeWork[] {
  return [...cards].sort((a, b) => b.seconds - a.seconds).slice(0, count).sort((a, b) => b.lastMs - a.lastMs);
}

function WorkCard({ work, day, model, lang, appIcons, bottom, onOpen }: { readonly work: HomeWork; readonly day: HomeDayWork; readonly model: HomeModel; readonly lang: HomeLang; readonly appIcons: AppIconMap; readonly bottom: CardBottom; readonly onOpen: () => void }) {
  // Saved screens stay 24 hours by default; an older card falls back to no screen.
  const screen = (bottom === "top" || bottom === "bleed" || bottom === "inset" || bottom === "big") && model.asOfMs - work.lastMs < DAY_MS;
  return (
    <button type="button" className={"pk-card2 pk-card2--" + (screen ? bottom : bottom === "when" ? "when" : "none")} onClick={onOpen}>
      {screen && bottom !== "inset" ? <ScreenStandIn work={work} /> : null}
      <span className="pk-card2__text">
        <span className="pk-card2__head"><ItemIcon item={work} appIcons={appIcons} /><span className="pk-card2__title">{work.label}</span></span>
        <span className="pk-card2__meta">{(work.source !== work.label ? work.source + " · " : "") + formatDuration(work.seconds, lang)}</span>
        <span className="pk-card2__when">{L(lang, formatClock(work.lastMs) + "까지 봤어요", "Last seen " + formatClock(work.lastMs))}</span>
      </span>
      {screen && bottom === "inset" ? <ScreenStandIn work={work} /> : null}
      {bottom === "when" ? <WhenStrip work={work} day={day} model={model} /> : null}
    </button>
  );
}

/** The compact charts' head (title left, its one figure right), as Your Day's breakdown sets it. */
function Head({ title, value }: { readonly title: string; readonly value?: string }) {
  return (
    <span className="flow-compact-split-chart__head pk-head2">
      <span className="label-mono">{title}</span>
      {value ? <strong>{value}</strong> : null}
    </span>
  );
}

/** The day's figures with the app's settled parts, in three blocks (Rize's 1×3). */
function FigureBlocks({ model, lang, appIcons, onOpenDay, onOpenWeek }: { readonly model: HomeModel; readonly lang: HomeLang; readonly appIcons: AppIconMap; readonly onOpenDay: () => void; readonly onOpenWeek: () => void }) {
  const { t } = useLocalization();
  const tracked = model.now.focus + model.now.drift + model.now.neutral;
  const productivity: ProductivityDuration[] = (["focus", "neutral", "drift"] as const).map((key) => ({ productivity: key, totalSeconds: model.now[key], segments: 0, ratio: tracked > 0 ? model.now[key] / tracked : 0 }));
  const goal = Math.min(1, model.now.focus / model.goalSeconds);
  const remaining = model.goalSeconds - model.now.focus;
  const qualityReady = model.now.focus >= DEEP_FOCUS_MIN_SECONDS;
  const quality = qualityReady ? model.deepFocusSeconds / model.now.focus : 0;
  const longest = model.pattern.longestFocus;
  const top = Math.max(model.goalSeconds, ...model.week.map((entry) => entry.focus)) * 1.15;
  const last = model.week.length - 1;
  return (
    <div className="pk-row3">
      <section className="pk-fig h7-ring" aria-label={L(lang, "오늘 생산성", "Productivity today")}>
        <CompactRingChart title={L(lang, "오늘 생산성", "Productivity today")} entries={buildProductivityRingEntries(productivity).map((entry) => ({ ...entry, label: localizedProductivityLabel(entry.key as "focus" | "neutral" | "drift", t) }))} totalSeconds={model.now.focus}
          centerPercent={buildProductivityCenterPercent(productivity)} flowBlocks={[]} appIcons={appIcons} getAppBreakdown={() => []} />
      </section>
      <button type="button" className="pk-fig pk-fig--btn" aria-label={L(lang, "목표와 집중 품질", "Goal and focus quality")} onClick={onOpenDay}>
        <Head title={L(lang, "목표와 집중 품질", "Goal and focus quality")} value={L(lang, "목표 ", "Goal ") + formatDuration(model.goalSeconds, lang)} />
        <span className="pk-metrics">
          <span className="h7-metric"><Dial ratio={goal} /><span className="h7-metric__text"><span className="h7-name">{L(lang, "목표", "Goal")}</span><span className="h7-sub">{remaining > 0 ? L(lang, formatDuration(remaining, lang) + " 남음", formatDuration(remaining, lang) + " to go") : L(lang, "달성", "Met")}</span></span><span className="h7-figure">{Math.round(goal * 100)}%</span></span>
          <span className="h7-metric"><Dial ratio={quality} /><span className="h7-metric__text"><span className="h7-name">{L(lang, "집중 품질", "Focus quality")}</span><span className="h7-sub">{qualityReady && longest ? L(lang, "가장 긴 집중 " + formatDuration(longest.seconds, lang), "Longest " + formatDuration(longest.seconds, lang)) : L(lang, "25분 넘게 집중하면 보여요", "After 25 minutes")}</span></span><span className="h7-figure">{qualityReady ? Math.round(quality * 100) + "%" : "\u2014"}</span></span>
        </span>
      </button>
      <button type="button" className="pk-fig pk-fig--btn" onClick={onOpenWeek}>
        <span className="flow-compact-split-chart__head pk-head2"><span className="label-mono">{L(lang, "최근 7일 집중", "Focus, last 7 days")}</span><strong>{L(lang, model.goalMetDays + "일 달성", "Met on " + model.goalMetDays)}</strong></span>
        <span className="wt-plot h7-plot pk-plot">
          <span className="wt-grid h7-plot__grid" aria-hidden="true"><span className="wt-gridline" style={{ top: (1 - model.goalSeconds / top) * 100 + "%" }} /></span>
          <span className="wt-cols">
            {model.week.map((entry, index) => (
              <span key={entry.day} className={"wt-col" + (index === last ? " is-today" : "")}>
                <span className="wt-bars-zone">
                  <span className="h7-col" style={{ "--h7-h": (entry.focus > 0 ? Math.max(2, (entry.focus / top) * 100) : 0) + "%" } as CSSProperties}>
                    {index === last && entry.focus > 0 ? <span className="h7-col__value">{formatShortDuration(entry.focus)}</span> : null}
                    <span className="wt-bar h7-col__bar" role="img" aria-label={entry.day + " " + formatDuration(entry.focus, lang)}><span className="wt-seg" /></span>
                  </span>
                </span>
                <span className="wt-daylabel">{WEEKDAYS[lang][new Date(entry.day + "T12:00:00").getDay()]}</span>
              </span>
            ))}
          </span>
        </span>
      </button>
    </div>
  );
}

export function PickupHome({ concept, model, lang, appIcons, onOpenDay, onOpenWeek }: { readonly concept: "r1a" | "r1b" | "r1c" | "r1d" | "r2a" | "r2b"; readonly model: HomeModel; readonly lang: HomeLang; readonly appIcons: AppIconMap; readonly onOpenDay: () => void; readonly onOpenWeek: () => void }) {
  const today = model.work.today;
  const day = today.cards.length > 0 || !model.work.yesterday ? today : model.work.yesterday;
  const isToday = day.day === model.today;
  const bottom: CardBottom = concept === "r1a" ? "top" : concept === "r1b" ? "bleed" : concept === "r1c" ? "inset" : concept === "r1d" ? "big" : concept === "r2a" ? "when" : "none";
  // The day's figures first (owner review 2026-12-03), the work to pick up under them.
  return (
    <div className={"page hf pk pk2" + (concept.startsWith("r1") ? " pk2--shots" : "")}>
      <div className="pg-head"><h1>{greeting(model, lang)}</h1></div>
      <FigureBlocks model={model} lang={lang} appIcons={appIcons} onOpenDay={onOpenDay} onOpenWeek={onOpenWeek} />
      <section className="pk-sec" aria-label={L(lang, "이어서 하기", "Pick up")}>
        <div className="pk-sechead"><span className="insight-section__label">{isToday ? L(lang, "이어서 하기", "Pick up where you left off") : L(lang, "어제 하던 일", "Yesterday's work")}</span><button type="button" className="pk-link" onClick={onOpenDay}>{L(lang, "캘린더에서 보기 →", "Open Calendar →")}</button></div>
        <div className="pk-row3">
          {/* Text-only cards are short, so without screens two rows fit. */}
          {pickCards(day.cards, concept.startsWith("r2") ? 6 : 3).map((card) => <WorkCard key={card.id} work={card} day={day} model={model} lang={lang} appIcons={appIcons} bottom={bottom} onOpen={onOpenDay} />)}
        </div>
      </section>
    </div>
  );
}

/* ── Timing: where the time went, with the device axis ── */

type DeviceKey = "all" | "mac" | "phone";

function phoneWithin(blocks: readonly PhoneTimeBlock[], day: HomeDayWork, model: HomeModel): { startMs: number; endMs: number; label: string }[] {
  const endCap = day.day === model.today ? model.asOfMs : Infinity;
  return blocks.map((block) => ({ startMs: Date.parse(block.startedAt), endMs: Math.min(Date.parse(block.endedAt), endCap), label: block.label })).filter((block) => block.endMs > block.startMs);
}

function PhoneGlyph() {
  return <svg className="pk-phone" viewBox="0 0 16 16" aria-hidden="true"><rect x="4.5" y="1.5" width="7" height="13" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.3" /><path d="M7 12.4h2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /></svg>;
}
function MacGlyph() {
  return <svg className="pk-phone" viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="3" width="12" height="8" rx="1.2" fill="none" stroke="currentColor" strokeWidth="1.3" /><path d="M1 13h14" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /></svg>;
}

export function TimingHome({ variant, model, lang, appIcons, phone, phoneYesterday, onOpenDay }: { readonly variant: "a" | "b"; readonly model: HomeModel; readonly lang: HomeLang; readonly appIcons: AppIconMap; readonly phone: readonly PhoneTimeBlock[]; readonly phoneYesterday: readonly PhoneTimeBlock[]; readonly onOpenDay: () => void }) {
  const { t } = useLocalization();
  const [dayKey, setDayKey] = useState<"today" | "yesterday">(() => (model.work.today.tracked === 0 && model.work.yesterday ? "yesterday" : "today"));
  const [device, setDevice] = useState<DeviceKey>("all");
  const day = dayKey === "today" || !model.work.yesterday ? model.work.today : model.work.yesterday;
  const phoneBlocks = useMemo(() => phoneWithin(dayKey === "today" ? phone : phoneYesterday, day, model), [dayKey, phone, phoneYesterday, day, model]);
  const phoneSeconds = phoneBlocks.reduce((total, block) => total + (block.endMs - block.startMs) / 1000, 0);
  const macSeconds = day.tracked;
  const showMac = device !== "phone";
  const showPhone = device !== "mac" && phoneBlocks.length > 0;
  const total = (showMac ? macSeconds : 0) + (showPhone ? phoneSeconds : 0);
  const [openMap, setOpenMap] = useState<Record<string, boolean>>({});
  const top = Math.max(1, ...day.tree.map((category) => category.seconds));

  const tree = (
    <ul>
      {day.tree.map((category) => {
        const open = openMap[category.category] ?? category.seconds >= 10 * 60;
        return (
          <li key={category.category}>
            <button type="button" className="pk-row pk-row--cat" aria-expanded={open} onClick={() => setOpenMap((current) => ({ ...current, [category.category]: !open }))}>
              <span className="pk-row__dur">{formatDuration(category.seconds, lang)}</span>
              <span className={"pk-chev" + (open ? " is-open" : "")} aria-hidden="true" />
              <i className="pk-row__dot" style={{ background: CATEGORY_COLORS[category.category] }} />
              <span className="pk-row__name">{localizedCategoryLabel(category.category, t)}</span>
              <span className="pk-row__bar" aria-hidden="true"><span style={{ width: (category.seconds / top) * 100 + "%", background: CATEGORY_COLORS[category.category] }} /></span>
            </button>
            {open ? (
              <ul>
                {category.apps.slice(0, 2).map((app) => (
                  <li key={app.item.id}>
                    <span className="pk-row pk-row--app"><span className="pk-row__dur">{formatDuration(app.seconds, lang)}</span><ItemIcon item={app.item} appIcons={appIcons} /><span className="pk-row__name">{app.item.label}</span>{app.titles[0] ? <span className="pk-row__hint">{app.titles[0].label}</span> : null}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
  const phoneTree = (
    <ul>
      <li>
        <span className="pk-row pk-row--cat"><span className="pk-row__dur">{formatDuration(phoneSeconds, lang)}</span><span className="pk-chev is-open" aria-hidden="true" /><i className="pk-row__dot" style={{ background: "var(--flow-tone-drift)" }} /><span className="pk-row__name">{L(lang, "방해 앱", "Distracting apps")}</span></span>
        <ul>{phoneBlocks.map((block) => <li key={block.startMs}><span className="pk-row pk-row--app"><span className="pk-row__dur">{formatDuration((block.endMs - block.startMs) / 1000, lang)}</span><PhoneGlyph /><span className="pk-row__name">{formatClock(block.startMs) + "–" + formatClock(block.endMs)}</span></span></li>)}</ul>
      </li>
    </ul>
  );

  return (
    <div className="page hf pk pk--t">
      <DayHead lang={lang} seconds={total} dayKey={dayKey} device={device} onDay={setDayKey} onDevice={setDevice} />
      <div className="pk-tgrid">
        <section className="pk-block pk-tree" aria-label={L(lang, "어디에 썼나", "Where the time went")}>
          {variant === "b" ? (
            <>
              {showMac ? <><div className="pk-devhead"><MacGlyph /><span>{L(lang, "이 Mac", "This Mac")}</span><b>{formatDuration(macSeconds, lang)}</b></div>{tree}</> : null}
              {showPhone ? <><div className="pk-devhead"><PhoneGlyph /><span>iPhone</span><b>{formatDuration(phoneSeconds, lang)}</b></div>{phoneTree}</> : null}
            </>
          ) : (
            <>{showMac ? tree : null}{showPhone ? phoneTree : null}</>
          )}
        </section>
        <section className="pk-block pk-tside" aria-label={L(lang, "하루 흐름", "The day")}>
          <div className="pk-head"><span className="insight-section__label">{L(lang, "흐름", "The day")}</span><button type="button" className="pk-link" onClick={onOpenDay}>{L(lang, "캘린더 →", "Calendar →")}</button></div>
          <Lanes day={day} model={model} lang={lang} appIcons={appIcons} phone={showPhone ? phoneBlocks : []} mac={showMac} lanes={showMac} onOpen={onOpenDay} />
        </section>
      </div>
    </div>
  );
}

/** The dashboard's header parts: the day's figure, the device select and today/yesterday. */
function DayHead({ lang, seconds, word, dayKey, device, onDay, onDevice }: { readonly lang: HomeLang; readonly seconds: number; readonly word?: string; readonly dayKey: "today" | "yesterday"; readonly device: DeviceKey; readonly onDay: (key: "today" | "yesterday") => void; readonly onDevice: (key: DeviceKey) => void }) {
  return (
    <div className="pg-head dashboard-page-head dashboard-page-head--today pk-thead">
      <div className="dashboard-page-head__row">
        <div className="dashboard-page-head__primary">
          <h1 className="dashboard-page-head__title">
            <span className="dashboard-page-head__focus-value">{formatDuration(seconds, lang)}</span>
            <span className="dashboard-page-head__focus-word">{word ?? (dayKey === "today" ? L(lang, "오늘 기록했어요", "recorded today") : L(lang, "어제 기록했어요", "recorded yesterday"))}</span>
          </h1>
        </div>
        <div className="dashboard-page-head__side dashboard-page-head__side--period-toggle dashboard-page-head__side--device-select">
          <SettingsSelect<DeviceKey> ariaLabel={L(lang, "기기", "Device")} className="dashboard-device-select" triggerVariant="header-action" value={device} placement="below"
            options={[{ value: "all", label: L(lang, "모든 기기", "All devices") }, { value: "mac", label: L(lang, "이 Mac", "This Mac") }, { value: "phone", label: "iPhone" }]} onChange={onDevice} />
          <div className="seg" role="group" aria-label={L(lang, "보는 날", "Day")}>
            {(["today", "yesterday"] as const).map((key) => <button key={key} type="button" aria-pressed={dayKey === key} className={dayKey === key ? "on" : undefined} onClick={() => onDay(key)}>{key === "today" ? L(lang, "오늘", "Today") : L(lang, "어제", "Yesterday")}</button>)}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ── Cronus: the day as a calendar on the left, its breakdown on the right, no flow chart ── */

type KindEntry = { readonly category: HomeTreeCategory["category"]; readonly totalSeconds: number; readonly ratio: number; readonly apps: HomeTreeCategory["apps"] };

function dayBreakdown(day: HomeDayWork) {
  const total = day.tree.reduce((sum, category) => sum + category.seconds, 0);
  const share = (seconds: number) => (total > 0 ? seconds / total : 0);
  const productivity: ProductivityDuration[] = (["focus", "neutral", "drift"] as const).map((key) => {
    const seconds = day.tree.filter((category) => category.productivity === key || (key === "neutral" && category.productivity === "unknown")).reduce((sum, category) => sum + category.seconds, 0);
    return { productivity: key, totalSeconds: seconds, segments: 0, ratio: share(seconds) };
  });
  const categories: KindEntry[] = day.tree.map((category) => ({ category: category.category, totalSeconds: category.seconds, ratio: share(category.seconds), apps: category.apps }));
  const byApp = new Map<string, { item: HomeTreeCategory["apps"][number]["item"]; seconds: number }>();
  for (const category of day.tree) for (const app of category.apps) {
    const current = byApp.get(app.item.id);
    byApp.set(app.item.id, { item: app.item, seconds: (current?.seconds ?? 0) + app.seconds });
  }
  const apps: AppUsagePanelItem[] = [...byApp.values()].sort((a, b) => b.seconds - a.seconds).map(({ item, seconds }, index) => ({
    rank: index + 1, appName: item.appName, bundleId: item.bundleId, usageKind: item.siteDomain ? "site" : "app", siteDomain: item.siteDomain, siteTitle: null, browserName: null,
    totalSeconds: seconds, sessionCount: 0, activeDays: 1, averageSessionSeconds: 0, shareOfTotal: share(seconds), firstStartedAt: null, lastEndedAt: null,
  }));
  return { total, focus: productivity[0].totalSeconds, productivity, categories, apps };
}

export function CronusHome({ variant, model, lang, appIcons, phone, phoneYesterday, onOpenDay }: { readonly variant: "a" | "b"; readonly model: HomeModel; readonly lang: HomeLang; readonly appIcons: AppIconMap; readonly phone: readonly PhoneTimeBlock[]; readonly phoneYesterday: readonly PhoneTimeBlock[]; readonly onOpenDay: () => void }) {
  const { t } = useLocalization();
  const [dayKey, setDayKey] = useState<"today" | "yesterday">(() => (model.work.today.tracked === 0 && model.work.yesterday ? "yesterday" : "today"));
  const [device, setDevice] = useState<DeviceKey>("all");
  const day = dayKey === "today" || !model.work.yesterday ? model.work.today : model.work.yesterday;
  const phoneBlocks = useMemo(() => phoneWithin(dayKey === "today" ? phone : phoneYesterday, day, model), [dayKey, phone, phoneYesterday, day, model]);
  const breakdown = useMemo(() => dayBreakdown(day), [day]);
  const showMac = device !== "phone";
  const showPhone = device !== "mac" && phoneBlocks.length > 0;

  const ring = (
    <CompactRingChart title={t("dashboard.today.productivity")} entries={buildProductivityRingEntries(breakdown.productivity).map((entry) => ({ ...entry, label: localizedProductivityLabel(entry.key as "focus" | "neutral" | "drift", t) }))}
      totalSeconds={breakdown.focus} centerPercent={buildProductivityCenterPercent(breakdown.productivity)} flowBlocks={[]} appIcons={appIcons} getAppBreakdown={() => []} />
  );
  const categories = (
    <CompactClassificationBar<KindEntry> title={t("dashboard.today.categories")} ariaLabel={t("dashboard.today.compactClassificationAria", { title: t("common.category") })} entries={breakdown.categories} totalSeconds={breakdown.total}
      getKey={(entry) => entry.category} getLabel={(entry) => localizedCategoryLabel(entry.category, t)} getColor={(entry) => CATEGORY_COLORS[entry.category]} getDotClassName={(entry) => "category-dot--" + entry.category}
      getAppBreakdown={(entry) => entry.apps.map((app) => ({ appName: app.item.appName, bundleId: app.item.bundleId, siteDomain: app.item.siteDomain, totalSeconds: app.seconds }))} appIcons={appIcons} visibleLimit={5} />
  );
  const apps = <YourDayUsageSummary items={breakdown.apps} appIcons={appIcons} totalSeconds={breakdown.total} />;
  const calendar = (
    <section className="pk-block pk-tside pk-kday" aria-label={L(lang, "하루", "The day")}>
      <div className="pk-head"><span className="insight-section__label">{dayKey === "today" ? L(lang, "오늘", "Today") : L(lang, "어제", "Yesterday")}</span><button type="button" className="pk-link" onClick={onOpenDay}>{L(lang, "캘린더 →", "Calendar →")}</button></div>
      <Lanes day={day} model={model} lang={lang} appIcons={appIcons} phone={showPhone ? phoneBlocks : []} mac={showMac} lanes={showMac} onOpen={onOpenDay} />
    </section>
  );
  const empty = <p className="pk-empty">{L(lang, "iPhone은 방해 앱 시간만 기록해요", "iPhone records distracting apps only")}</p>;

  return (
    <div className="page hf pk pk--t pk--k">
      <DayHead lang={lang} seconds={breakdown.focus} word={dayKey === "today" ? L(lang, "오늘 집중했어요", "focused today") : L(lang, "어제 집중했어요", "focused yesterday")} dayKey={dayKey} device={device} onDay={setDayKey} onDevice={setDevice} />
      {variant === "a" ? (
        <div className="pk-kgrid pk-kgrid--a">
          {calendar}
          {showMac ? (
            <div className="pk-kside">
              <section className="pk-block pk-kcell h7-ring">{ring}</section>
              <section className="pk-block pk-kcell">{categories}</section>
              <section className="pk-block pk-kcell pk-kcell--fill">{apps}</section>
            </div>
          ) : <section className="pk-block pk-kside">{empty}</section>}
        </div>
      ) : (
        <div className="pk-kgrid pk-kgrid--b">
          {calendar}
          {showMac ? (
            <div className="pk-kright">
              <section className="pk-block pk-kcell h7-ring">{ring}</section>
              <section className="pk-block pk-kcell">{categories}</section>
              <section className="pk-sec pk-kcell--wide" aria-label={L(lang, "이어서 하기", "Pick up")}>
                <div className="pk-sechead"><span className="insight-section__label">{dayKey === "today" ? L(lang, "이어서 하기", "Pick up where you left off") : L(lang, "어제 하던 일", "Yesterday's work")}</span></div>
                <div className="pk-row2">{pickCards(day.cards, 2).map((card) => <WorkCard key={card.id} work={card} day={day} model={model} lang={lang} appIcons={appIcons} bottom="top" onOpen={onOpenDay} />)}</div>
              </section>
            </div>
          ) : <section className="pk-block pk-kside">{empty}</section>}
        </div>
      )}
    </div>
  );
}

/** The day in Your Day's own lane cards (your-day-entry), placed on a measured hour scale. */
function Lanes({ day, model, lang, appIcons, phone, mac, lanes, onOpen }: { readonly day: HomeDayWork; readonly model: HomeModel; readonly lang: HomeLang; readonly appIcons: AppIconMap; readonly phone: readonly { startMs: number; endMs: number; label: string }[]; readonly mac: boolean; readonly lanes: boolean; readonly onOpen: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setHeight(element.clientHeight));
    observer.observe(element);
    setHeight(element.clientHeight);
    return () => observer.disconnect();
  }, []);
  const blocks: readonly HomeBlock[] = mac ? day.blocks : [];
  const all = [...blocks.map((block) => [block.startMs, block.endMs]), ...phone.map((block) => [block.startMs, block.endMs])];
  if (all.length === 0) return <p className="pk-empty">{L(lang, "아직 기록이 없어요", "Nothing recorded yet")}</p>;
  const first = new Date(Math.min(...all.map((pair) => pair[0]))); first.setMinutes(0, 0, 0);
  const lastMs = Math.max(...all.map((pair) => pair[1]));
  const end = new Date(day.day === model.today ? Math.max(lastMs, model.asOfMs) : lastMs); end.setMinutes(60, 0, 0);
  const from = first.getTime(); const span = end.getTime() - from;
  const y = (ms: number) => ((ms - from) / span) * height;
  const hours: number[] = []; for (let at = from; at < end.getTime(); at += 3_600_000) hours.push(at);
  const phoneLane = lanes && phone.length > 0;
  const card = (key: string, startMs: number, endMs: number, tone: string, icon: JSX.Element, name: string, onClick?: () => void) => {
    const top = y(startMs); const size = y(endMs) - top;
    if (size < 16) return null;
    return (
      <button key={key} type="button" className={"your-day-entry your-day-anchored-card" + (size < 26 ? " your-day-proportional-card--compact" : "")} style={{ "--event-tone": tone, top, height: size } as CSSProperties} onClick={onClick} title={name}>
        <span className="your-day-notes__line">
          <span className="your-day-icon" aria-hidden="true">{icon}</span>
          <span className="your-day-name your-day-name--app" style={{ WebkitLineClamp: Math.max(1, Math.floor((size - 8) / 16)) }}>{name}</span>
          <span className="your-day-length">{formatDuration((endMs - startMs) / 1000, lang)}</span>
        </span>
      </button>
    );
  };
  return (
    <div className={"pk-tl your-day-rows flow-chart-card" + (phoneLane ? " pk-tl--lanes" : "")} aria-label={L(lang, "하루 흐름", "The day")}>
      {phoneLane ? <div className="pk-tl__lanehead"><span aria-label="Mac"><MacGlyph /><b>{formatDuration(day.tracked, lang)}</b></span><span aria-label="iPhone"><PhoneGlyph /><b>{formatDuration(phone.reduce((total, block) => total + (block.endMs - block.startMs) / 1000, 0), lang)}</b></span></div> : null}
      <div ref={ref} className="pk-tl__body">
        {hours.map((at) => <span key={at} className="pk-tl__hour" style={{ top: y(at) }}><span>{new Date(at).getHours()}</span></span>)}
        <div className="your-day-lane your-day-lane--notes pk-tl__lane">
          {height > 0 ? blocks.map((block) => card(String(block.startMs), block.startMs, block.endMs, CATEGORY_COLORS[block.category], <ItemIcon item={block.item} appIcons={appIcons} />, block.item.label, onOpen)) : null}
        </div>
        {phone.length > 0 && height > 0 ? (
          <div className={"pk-tl__phone" + (phoneLane ? " is-lane" : "")}>
            {phone.map((block) => (
              <div key={"p" + block.startMs} className="your-day-phone-note" style={{ top: y(block.startMs) }}>
                <span className="flow-phone-swatch" aria-hidden="true" />
                <span className="your-day-phone-note__label">iPhone</span>
                <span className="your-day-length">{formatDuration((block.endMs - block.startMs) / 1000, lang)}</span>
              </div>
            ))}
          </div>
        ) : null}
        {day.day === model.today && height > 0 ? <b className="pk-tl__now" style={{ top: y(model.asOfMs) }} /> : null}
      </div>
    </div>
  );
}
