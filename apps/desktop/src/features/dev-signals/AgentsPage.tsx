/**
 * Agents — what the coding agents on this computer did, read from their own
 * logs.
 *
 * Day draws every run as a block, side by side, so parallel work reads at a
 * glance: columns are either "at once" lanes or repositories, the block face
 * is the tool's colour, and a thin rail inside each block marks the agent's
 * working stretches (a break in the rail is the agent waiting for the next
 * prompt). Week draws each day as a strip of half-hour columns whose height
 * is how many agents were working. The Breakdown panel carries the totals and
 * the selected run or half hour.
 *
 * The page never reads the person's own activity: everything here comes from
 * the agent logs, repository commits and SSH sources the person connected.
 */

import { useMemo, useState } from "react";

import { normalizeStartOfDayMinutes } from "@drifty/domain";
import { DateNavigator } from "../../components/DateNavigator";
import { DayWeekToggle } from "../../components/DayWeekToggle";
import { ModalPresence } from "../../components/ModalPresence";
import { formatLocalizedCompactHourLabel, formatLocalizedDateRangeLabel } from "../../lib/formatting";
import { BreakdownSidePanel } from "../dashboard/BreakdownSidePanelChrome";
import { getDashboardPeriodRange, shiftDashboardPeriodDay } from "../dashboard/dashboardPeriods";
import { persistDashboardBreakdownOpen, resolveInitialDashboardBreakdownOpen, type StartOfWeek } from "../settings/settingsStorage";
import { useLocalization } from "../localization/LocalizationContext";
import {
  AgentsBreakdown,
  AgentsDayColumns,
  AgentsEmptyState,
  AgentsRunDetail,
  AgentsSlotDetail,
  AgentsWeekChart,
  formatAgentMinutes,
  weekdayLabel,
  type AgentsDayGrouping,
  type AgentsWeekColor,
  type AgentsWeekPin,
} from "./AgentsAnalysisViews";
import { buildDayRuns, commitsByRepo, summarizeAgents } from "./agentsAnalysisModel";
import { useAgentsData } from "./useAgentsData";
import { SshAgentSourcesModal } from "./SshAgentSourcesModal";
import {
  INACTIVE_SSH_AGENT_SOURCE_SYNC_STATUS,
  type SshAgentSourceSyncController,
  type SshAgentSourceSyncStatus,
} from "./useSshAgentSourceSyncController";
import "./agents-page.css";
import "./agents-analysis.css";

export type AgentsPeriod = "Today" | "Week";

export function AgentsPage({
  onSelectDay,
  selectedDay,
  startOfDayMinutes,
  startOfWeek,
  todayDay,
  sshSyncStatus = INACTIVE_SSH_AGENT_SOURCE_SYNC_STATUS,
  syncSshHost,
}: {
  readonly onSelectDay: (day: string) => void;
  readonly selectedDay: string;
  readonly startOfDayMinutes: number;
  readonly startOfWeek: StartOfWeek;
  readonly todayDay: string;
  readonly sshSyncStatus?: SshAgentSourceSyncStatus;
  readonly syncSshHost?: SshAgentSourceSyncController["syncHostNow"];
}) {
  const { effectiveLanguage: language, t } = useLocalization();
  const boundaryMinutes = normalizeStartOfDayMinutes(startOfDayMinutes);
  const [period, setPeriod] = useState<AgentsPeriod>("Today");
  const [grouping, setGrouping] = useState<AgentsDayGrouping>("concurrent");
  const [weekColor, setWeekColor] = useState<AgentsWeekColor>("repo");
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [pinnedSlot, setPinnedSlot] = useState<AgentsWeekPin | null>(null);
  const [scrollToMinute, setScrollToMinute] = useState<number | null>(null);
  const [sshModalOpen, setSshModalOpen] = useState(false);
  const [dataRefreshKey, setDataRefreshKey] = useState(0);
  // Same persisted preference as the Calendar: the Breakdown panel is one surface.
  const [breakdownOpen, setBreakdownOpen] = useState(resolveInitialDashboardBreakdownOpen);
  const setBreakdown = (open: boolean) => {
    persistDashboardBreakdownOpen(open);
    setBreakdownOpen(open);
  };
  const range = useMemo(
    () => getDashboardPeriodRange(selectedDay, period, boundaryMinutes, startOfWeek),
    [boundaryMinutes, period, selectedDay, startOfWeek],
  );
  const { days, loading, live, error } = useAgentsData(range.startDay, range.endDay, boundaryMinutes, dataRefreshKey + sshSyncStatus.revision);
  const dayRuns = useMemo(() => days.map((source) => ({ day: source.day, source, runs: buildDayRuns(source) })), [days]);
  const scoped = useMemo(() => period === "Today" ? dayRuns.slice(-1) : dayRuns, [dayRuns, period]);
  const summary = useMemo(() => summarizeAgents(scoped), [scoped]);
  const current = dayRuns[dayRuns.length - 1] ?? null;
  const repoCommits = useMemo(() => current ? commitsByRepo(current.source, current.runs) : new Map<string, number>(), [current]);

  const isCurrentPeriod = range.startDay <= todayDay && todayDay <= range.endDay;
  const nextSelectedDay = shiftDashboardPeriodDay(selectedDay, period, 1);
  const nextRange = getDashboardPeriodRange(nextSelectedDay, period, boundaryMinutes, startOfWeek);
  const canShiftForward = period === "Week" ? nextRange.startDay <= todayDay : nextSelectedDay <= todayDay;
  const clearSelection = () => {
    setSelectedRunId(null);
    setPinnedSlot(null);
  };
  const changePeriod = (next: AgentsPeriod) => {
    clearSelection();
    setScrollToMinute(null);
    setPeriod(next);
  };
  const shiftPeriod = (direction: -1 | 1) => {
    if (direction === 1 && !canShiftForward) return;
    clearSelection();
    onSelectDay(shiftDashboardPeriodDay(selectedDay, period, direction));
  };
  const openDay = (day: string, minute: number | null = null, runId: string | null = null) => {
    setPinnedSlot(null);
    setSelectedRunId(runId);
    setScrollToMinute(minute);
    setPeriod("Today");
    onSelectDay(day);
  };

  const headline = formatAgentMinutes(summary.workingMinutes, language);
  const [headLead, headTail] = t("agentsView.headline", { duration: "\u0000" }).split("\u0000");
  const empty = !loading && summary.runCount === 0;
  const titleAriaLabel = loading
    ? t("agentsView.headlineLoading")
    : error || empty ? t("agentsView.headlineEmpty") : t("agentsView.headline", { duration: headline });
  const dateLabel = formatLocalizedDateRangeLabel(range.startDay, range.endDay, language);
  const peakWhen = period === "Week"
    ? (summary.peakDay ? weekdayLabel(summary.peakDay, language) : "")
    // The hour is enough beside the peak count, and it fits the narrow tile.
    : formatLocalizedCompactHourLabel(Math.floor(((Math.round(summary.peakMinute) + boundaryMinutes) % 1440) / 60), language);

  const pageHead = (
    <div className="pg-head dashboard-page-head dashboard-page-head--focus-summary dashboard-page-head--today">
      <div className="dashboard-page-head__row">
        <div className="dashboard-page-head__primary">
          <div className="dashboard-page-head__summary">
            <h1 aria-label={titleAriaLabel} className="dashboard-page-head__title">
              {loading ? (
                <><span className="dashboard-page-head__focus-word">{t("agentsView.headlineLoading")}</span><span className="loading-skeleton-line loading-skeleton-line--metric" aria-hidden="true" /></>
              ) : error || empty ? (
                <span className="dashboard-page-head__focus-word">{t("agentsView.headlineEmpty")}</span>
              ) : (
                <>
                  {headLead?.trim() ? <span className="dashboard-page-head__focus-word">{headLead.trim()}</span> : null}
                  <span className="dashboard-page-head__focus-value">{headline}</span>
                  {headTail?.trim() ? <span className="dashboard-page-head__focus-word">{headTail.trim()}</span> : null}
                </>
              )}
            </h1>
          </div>
        </div>
        <div className="dashboard-page-head__side">
          <DayWeekToggle
            ariaLabel={t("agents.range.aria")}
            dayLabel={t("agents.range.day")}
            period={period}
            weekLabel={t("agents.range.week")}
            onChange={changePeriod}
          />
          <DateNavigator
            ariaLabel={t(period === "Week" ? "agents.date.weekSelector" : "agents.date.daySelector")}
            label={dateLabel + (!loading && !error && !live ? " · " + t("agents.date.sample") : "")}
            todayLabel={t("common.today")}
            isTodayDisabled={isCurrentPeriod}
            isNextDisabled={!canShiftForward}
            onPrevious={() => shiftPeriod(-1)}
            onNext={() => shiftPeriod(1)}
            onToday={() => { clearSelection(); onSelectDay(todayDay); }}
            previousLabel={t(period === "Week" ? "agents.date.previousWeek" : "agents.date.previousDay")}
            nextLabel={t(period === "Week" ? "agents.date.nextWeek" : "agents.date.nextDay")}
          />
        </div>
      </div>
    </div>
  );

  const sshModal = (
    <ModalPresence>
      {sshModalOpen ? (
        <SshAgentSourcesModal
          onClose={() => setSshModalOpen(false)}
          onCollected={() => setDataRefreshKey((key) => key + 1)}
          collectSource={syncSshHost}
          syncStatus={sshSyncStatus}
        />
      ) : null}
    </ModalPresence>
  );

  if (error) {
    return (
      <div className="page page--agents">
        {pageHead}
        <section className="agents-data-error" role="alert">
          <div>
            <h2>{t("agents.data.errorTitle")}</h2>
            <p>{t("agents.data.errorDescription")}</p>
          </div>
          <button type="button" className="app-btn app-btn--secondary" onClick={() => setDataRefreshKey((key) => key + 1)}>
            {t("agents.data.retry")}
          </button>
        </section>
        {sshModal}
      </div>
    );
  }

  const selectedRun = period === "Today" && current ? current.runs.find((run) => run.id === selectedRunId) ?? null : null;
  const pinnedEntry = period === "Week" && pinnedSlot ? dayRuns.find((entry) => entry.day === pinnedSlot.day) ?? null : null;
  const hasSshSources = sshSyncStatus.autoSyncEnabled && sshSyncStatus.sourceHosts.length > 0;
  // The SSH sync state stays audible, as it was beside the old header button.
  const sshSyncing = sshSyncStatus.syncing && sshSyncStatus.activeHosts.length > 0;
  const failedSshHost = !sshSyncing && sshSyncStatus.lastErrorHost && sshSyncStatus.sourceHosts.includes(sshSyncStatus.lastErrorHost)
    ? sshSyncStatus.lastErrorHost : null;
  const sshHosts = sshSyncing ? sshSyncStatus.activeHosts
    : failedSshHost ? [failedSshHost, ...sshSyncStatus.sourceHosts.filter((host) => host !== failedSshHost)] : sshSyncStatus.sourceHosts;
  const sshMore = Math.max(0, sshHosts.length - 1);
  const sshStatusKey = sshSyncing
    ? sshMore > 0 ? "agents.ssh.syncingHostsAria" : "agents.ssh.syncingHostAria"
    : failedSshHost
      ? sshMore > 0 ? "agents.ssh.errorHostsAria" : "agents.ssh.errorHostAria"
      : sshMore > 0 ? "agents.ssh.autoSyncHostsAria" : "agents.ssh.autoSyncHostAria";
  const sshStatus = (sshSyncStatus.autoSyncEnabled || sshSyncing) && sshHosts[0] ? t(sshStatusKey, { host: sshHosts[0], count: sshMore }) : "";

  const breakdownPanel = (
    <BreakdownSidePanel
      resizable
      open={breakdownOpen}
      onToggle={() => setBreakdown(!breakdownOpen)}
      ariaLabel={t("agents.breakdown.aria")}
      toggleSubject={t("agents.breakdown.aria")}
      title={t("agents.breakdown.title")}
      showLabel={t("agents.breakdown.show")}
      collapseLabel={t("agents.breakdown.collapse")}
    >
      {selectedRun && current ? (
        <AgentsRunDetail run={selectedRun} day={current.day} onClose={() => setSelectedRunId(null)} startOfDayMinutes={boundaryMinutes} language={language} t={t} />
      ) : null}
      {pinnedEntry && pinnedSlot ? (
        <AgentsSlotDetail entry={pinnedEntry} start={pinnedSlot.start} onClose={() => setPinnedSlot(null)}
          onOpenDay={() => openDay(pinnedEntry.day, pinnedSlot.start)}
          onOpenRun={(run) => openDay(pinnedEntry.day, run.start, run.id)}
          startOfDayMinutes={boundaryMinutes} language={language} t={t} />
      ) : null}
      {loading ? null : (
        <AgentsBreakdown summary={summary} period={period} weekDays={dayRuns} peakWhen={peakWhen} language={language} t={t} />
      )}
      <div className="agents-view__rail-footer">
        <button type="button" className="agents-view__ssh" onClick={() => setSshModalOpen(true)}>
          {hasSshSources ? t("agents.ssh.manage") : t("agentsView.ssh")}
        </button>
        <span className="sr-only" role="status" aria-live="polite">{sshStatus}</span>
      </div>
    </BreakdownSidePanel>
  );

  const main = loading ? null : empty ? (
    <AgentsEmptyState period={period} onConnectSsh={() => setSshModalOpen(true)} t={t} />
  ) : period === "Week" ? (
    <AgentsWeekChart days={dayRuns} color={weekColor} onColorChange={setWeekColor} pinned={pinnedSlot}
      onPin={(pin) => { setPinnedSlot(pin); if (pin && !breakdownOpen) setBreakdown(true); }}
      onOpenDay={(day) => openDay(day)} todayDay={todayDay} startOfDayMinutes={boundaryMinutes} language={language} t={t} />
  ) : current ? (
    <AgentsDayColumns key={current.day + ":" + String(scrollToMinute)} day={current.day} runs={current.runs} commitsByRepo={repoCommits}
      grouping={grouping} onGroupingChange={setGrouping} selectedRunId={selectedRunId}
      onSelectRun={(runId) => { setSelectedRunId(runId); if (runId && !breakdownOpen) setBreakdown(true); }}
      scrollToMinute={scrollToMinute} startOfDayMinutes={boundaryMinutes} language={language} t={t} />
  ) : null;

  return (
    <div className={"page page--agents page--agents-view" + (period === "Week" ? " page--agents-week" : "")} aria-busy={loading}>
      <div className={"week-v2-grid week-v2-grid--calendar week-v2-grid--day agents-view-grid" + (breakdownOpen ? " week-v2-grid--side-open" : "")}>
        <div className="day-split__main">
          {pageHead}
          {main}
        </div>
        {breakdownPanel}
      </div>
      {sshModal}
    </div>
  );
}

