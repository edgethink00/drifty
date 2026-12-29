import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { MouseEvent } from "react";
import type { AppIconMap } from "@drifty/domain";
import { formatLocalizedCompactDurationFromSeconds, formatLocalizedShortDurationFromSeconds } from "../../lib/formatting";
import { useLocalization, type DisplayLanguage } from "../localization/LocalizationContext";
import type { HoverCardAnchor } from "../../components/hoverCardAnchor";
import { CompactClassificationHoverCard } from "./HoverCards";
import type { CompactClassificationBreakdownRow, CompactClassificationHoverState } from "./HoverCards";
import { formatCompactBarLabel } from "./compactChartLabels";
import { tweenCompactBar } from "./compactChartTween";

type CompactClassificationEntry = {
  readonly totalSeconds: number;
  readonly ratio: number;
};

type CompactClassificationBarProps<TEntry extends CompactClassificationEntry> = {
  readonly title: string;
  readonly ariaLabel: string;
  readonly entries: TEntry[];
  readonly totalSeconds: number;
  readonly getKey: (entry: TEntry) => string;
  readonly getLabel: (entry: TEntry) => string;
  readonly getColor: (entry: TEntry) => string;
  readonly getDotClassName: (entry: TEntry) => string;
  readonly getAppBreakdown: (entry: TEntry) => CompactClassificationBreakdownRow[];
  readonly appIcons: AppIconMap;
  readonly visibleLimit?: number;
  readonly language?: DisplayLanguage;
};

export function CompactClassificationBar<TEntry extends CompactClassificationEntry>({
  title,
  ariaLabel,
  entries,
  totalSeconds,
  getKey,
  getLabel,
  getColor,
  getDotClassName,
  getAppBreakdown,
  appIcons,
  visibleLimit = 3,
  language: languageOverride,
}: CompactClassificationBarProps<TEntry>) {
  const { effectiveLanguage, t } = useLocalization();
  const language = languageOverride ?? effectiveLanguage;
  const [hoveredSegment, setHoveredSegment] = useState<CompactClassificationHoverState | null>(null);
  const activeEntries = entries.filter((entry) => entry.totalSeconds > 0);
  const summaryEntries = activeEntries.length > 0 ? activeEntries : entries;
  // One more than fits is named in place; past that the last row adds up the rest, so the rows total the bar.
  const listedEntries = summaryEntries.slice(0, summaryEntries.length === visibleLimit + 1 ? visibleLimit + 1 : visibleLimit);
  const restEntries = summaryEntries.slice(listedEntries.length);
  const restSeconds = restEntries.reduce((sum, entry) => sum + entry.totalSeconds, 0);
  const barLabel = formatCompactBarLabel(title, entries, getLabel, language);

  // Tween each segment's width from the previous period's share (see
  // compactChartTween). Keyed by title so the Day and Week category bars share
  // one memory and morph into each other across the remount on period switch.
  const segmentEls = useRef(new Map<string, HTMLSpanElement | null>());
  useLayoutEffect(() => {
    tweenCompactBar(
      `compact-bar:${title}`,
      entries.map((entry) => ({
        key: getKey(entry),
        el: segmentEls.current.get(getKey(entry)) ?? null,
        value: `${entry.ratio * 100}%`,
      })),
    );
  });

  function showSegmentHover(entry: TEntry, anchor: HoverCardAnchor) {
    setHoveredSegment({
      label: getLabel(entry),
      durationLabel: formatLocalizedShortDurationFromSeconds(entry.totalSeconds, language),
      shareLabel: `${Math.round(entry.ratio * 100)}%`,
      dotClassName: getDotClassName(entry),
      color: getColor(entry),
      appBreakdown: getAppBreakdown(entry),
      anchor,
    });
  }

  return (
    <div className="flow-compact-split-chart__panel" aria-label={ariaLabel}>
      <div className="flow-compact-split-chart__head">
        <span className="label-mono">{title}</span>
        <strong>{formatLocalizedCompactDurationFromSeconds(totalSeconds, language)}</strong>
      </div>
      <div className="flow-compact-split-chart__bar" role="img" aria-label={barLabel}>
        {entries.map((entry) => (
          <span
            key={getKey(entry)}
            ref={(el) => { segmentEls.current.set(getKey(entry), el); }}
            className="flow-compact-split-chart__segment"
            style={{ width: `${entry.ratio * 100}%`, background: getColor(entry) }}
            title={`${getLabel(entry)} · ${formatLocalizedShortDurationFromSeconds(entry.totalSeconds, language)} · ${Math.round(entry.ratio * 100)}%`}
            onMouseEnter={(event: MouseEvent<HTMLSpanElement>) => showSegmentHover(entry, { element: event.currentTarget, placement: "below" })}
            onMouseLeave={() => setHoveredSegment(null)}
          />
        ))}
      </div>
      <div className="flow-compact-split-chart__legend" aria-hidden="true">
        {listedEntries.map((entry) => (
          <span className="flow-compact-split-chart__legend-item" key={getKey(entry)} style={{ "--share": entry.ratio, "--share-color": getColor(entry) } as CSSProperties}>
            <span className="flow-compact-split-chart__swatch" style={{ background: getColor(entry) }} />
            <span className="flow-compact-split-chart__legend-label">{getLabel(entry)}</span>
            <span className="flow-compact-split-chart__legend-value">{formatLocalizedShortDurationFromSeconds(entry.totalSeconds, language)}</span>
            <span className="bd-share">{Math.round(entry.ratio * 100)}%</span>
          </span>
        ))}
        {restSeconds > 0 ? (
          <span className="flow-compact-split-chart__legend-item flow-compact-split-chart__legend-item--others" style={{ "--share": restSeconds / Math.max(1, totalSeconds) } as CSSProperties}>
            <span className="flow-compact-split-chart__swatch" />
            <span className="flow-compact-split-chart__legend-label">{t("dashboard.today.legendOthers", { count: restEntries.length })}</span>
            <span className="flow-compact-split-chart__legend-value">{formatLocalizedShortDurationFromSeconds(restSeconds, language)}</span>
            <span className="bd-share">{Math.round((restSeconds / Math.max(1, totalSeconds)) * 100)}%</span>
          </span>
        ) : null}
      </div>
      {hoveredSegment ? <CompactClassificationHoverCard hover={hoveredSegment} appIcons={appIcons} language={language} /> : null}
    </div>
  );
}
