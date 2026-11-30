import { useMemo, useState, type CSSProperties } from "react";
import type { AppIconMap, ProductivityDuration } from "@drifty/domain";
import { buildDonutArcSegments } from "../../lib/donutArcPath";
import { DONUT_CIRCUMFERENCE } from "../insights/insightData";
import { CompactRingChart } from "../dashboard/CompactRingChart";
import { buildProductivityCenterPercent, buildProductivityRingEntries } from "../dashboard/FlowCompactSplitChart";
import { useLocalization } from "../localization/LocalizationContext";
import { localizedProductivityLabel } from "../localization/activityTranslations";
import { achievementRowParts } from "../achievements/achievementRows";
import { achievementName } from "../achievements/achievementCopy";
import { isAchievementDesignReview, useAchievementReviewState } from "../achievements/achievementDesignReview";
import { itemsForReviewHolding } from "../achievements/useAchievementsTab";
import type { AchievementItem } from "../achievements/useAchievements";
import { C15Medal } from "../achievements/layouts/c15/C15Medal";
import { medalTint } from "../achievements/layouts/c15/c15Copy";
import { DEEP_FOCUS_MIN_SECONDS, type HomeModel, type HomeSession } from "./homeModel";
import { formatClock, formatDuration, formatShortDuration, topCard, type HomeLang } from "./homeCards";
import { DriftyVoice, ItemIcon } from "./homeVoice";
import "./home-ds.css";
import "./home-f7.css";

/** How the blocks differ in surface (owner review 2026-11-30): t0 all grey, t1 Drifty in the accent tint, t2 Drifty inverse; t1/t2 outline the lists. */
export type F7Tone = "t0" | "t1" | "t2";
/** Which blocks Home shows (owner review 2026-11-30); c1 is the base, the rest swap one part each. */
export type F7Content = "c1" | "c2" | "c3" | "c4" | "c5" | "c6";
export const F7_CONTENTS: readonly F7Content[] = ["c1", "c2", "c3", "c4", "c5", "c6"];
export const F7_TONES: readonly F7Tone[] = ["t0", "t1", "t2"];

/*
 * F7: Home started over (owner review 2026-11-30: "spacing and breathing room
 * are off; some earlier versions were better"). Same settled pieces, fewer of
 * everything else, one spacing rule:
 *   between blocks      --block-gap (12px)
 *   inside a block      --block-pad-top / --block-pad (15px)
 *   head to content     --space-4 (16px)
 *   a list row          2.75rem, hairline between rows
 * Main column: what Drifty says (one click to the evidence), the day's list
 * with its day switch in the head, the next achievement. The pillar: Your
 * Day's donut, goal and focus quality, the last seven days (grey, today in
 * focus green with its figure). The page fills the window like the week
 * dashboard, so nothing hangs above an empty strip.
 */

const COPY = {
  ko: {
    welcome: "다시 만나서 반가워요", today: "오늘", yesterday: "어제", switchLabel: "보는 날",
    todayDone: "오늘 한 일", yesterdayDone: "어제 한 일", none: "아직 15분 넘게 이어진 일이 없어요", drift: "딴짓",
    productivity: "오늘 생산성", goal: "목표", quality: "집중 품질", left: (d: string) => d + " 남음", done: "달성",
    longest: (d: string) => "가장 긴 집중 " + d, qualityNotYet: "25분 넘게 집중하면 보여요",
    topFocus: "오늘 가장 오래 한 일", topDrift: "딴짓", flow: "오늘 흐름", usualMark: (w: string) => "평소 " + w, recent: "최근", nextBadge: "다음 업적",
    week: "최근 7일 집중", weekMet: (goal: string, n: number) => "목표 " + goal + " · " + n + "일 달성",
    weekdays: ["일", "월", "화", "수", "목", "금", "토"], weekdaysLong: ["일요일", "월요일", "화요일", "수요일", "목요일", "금요일", "토요일"],
  },
  en: {
    welcome: "Welcome back", today: "Today", yesterday: "Yesterday", switchLabel: "Day",
    todayDone: "Today", yesterdayDone: "Yesterday", none: "Nothing has held for 15 minutes yet", drift: "Drift",
    productivity: "Productivity today", goal: "Goal", quality: "Focus quality", left: (d: string) => d + " to go", done: "Met",
    longest: (d: string) => "Longest " + d, qualityNotYet: "Shows after 25 minutes of focus",
    topFocus: "Longest today", topDrift: "Drift", flow: "Today, hour by hour", usualMark: (w: string) => "Usual " + w, recent: "Latest", nextBadge: "Next achievement",
    week: "Focus, last 7 days", weekMet: (goal: string, n: number) => "Goal " + goal + " · met " + n + (n === 1 ? " day" : " days"),
    weekdays: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], weekdaysLong: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
  },
};

/** One share on Your Day's donut track and arc. */
function Dial({ ratio }: { readonly ratio: number }) {
  const entries = ratio > 0.004 ? [{ key: "focus", ratio: Math.min(1, ratio) }] : [];
  const arcs = buildDonutArcSegments(entries, (entry) => entry.ratio, 50, 50, 40, 0 / DONUT_CIRCUMFERENCE);
  return (
    <svg className="h7-dial" viewBox="0 0 100 100" aria-hidden="true">
      <circle className="flow-compact-productivity-circle__track" cx="50" cy="50" r="40" />
      {arcs.map(({ entry, pathData }) => <path key={entry.key} className="flow-compact-productivity-circle__segment" d={pathData} stroke="var(--flow-tone-focus)" />)}
    </svg>
  );
}

export function F7Home({ tone = "t1", content = "c1", model, lang, appIcons, achievements, onOpenDay, onOpenWeek, onOpenAchievements, onAsk }: {
  readonly tone?: F7Tone; readonly content?: F7Content; readonly model: HomeModel; readonly lang: HomeLang; readonly appIcons: AppIconMap; readonly achievements: readonly AchievementItem[];
  readonly onOpenDay: () => void; readonly onOpenWeek: () => void; readonly onOpenAchievements: () => void; readonly onAsk: (q: string) => void;
}) {
  const c = COPY[lang];
  const { t } = useLocalization();
  const card = topCard(model, lang);
  const [day, setDay] = useState<"today" | "yesterday">(() => (model.sessions.length === 0 && (model.yesterday?.sessions.length ?? 0) > 0 ? "yesterday" : "today"));
  const review = isAchievementDesignReview();
  const { holding } = useAchievementReviewState();
  const next = useMemo(() => {
    const shown = review ? itemsForReviewHolding(achievements, holding) : achievements;
    return achievementRowParts(shown, { almost: 1 }).almost[0] ?? null;
  }, [review, achievements, holding]);

  const sessions: readonly HomeSession[] = day === "today" ? model.sessions : model.yesterday?.sessions ?? [];
  const rows = [...sessions].reverse().slice(0, 6);

  const tracked = model.now.focus + model.now.drift + model.now.neutral;
  const productivity: ProductivityDuration[] = (["focus", "neutral", "drift"] as const).map((key) => ({
    productivity: key, totalSeconds: model.now[key], segments: 0, ratio: tracked > 0 ? model.now[key] / tracked : 0,
  }));
  const goalShare = Math.min(1, model.now.focus / model.goalSeconds);
  const remaining = model.goalSeconds - model.now.focus;
  const qualityReady = model.now.focus >= DEEP_FOCUS_MIN_SECONDS;
  const quality = qualityReady ? model.deepFocusSeconds / model.now.focus : 0;
  const longest = model.pattern.longestFocus;
  const metrics = [
    { key: "goal", name: c.goal, figure: Math.round(goalShare * 100) + "%", sub: remaining > 0 ? c.left(formatDuration(remaining, lang)) : c.done, ratio: goalShare },
    { key: "quality", name: c.quality, figure: qualityReady ? Math.round(quality * 100) + "%" : "\u2014", sub: qualityReady && longest ? c.longest(formatDuration(longest.seconds, lang)) : c.qualityNotYet, ratio: quality },
  ];
  const top = Math.max(model.goalSeconds, ...model.week.map((entry) => entry.focus)) * 1.15;
  const last = model.week.length - 1;
  const weekday = (iso: string, long = false) => (long ? c.weekdaysLong : c.weekdays)[new Date(iso + "T12:00:00").getDay()];

  const weekdayName = weekday(model.today, true);
  const firstHour = Math.max(0, model.hours.findIndex((hour) => hour.focus + hour.drift + hour.neutral > 0 || (hour.usualFocus ?? 0) > 0));
  const nowHour = Math.min(model.hours.length - 1, Math.floor((model.asOfMs - model.hours[0].startMs) / 3_600_000));
  const lastUsualHour = model.hours.reduce((lastIndex, hour, index) => ((hour.usualFocus ?? 0) > 60 ? index : lastIndex), nowHour);
  const flowHours = model.hours.slice(Math.min(firstHour, nowHour), Math.max(nowHour, lastUsualHour) + 1);
  const hourTop = Math.max(1, ...flowHours.map((hour) => Math.max(hour.focus + hour.drift, hour.usualFocus ?? 0)));
  const topFocus = model.topFocusItems.slice(0, 3);
  const topDrifts = model.topDrifts.slice(0, 2);
  const itemTop = Math.max(1, ...topFocus.map((item) => item.seconds), ...topDrifts.map((item) => item.seconds));

  const voice = <DriftyVoice variant="q" card={card} model={model} lang={lang} appIcons={appIcons} onAsk={onAsk} onOpenDay={onOpenDay} />;
  const dayHead = (title: string) => (
    <div className="h7-head">
      <span className="insight-section__label">{title}</span>
      <div className="seg h7-seg" role="group" aria-label={c.switchLabel}>
        {(["today", "yesterday"] as const).map((key) => (
          <button key={key} type="button" aria-pressed={day === key} className={day === key ? "on" : undefined} onClick={() => setDay(key)}>{key === "today" ? c.today : c.yesterday}</button>
        ))}
      </div>
    </div>
  );
  const sessionRows = (list: readonly HomeSession[]) => (
    <ul className="h7-list">
      {list.length === 0 ? <li className="h7-list__none">{c.none}</li> : list.map((session) => (
        <li key={session.kind + session.startMs}>
          <button type="button" className="h7-row" onClick={onOpenDay}>
            <span className="h7-row__time"><i className={"productivity-dot productivity-dot--" + session.kind} aria-hidden="true" />{formatClock(session.startMs)}</span>
            <span className="h7-row__what">
              {session.item ? <ItemIcon item={session.item} appIcons={appIcons} /> : null}
              <span className="h7-row__title">{session.item?.label ?? c.drift}</span>
            </span>
            <span className="h7-row__dur">{formatDuration(session.seconds, lang)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
  const dayList = (
    <section className="h7-block h7-day h7-line" aria-label={day === "today" ? c.todayDone : c.yesterdayDone}>
      {dayHead(day === "today" ? c.todayDone : c.yesterdayDone)}
      {sessionRows(rows)}
    </section>
  );
  const itemRows = (items: typeof topFocus, kind: "focus" | "drift") => (
    <ul className="h7-list">
      {items.map((item) => (
        <li key={kind + item.id}>
          <button type="button" className="h7-row h7-row--item" onClick={onOpenDay}>
            <span className="h7-row__what">
              <ItemIcon item={item} appIcons={appIcons} />
              <span className="h7-row__stack">
                <span className="h7-row__title">{item.label}</span>
                <span className={"h7-share h7-share--" + kind} aria-hidden="true"><span style={{ width: Math.max(3, (item.seconds / itemTop) * 100) + "%" }} /></span>
              </span>
            </span>
            <span className="h7-row__dur">{formatDuration(item.seconds, lang)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
  const topList = (
    <section className="h7-block h7-day h7-line" aria-label={c.topFocus}>
      <div className="h7-head"><span className="insight-section__label">{c.topFocus}</span><span className="h7-meta">{formatDuration(model.now.focus, lang)}</span></div>
      {topFocus.length > 0 ? itemRows(topFocus, "focus") : <p className="h7-list__none">{c.none}</p>}
      {topDrifts.length > 0 ? (
        <>
          <div className="h7-head h7-head--sub"><span className="insight-section__label">{c.topDrift}</span><span className="h7-meta">{formatDuration(model.now.drift, lang)}</span></div>
          {itemRows(topDrifts, "drift")}
        </>
      ) : null}
    </section>
  );
  const flow = (
    <section className="h7-block h7-day h7-line" aria-label={c.flow}>
      <div className="h7-head"><span className="insight-section__label">{c.flow}</span><span className="h7-meta"><i className="h7-usual-key" aria-hidden="true" />{c.usualMark(weekdayName)}</span></div>
      <div className="h7-hours">
        <span className="wt-cols" style={{ gridTemplateColumns: "repeat(" + flowHours.length + ", minmax(0, 1fr))" }}>
          {flowHours.map((hour, index) => {
            const clock = new Date(hour.startMs).getHours();
            const isNow = hour.startMs <= model.asOfMs && model.asOfMs < hour.startMs + 3_600_000;
            return (
              <span key={hour.startMs} className={"wt-col" + (isNow ? " is-today" : "")}>
                <span className="wt-bars-zone h7-hours__zone">
                  {hour.usualFocus !== null ? <i className="h7-usual" style={{ bottom: (hour.usualFocus / hourTop) * 100 + "%" }} aria-hidden="true" /> : null}
                  <span className="wt-bar h7-hours__bar" style={{ height: ((hour.focus + hour.drift) / hourTop) * 100 + "%" }} role="img" aria-label={clock + ": " + formatDuration(hour.focus, lang)}>
                    <span className="wt-seg hf-seg--focus" style={{ flex: hour.focus }} />
                    <span className="wt-seg hf-seg--drift" style={{ flex: hour.drift }} />
                  </span>
                </span>
                <span className="wt-daylabel">{index % 2 === 0 || isNow ? clock : ""}</span>
              </span>
            );
          })}
        </span>
      </div>
      <div className="h7-head h7-head--sub"><span className="insight-section__label">{c.recent}</span></div>
      {sessionRows([...model.sessions].reverse().slice(0, 3))}
    </section>
  );
  const ring = (
    <div className="h7-part h7-ring" onClick={onOpenDay} role="presentation">
      <CompactRingChart title={c.productivity} entries={buildProductivityRingEntries(productivity).map((entry) => ({ ...entry, label: localizedProductivityLabel(entry.key as "focus" | "neutral" | "drift", t) }))} totalSeconds={model.now.focus}
        centerPercent={buildProductivityCenterPercent(productivity)} flowBlocks={[]} appIcons={appIcons} getAppBreakdown={() => []} />
    </div>
  );
  const metricsPart = (
    <div className="h7-part h7-metrics">
      {metrics.map((metric) => (
        <button key={metric.key} type="button" className="h7-metric" onClick={onOpenDay}>
          <Dial ratio={metric.ratio} />
          <span className="h7-metric__text"><span className="h7-name">{metric.name}</span><span className="h7-sub">{metric.sub}</span></span>
          <span className="h7-figure">{metric.figure}</span>
        </button>
      ))}
    </div>
  );
  const weekInner = (
    <>
      <span className="h7-head h7-head--plain">
        <span className="insight-section__label">{c.week}</span>
        <span className="h7-meta">{c.weekMet(formatDuration(model.goalSeconds, lang), model.goalMetDays)}</span>
      </span>
      <span className="wt-plot h7-plot">
        <span className="wt-grid h7-plot__grid" aria-hidden="true">
          <span className="wt-gridline" style={{ top: (1 - model.goalSeconds / top) * 100 + "%" }} />
        </span>
        <span className="wt-cols">
          {model.week.map((entry, index) => (
            <span key={entry.day} className={"wt-col" + (index === last ? " is-today" : "")}>
              <span className="wt-bars-zone">
                <span className="h7-col" style={{ "--h7-h": (entry.focus > 0 ? Math.max(2, (entry.focus / top) * 100) : 0) + "%" } as CSSProperties}>
                  {index === last && entry.focus > 0 ? <span className="h7-col__value">{formatShortDuration(entry.focus)}</span> : null}
                  <span className="wt-bar h7-col__bar" role="img" aria-label={weekday(entry.day, true) + " " + formatDuration(entry.focus, lang)}><span className="wt-seg" /></span>
                </span>
              </span>
              <span className="wt-daylabel">{weekday(entry.day)}</span>
            </span>
          ))}
        </span>
      </span>
    </>
  );
  const figures = <section className="h7-block h7-side" aria-label={c.productivity}>{ring}{metricsPart}</section>;
  const week = <button type="button" className="h7-block h7-week" onClick={onOpenWeek}>{weekInner}</button>;
  const figuresWithWeek = (
    <section className="h7-block h7-side" aria-label={c.productivity}>
      {ring}{metricsPart}
      <button type="button" className="h7-part h7-week h7-week--part" onClick={onOpenWeek}>{weekInner}</button>
    </section>
  );
  // A medal and its bar, without words (the name is read out, and shown on the Achievements tab).
  const badge = next ? (
    <button type="button" className="h7-block h7-badge" onClick={onOpenAchievements} aria-label={c.nextBadge + ": " + achievementName(next.item, t) + " " + Math.round(next.share * 100) + "%"}>
      <C15Medal item={next.item} className="h7-next__medal" />
      <span className="h7-bar" aria-hidden="true" style={medalTint(next.item.definition.id)}><span style={{ width: Math.round(next.share * 100) + "%" }} /></span>
      <span className="h7-meta">{Math.round(next.share * 100)}%</span>
    </button>
  ) : null;

  const main = content === "c2" ? topList : content === "c3" ? flow : dayList;
  const aside = content === "c4" ? figuresWithWeek : content === "c6" ? figures : <>{figures}{week}</>;

  return (
    <div className={"page hf h7 h7--" + tone + " h7--" + content}>
      <div className="pg-head"><h1>{c.welcome}</h1></div>
      <div className="h7-grid">
        <div className="h7-main">{voice}{main}</div>
        <aside className="h7-aside">{aside}{content === "c5" ? badge : null}</aside>
      </div>
    </div>
  );
}
