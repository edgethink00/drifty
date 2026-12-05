import type { ActivitySegment, AppIconMap, CategoryDuration, ClassificationOptions, ProductivityDuration } from "@drifty/domain";
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { OpenInsightEvidence } from "./insightEvidence";
import { DateNavigator } from "../../components/DateNavigator";
import { ModalPresence } from "../../components/ModalPresence";
import { logicalTodayIsoDate } from "../../lib/formatting";
import type { AlarmFollowThrough } from "./alarmFollowThrough";
import { INSIGHT_RANGE_OPTIONS, getInsightPeriodRange, type InsightRange } from "../dashboard/dashboardPeriods";
import { buildWeekDashboardModel, WeekDashboardDayModelCache } from "../dashboard/weekDashboardModel";
import type { AttentionRhythmCell, InsightSourceLists, WeeklyBreakdownDay } from "./insightData";
import { InsightsTabs, INSIGHTS_TABS, type InsightsTabId } from "./InsightsTabs";
import { isInsightsReadTabEnabled } from "./insightsReadTab";
import { readDayNotePreview } from "../day-note/dayNoteGate";
import type { WeeklyChartMode, WeeklyChartProjectSeriesItem } from "./weeklyChartView";
import { useLocalization } from "../localization/LocalizationContext";
import { FocusCalendarCard, type FocusCalendarCardProps } from "./FocusCalendarCard";
import { AchievementsPanel } from "../achievements/AchievementsPanel";
import type { AchievementsSnapshot } from "../achievements/useAchievements";
import type { AchievementId } from "../achievements/achievementCatalog";
import type { ThemeMode } from "../settings/settingsStorage";
import { ShareCardModal, type ShareCardModalCard } from "../share/ShareCardModal";
import { ShareIcon } from "../share/ShareIcon";
import { buildShareWeekCardData } from "../share/shareCard";
import { useShareCardPreparation } from "../share/useShareCardPreparation";

const TrendsPageBody = lazy(async () => ({
  default: (await import("./TrendsPageBody")).TrendsPageBody,
}));

export type InsightsTabRequest = { readonly tab: InsightsTabId; readonly nonce: number };

const noop = () => undefined;

type TrendsPageProps = {
  readonly calendarEndDay: string;
  readonly calendarStartOfDayMinutes: number;
  readonly loadCalendarHistory: FocusCalendarCardProps["loadHistory"];
  readonly calendarLiveSegments?: ActivitySegment[];
  readonly activeInsightCategoryTotals: CategoryDuration[];
  readonly activeInsightProductivityTotals: ProductivityDuration[];
  readonly appIcons: AppIconMap;
  readonly attentionRhythm: AttentionRhythmCell[];
  readonly bodyFallback?: ReactNode;
  readonly bodyReady?: boolean;
  readonly alarmFollowThrough: AlarmFollowThrough;
  readonly canShiftInsightForward: boolean;
  readonly driftSourceLists: InsightSourceLists;
  readonly focusSourceLists: InsightSourceLists;
  readonly insightClassificationOptions: ClassificationOptions;
  readonly insightDateLabel: string;
  readonly insightSegments: ActivitySegment[];
  readonly isTodaySelected: boolean;
  readonly trendsRange: InsightRange;
  readonly weeklyBreakdown: WeeklyBreakdownDay[];
  readonly weeklyProjectSeries?: readonly WeeklyChartProjectSeriesItem[];
  readonly weeklyProjectMeta?: ReadonlyMap<string, { readonly label: string; readonly color: string }>;
  readonly weeklyProjectBySegmentId?: ReadonlyMap<string, string>;
  readonly weeklyProjectSegments: readonly ActivitySegment[];
  readonly projectModeAvailable?: boolean;
  readonly weeklyChartMode: WeeklyChartMode;
  readonly onNextInsightRange: () => void;
  readonly onPreviousInsightRange: () => void;
  readonly onTodayInsightRange: () => void;
  readonly onTrendsRangeChange: (range: InsightRange) => void;
  readonly onWeeklyChartModeChange: (mode: WeeklyChartMode) => void;
  readonly achievements?: AchievementsSnapshot;
  readonly onAchievementsRetry?: () => void;
  readonly onAchievementsSeen?: (ids: readonly AchievementId[]) => void;
  readonly onOpenAchievementDay?: (day: string) => void;
  /** Opens a tab from elsewhere, such as the new-achievement card. */
  readonly tabRequest?: InsightsTabRequest | null;
  readonly shareTheme: ThemeMode;
  readonly shareAccountScope?: string | null;
  readonly onJoinLeaderboard?: () => Promise<void>;
};

export function TrendsPage({
  calendarEndDay,
  calendarStartOfDayMinutes,
  loadCalendarHistory,
  calendarLiveSegments,
  activeInsightCategoryTotals,
  activeInsightProductivityTotals,
  appIcons,
  attentionRhythm,
  bodyFallback,
  bodyReady = true,
  alarmFollowThrough,
  canShiftInsightForward,
  driftSourceLists,
  focusSourceLists,
  insightClassificationOptions,
  insightDateLabel,
  insightSegments,
  isTodaySelected,
  trendsRange,
  weeklyBreakdown,
  weeklyProjectSeries,
  weeklyProjectMeta,
  weeklyProjectBySegmentId,
  weeklyProjectSegments,
  projectModeAvailable,
  weeklyChartMode,
  onNextInsightRange,
  onPreviousInsightRange,
  onTodayInsightRange,
  onTrendsRangeChange,
  onWeeklyChartModeChange,
  achievements,
  onAchievementsRetry,
  onAchievementsSeen,
  onOpenAchievementDay,
  tabRequest,
  shareTheme,
  shareAccountScope = null,
  onJoinLeaderboard,
}: TrendsPageProps) {
  const { effectiveLanguage, t } = useLocalization();
  const readTabEnabled = isInsightsReadTabEnabled();
  const [activeTab, setActiveTab] = useState<InsightsTabId>(() => (
    tabRequest?.tab ?? (import.meta.env.DEV && readDayNotePreview()?.place === "insights" ? "read" : "usage")
  ));
  useEffect(() => {
    if (tabRequest) setActiveTab(tabRequest.tab);
  }, [tabRequest]);
  // Your read steps through its weekly reads with the same navigator, in the
  // same place; the read page fills this slot itself.
  const [readToolbar, setReadToolbar] = useState<HTMLDivElement | null>(null);
  // The records behind a usage row stay open across range changes, which
  // briefly replace the body while the new range loads.
  const [evidence, setEvidence] = useState<OpenInsightEvidence | null>(null);
  const [evidenceFocusDone, setEvidenceFocusDone] = useState<OpenInsightEvidence | null>(null);
  const evidenceRef = useRef(evidence);
  evidenceRef.current = evidence;
  const markEvidenceFocused = useCallback(() => setEvidenceFocusDone(evidenceRef.current), []);
  const visibleTab = (activeTab !== "read" || readTabEnabled) && INSIGHTS_TABS.some((tab) => tab.id === activeTab)
    && (activeTab !== "achievements" || achievements !== undefined) ? activeTab : "usage";
  const productivityTotals = {
    focus: activeInsightProductivityTotals.find((entry) => entry.productivity === "focus")?.totalSeconds ?? 0,
    neutral: activeInsightProductivityTotals.find((entry) => entry.productivity === "neutral")?.totalSeconds ?? 0,
    drift: activeInsightProductivityTotals.find((entry) => entry.productivity === "drift")?.totalSeconds ?? 0,
  };

  // A period with no recorded activity at all says so once under the toolbar;
  // each block then keeps only a quiet dash instead of its own "No … yet"
  // heading (owner choice I3, 2026-11-10). Partly empty periods keep the
  // per-block notes, which explain what is missing there.
  const periodEmpty = visibleTab === "usage" && bodyReady && insightSegments.length === 0
    && productivityTotals.focus + productivityTotals.neutral + productivityTotals.drift === 0;

  // Sharing moved here from Calendar (2026-12-02). Week is the rolling seven
  // days that the weekly leaderboard also ranks, so the existing weekly card
  // fits it as is. Month and 90 days have no card. The card is aggregate-only
  // and is assembled only once the sheet opens.
  const [shareOpen, setShareOpen] = useState(false);
  const canShare = visibleTab === "usage" && trendsRange === "Week" && bodyReady
    && productivityTotals.focus + productivityTotals.neutral + productivityTotals.drift > 0;
  const shareComparisonWindowKey = `${logicalTodayIsoDate(calendarStartOfDayMinutes)}:${calendarStartOfDayMinutes}`;
  const prepareShareCard = useShareCardPreparation(canShare, shareAccountScope, shareComparisonWindowKey);
  const shareCard = useMemo<ShareCardModalCard | null>(() => {
    if (!shareOpen) return null;
    const range = getInsightPeriodRange(calendarEndDay, "Week", calendarStartOfDayMinutes);
    const todayDay = logicalTodayIsoDate(calendarStartOfDayMinutes);
    const week = buildWeekDashboardModel({
      cache: new WeekDashboardDayModelCache(),
      classificationOptions: insightClassificationOptions,
      startDay: range.startDay,
      endDay: range.endDay,
      segments: insightSegments,
      startOfDayMinutes: calendarStartOfDayMinutes,
      todayDay,
    });
    return {
      kind: "week",
      data: buildShareWeekCardData({
        // Exported card content stays English even when the app chrome is Korean.
        language: effectiveLanguage === "ko" ? "en" : effectiveLanguage,
        startDay: range.startDay,
        endDay: range.endDay,
        totalSeconds: week.rows.reduce((sum, row) => sum + row.totalSeconds, 0),
        categoryTotals: activeInsightCategoryTotals,
        productivityTotals: activeInsightProductivityTotals,
        weekRows: week.rows,
        calendarEvents: week.calendarEvents,
        deltaSeconds: null,
        comparisonDay: todayDay,
        isCurrentPeriod: isTodaySelected,
      }),
    };
  }, [activeInsightCategoryTotals, activeInsightProductivityTotals, calendarEndDay, calendarStartOfDayMinutes, effectiveLanguage, insightClassificationOptions, insightSegments, isTodaySelected, shareOpen]);

  return (
    <div className={periodEmpty ? "page insights-page insights-page--period-empty" : "page insights-page"}>
      <div className="pg-head insights-page__head">
        <div>
          <h1>{t("trends.title")}</h1>
        </div>
        {canShare ? (
          <button
            type="button"
            className="app-btn app-btn--secondary app-btn--header-action"
            aria-haspopup="dialog"
            onPointerEnter={prepareShareCard}
            onFocus={prepareShareCard}
            onClick={() => { prepareShareCard(); setShareOpen(true); }}
          >
            <ShareIcon />
            <span>{t(isTodaySelected ? "trends.shareThisWeek" : "trends.share")}</span>
          </button>
        ) : null}
      </div>

      {/* Tabs and the window controls share one rule: the range only ever
          filters the usage tab, so it belongs beside that tab rather than
          floating in the page title row. The read tab steps through its own
          weekly reads with the same navigator, so it gets the same slot. */}
      <div className="page-toolbar insights-toolbar">
        <InsightsTabs activeTab={visibleTab} onChange={setActiveTab} hasNewAchievements={achievements?.announceReady !== false && (achievements?.unannounced.length ?? 0) > 0} />
        {visibleTab === "usage" ? (
          <div className="classification-range-controls trends-range-controls">
            <div className="settings-mode-switch settings-mode-switch--triple" role="radiogroup" aria-label={t("trends.rangeAria")}>
              {INSIGHT_RANGE_OPTIONS.map((option) => (
                <button
                  key={option.range}
                  type="button"
                  className={`settings-mode-option${trendsRange === option.range ? " is-active" : ""}`}
                  role="radio"
                  aria-checked={trendsRange === option.range}
                  onClick={() => onTrendsRangeChange(option.range)}
                >
                  <span>{t(option.range === "Week" ? "trends.range.week" : option.range === "Month" ? "trends.range.month" : "trends.range.ninetyDays")}</span>
                </button>
              ))}
            </div>
            <DateNavigator
              ariaLabel={t("trends.windowAria")}
              label={insightDateLabel}
              todayLabel={t("common.today")}
              isTodayDisabled={isTodaySelected}
              isNextDisabled={!canShiftInsightForward}
              onPrevious={onPreviousInsightRange}
              onNext={onNextInsightRange}
              onToday={onTodayInsightRange}
              previousLabel={t("trends.previousWindow")}
              nextLabel={t("trends.nextWindow")}
              todayActionLabel={effectiveLanguage === "ko" ? "가장 최근 분석 기간으로 이동" : effectiveLanguage === "es" ? "Ir al período de análisis más reciente" : undefined}
            />
          </div>
        ) : visibleTab === "read" ? (
          <div className="classification-range-controls trends-range-controls insights-read-toolbar" ref={setReadToolbar} />
        ) : null}
      </div>

      {periodEmpty ? (
        <div className="insights-period-empty" role="status">
          <strong>{t("trends.emptyPeriod")}</strong>
          <p>{t("trends.emptyPeriodDetail")}</p>
        </div>
      ) : null}

      {visibleTab === "achievements" && achievements ? (
        <AchievementsPanel
          snapshot={achievements}
          appIcons={appIcons}
          onRetry={onAchievementsRetry ?? noop}
          onOpenDay={onOpenAchievementDay ?? noop}
          onSeen={onAchievementsSeen ?? noop}
        />
      ) : bodyReady ? (
        <Suspense fallback={bodyFallback ?? null}>
          <TrendsPageBody
            calendar={<FocusCalendarCard endDay={calendarEndDay} endDayIsInProgress={isTodaySelected} startOfDayMinutes={calendarStartOfDayMinutes} loadHistory={loadCalendarHistory} recentSegments={insightSegments} liveSegments={calendarLiveSegments} classificationOptions={insightClassificationOptions} />}
            activeTab={visibleTab}
            readToolbar={readToolbar}
            weekly={weeklyBreakdown}
            range={trendsRange}
            rangeLabel={insightDateLabel}
            evidence={evidence}
            onEvidenceChange={setEvidence}
            evidenceAutoFocus={evidence !== null && evidence.openedFromClosed && evidenceFocusDone !== evidence}
            onEvidenceFocused={markEvidenceFocused}
            startOfDayMinutes={calendarStartOfDayMinutes}
            categoryTotals={activeInsightCategoryTotals}
            productivityDurations={activeInsightProductivityTotals}
            segments={insightSegments}
            classificationOptions={insightClassificationOptions}
            appIcons={appIcons}
            productivityTotals={productivityTotals}
            projectSeries={weeklyProjectSeries}
            projectMeta={weeklyProjectMeta}
            projectBySegmentId={weeklyProjectBySegmentId}
            projectSegments={weeklyProjectSegments}
            projectModeAvailable={projectModeAvailable}
            weeklyChartMode={weeklyChartMode}
            onWeeklyChartModeChange={onWeeklyChartModeChange}
            attentionRhythm={attentionRhythm}
            driftSourceLists={driftSourceLists}
            focusSourceLists={focusSourceLists}
            alarmFollowThrough={alarmFollowThrough}
          />
        </Suspense>
      ) : bodyFallback}

      <ModalPresence>{shareOpen && shareCard ? (
        <ShareCardModal
          key={shareAccountScope ?? "signed-out"}
          accountScope={shareAccountScope}
          comparisonWindowKey={shareComparisonWindowKey}
          card={shareCard}
          defaultTheme={shareTheme}
          onJoinLeaderboard={onJoinLeaderboard}
          onClose={() => setShareOpen(false)}
        />
      ) : null}</ModalPresence>
    </div>
  );
}
