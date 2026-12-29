import { useActivityInspection } from "./ActivityInspectionContext";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { activitySecondsWithinInterval, isSystemSurfaceApp, logicalDayStartMs, logicalMinuteOfDay, ownDeviceTime, type AppIconMap, type ClassificationOptions, type ActivitySegment } from "@drifty/domain";
import { CATEGORY_COLORS, PRODUCTIVITY_COLORS } from "../../lib/activityLabels";
import { formatLocalizedCalendarMinuteLabel, formatLocalizedCompactDurationFromSeconds } from "../../lib/formatting";
import { useActivityLabels } from "../activity-labels/ActivityLabelsContext";
import { noteMergedBlockTitleRequests } from "../activity-labels/mergedBlockTitleStore";
import type { FlowColorMode } from "../flow-chart/FlowChartTypes";
import { legendBlockMatcher, type FlowLegendInteraction } from "../flow-chart/FlowChartLegend";
import { NO_PROJECT_COLOR, type ProjectLegendEntry } from "../flow-chart/projectFlowView";
import type { DisplayLanguage } from "../localization/languagePreference";
import { localizedExcludedIdentityLabel } from "../localization/activityTranslations";
import { useLocalization } from "../localization/LocalizationContext";
import { levelFor } from "../productivity-levels/productivityLevelView";
import { useProductivityLevels } from "../settings/categoryCustomizationStore";
import { weekNextBlockTopMinutes } from "./weekCardBlocks";
import { buildYourDayLaneEvents } from "./yourDayLaneEvents";
import type { WeekCalendarEvent } from "./weekCalendar";
import { WeekCalendarIdentityIcon } from "./WeekDashboard";
import { LaneNotes, type LaneNotesProps, type LaneComputers, type LaneInteract, type LaneItem, type LaneRange } from "./yourDayLaneNotes";
import { computerColumnId, isComputerColumn, type DayColumnId } from "./dayColumns";
import { DAY_COLUMN_DEVICE, columnStyle } from "./YourDayColumns";
import { YourDayPhoneColumn } from "./YourDayPhoneColumn";
import type { PhoneTimeBlock } from "../phone-time/phoneFlowCells";
import type { FlowBlockHoverGroup } from "../flow-chart/flowHoverGroups";
import { buildFlowHoverOverlaySegments } from "../flow-chart/flowHoverOverlay";

/*
 * The day's timeline cards beside the hours-down chart. The blocks are the
 * Week model's canonical blocks arranged by card (weekCardBlocks.ts), so Day
 * and Week show the same blocks with the same names; a block without a card
 * is named by its app, as in Week. Day also keeps a short block that touches
 * nothing once it clears 40% of the short bar, which Week leaves out; the
 * notes column (yourDayLaneNotes.tsx) draws the blocks at their exact times
 * and gives such a block its line where the lane has room. Pointing at an entry lights its cells;
 * clicking it opens the activity through a cell of its time, so the surfaces
 * share one editor.
 */

type LaneHighlightStyle = CSSProperties & { "--flow-hover-hour": number; "--flow-hover-row": number; "--flow-hover-row-span": number };

/** What the lane and its title read: the day's blocks and how to colour them. */
export type YourDayLaneSource = {
  readonly day: string;
  readonly segments: readonly ActivitySegment[];
  readonly classificationOptions: ClassificationOptions;
  readonly startOfDayMinutes: number;
  readonly colorMode: FlowColorMode;
  readonly projectBySegmentId: ReadonlyMap<string, string | null>;
  readonly projectLegend?: readonly ProjectLegendEntry[];
  readonly historySegmentId?: string;
  /** The segments are one computer's, drawn in a column of its own. */
  readonly computer?: boolean;
  /** The synced computers' names, to mark their cards while every computer shares a column. */
  readonly deviceLabelById?: ReadonlyMap<string, string>;
};

type YourDayCardLaneProps = YourDayLaneSource & {
  readonly appIcons: AppIconMap;
  readonly highlightedGroup?: FlowBlockHoverGroup | null;
  readonly legendHover?: FlowLegendInteraction | null;
  /** The iPhone's and iPad's time, each in a column of its own. */
  readonly deviceBlocks?: readonly PhoneTimeBlock[];
  /** The columns the person keeps on screen (dayColumns.ts). */
  readonly columns?: readonly DayColumnId[];
  /** Each computer's cards in a column of its own (dayColumns.ts). */
  readonly split?: boolean;
  readonly movingColumn?: DayColumnId | null;
  /** Opens the activity card for the cell at this minute of day, when the chart has one. */
  readonly onOpenMinute: (minuteOfDay: number, target: HTMLElement) => void;
};

/** The chart's cell length; the lane highlights cells in these steps. */
const CELL_MINUTES = 4;
const DAY_MINUTES = 24 * 60;

const ACTIVITY_ONLY: readonly DayColumnId[] = ["activity"];
const NO_BLOCKS: readonly PhoneTimeBlock[] = [];
const rangesKey = (ranges: readonly LaneRange[]) => ranges.map((range) => range.start + "-" + range.end).join(",");

/** "9:30 AM–11:00 AM" as "9:30–11:00 AM", "오전 9:30–오전 11:00" as "오전 9:30–11:00": a word both ends share is written once. */
export function compactClockRange(start: string, end: string): string {
  const a = start.split(" ");
  const b = end.split(" ");
  const word = (value: string | undefined) => value !== undefined && !/\d/.test(value);
  if (a.length > 1 && b.length > 1 && word(a[a.length - 1]) && a[a.length - 1] === b[b.length - 1]) return a.slice(0, -1).join(" ") + "–" + end;
  if (a.length > 1 && b.length > 1 && word(a[0]) && a[0] === b[0]) return start + "–" + b.slice(1).join(" ");
  return start + "–" + end;
}

/** An unnamed stretch on the lock screen reads as what it is, not as the loginwindow process. */
const SCREEN_LOCKED: Record<DisplayLanguage, string> = {
  en: "Screen locked",
  ko: "화면 잠김",
  es: "Pantalla bloqueada",
  ja: "画面ロック中",
  "pt-BR": "Tela bloqueada",
  "zh-Hans": "屏幕已锁定",
  fr: "Écran verrouillé",
  de: "Bildschirm gesperrt",
};

/** A computer with less of a card than this is not named on it. */
const SOURCE_MIN_SHARE = 0.1;

/** Whose records a card holds, on a day with another computer's. */
function useComputerSources(segments: readonly ActivitySegment[], labels: ReadonlyMap<string, string> | undefined) {
  const { t } = useLocalization();
  return useMemo(() => {
    const byId = new Map(segments.map((segment) => [segment.id, segment]));
    if (!labels || !segments.some((segment) => segment.deviceId)) return undefined;
    return (event: WeekCalendarEvent, dayStartMs: number): LaneComputers => {
      const start = dayStartMs + event.topMinutes * 60_000;
      const seconds = new Map<string, number>();
      for (const id of event.segmentIds) {
        const segment = byId.get(id);
        if (segment) seconds.set(segment.deviceId || "", (seconds.get(segment.deviceId || "") ?? 0) + activitySecondsWithinInterval(segment, start, start + event.durationMinutes * 60_000));
      }
      const total = [...seconds.values()].reduce((sum, value) => sum + value, 0);
      const held = [...seconds].filter(([, value]) => value >= total * SOURCE_MIN_SHARE).sort((a, b) => b[1] - a[1]).map(([id]) => id);
      return {
        names: held.map((id) => (id ? labels.get(id) ?? t("dashboard.week.inspector.syncedMac") : t("dashboard.thisMac"))),
        synced: held.some(Boolean),
      };
    };
  }, [labels, segments, t]);
}

/** One computer's cards, in a column of its own. */
function ComputerLane({ source, children }: { readonly source: YourDayLaneSource; readonly children: (items: LaneItem[]) => ReactNode }) {
  return <>{children(useLaneItems(source))}</>;
}

function useLaneItems({ day, segments, classificationOptions, startOfDayMinutes, colorMode, projectBySegmentId, projectLegend, historySegmentId, computer = false, deviceLabelById }: YourDayLaneSource): LaneItem[] {
  const { effectiveLanguage, t } = useLocalization();
  const productivityLevels = useProductivityLevels();
  const activityLabels = useActivityLabels();
  const events = useMemo(
    () => buildYourDayLaneEvents({ day, segments, classificationOptions, startOfDayMinutes, activityLabels, revealSegmentId: historySegmentId, computer }),
    [activityLabels, classificationOptions, computer, day, historySegmentId, segments, startOfDayMinutes],
  );
  // Merged blocks still called by one card's name wait for a name of their own.
  useEffect(() => {
    // One computer's share of a merged block is not asked about again.
    if (!events.names || computer) return;
    noteMergedBlockTitleRequests(day, [...events.names.values()].flatMap((name) => (name.retitle && !name.retitled ? [name.retitle] : [])));
  }, [computer, day, events]);
  const sources = useComputerSources(segments, computer ? undefined : deviceLabelById);
  return useMemo(() => {
    const projectColorById = new Map((projectLegend ?? []).flatMap((entry) => (entry.projectId ? [[entry.projectId, entry.color] as const] : [])));
    const dominantProject = (event: WeekCalendarEvent): string | null => {
      const byProject = new Map<string | null, number>();
      for (const id of event.segmentIds) {
        const projectId = projectBySegmentId.get(id) ?? null;
        byProject.set(projectId, (byProject.get(projectId) ?? 0) + 1);
      }
      return [...byProject.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    };
    const tone = (event: WeekCalendarEvent, projectId: string | null): string => {
      if (colorMode === "project") return (projectId && projectColorById.get(projectId)) || NO_PROJECT_COLOR;
      if (colorMode === "productivity") return levelFor(event.category, event.productivity, productivityLevels)?.color ?? PRODUCTIVITY_COLORS[event.productivity];
      return CATEGORY_COLORS[event.category];
    };
    const dayStartMs = logicalDayStartMs(day, startOfDayMinutes);
    const clock = (minute: number) => formatLocalizedCalendarMinuteLabel(day, minute, effectiveLanguage, startOfDayMinutes);
    // Windows still open, whose names are on their way (useActivityBlockLabels).
    const openWindows = activityLabels?.namesExpected ? activityLabels.openWindows ?? [] : [];
    return events.events.flatMap((event) => {
      const top = event.topMinutes;
      const bottom = top + event.durationMinutes;
      if (bottom <= 0 || top >= DAY_MINUTES) return [];
      // As in Week, a block ends where the next one starts, so blocks never overlap.
      const nextTop = events.names ? weekNextBlockTopMinutes(events.events, event) : null;
      const drawnTop = Math.max(top, 0);
      const drawnBottom = Math.max(drawnTop, Math.min(bottom, nextTop ?? Infinity, DAY_MINUTES));
      const blockName = events.names?.get(event.id);
      const name = blockName?.label ?? null;
      // The lock screen reads as what it is, also when a card named its process ("Loginwindow session").
      const lead = event.identities[0];
      const locked = Boolean(lead && isSystemSurfaceApp(lead.appName));
      const workLabel = locked ? null : name?.display ?? null;
      // Unnamed: the leading app or site, as the icon beside it shows.
      const title = workLabel?.title ?? (locked ? SCREEN_LOCKED[effectiveLanguage] : lead?.label || event.appName);
      const timeLabel = clock(top) + "–" + clock(bottom);
      const openMinute = name?.block.card ? Math.max(top, Math.floor((name.block.card.startMs - dayStartMs) / 60_000)) : top;
      const pending = !workLabel && openWindows.some((window) => window.startMs < dayStartMs + drawnBottom * 60_000 && window.endMs > dayStartMs + drawnTop * 60_000);
      const projectId = colorMode === "project" ? dominantProject(event) : null;
      const item: LaneItem = {
        event,
        top,
        bottom,
        drawnTop,
        drawnBottom,
        title,
        description: workLabel?.description?.trim() || null,
        named: Boolean(workLabel),
        origin: workLabel?.origin,
        tone: tone(event, projectId),
        projectId,
        timeLabel,
        clockRange: compactClockRange(clock(drawnTop), clock(drawnBottom)),
        hoverTitle: [timeLabel, title, ...event.identities.slice(0, 3).map((identity) => localizedExcludedIdentityLabel(identity, t))].join("\n"),
        openMinute,
        label: name,
        pending,
        // A block with a name of its own counts nothing; one still waiting counts what its card leaves out.
        more: workLabel && !blockName?.retitled ? blockName?.others : undefined,
        computers: sources?.(event, dayStartMs),
      };
      return [item];
    });
  }, [activityLabels, colorMode, day, effectiveLanguage, events, productivityLevels, projectBySegmentId, projectLegend, sources, startOfDayMinutes, t]);
}

export function YourDayCardLane({ appIcons, onOpenMinute, highlightedGroup = null, legendHover = null, deviceBlocks = NO_BLOCKS, columns = ACTIVITY_ONLY, split = false, movingColumn = null, ...shared }: YourDayCardLaneProps) {
  const { effectiveLanguage, t } = useLocalization();
  const inspection = useActivityInspection();
  // Split, each computer's column reads its own records at their full length.
  const byComputer = useMemo(() => {
    if (!split) return null;
    const groups = new Map<string, ActivitySegment[]>([["", []]]);
    for (const segment of shared.segments) {
      const id = segment.deviceId || "";
      const group = groups.get(id);
      if (group) group.push(segment);
      else groups.set(id, [segment]);
    }
    return new Map([...groups].map(([id, group]) => [id ? computerColumnId(id) : "activity", ownDeviceTime(group)] as const));
  }, [shared.segments, split]);
  const source: YourDayLaneSource = byComputer ? { ...shared, segments: byComputer.get("activity") ?? [], computer: true } : shared;
  const items = useLaneItems(source);
  const productivityLevels = useProductivityLevels();
  const matchesLegend = legendBlockMatcher(legendHover, source.colorMode, productivityLevels);
  const { day, startOfDayMinutes } = source;
  // The entry under the pointer lights its cells, the way the cells' own
  // hover lights a run; the highlight is the chart's. A piece of
  // work lights every range it covers.
  const [hovered, setHovered] = useState<readonly LaneRange[] | null>(null);
  const highlightSegments = useMemo(() => {
    if (!hovered) return [];
    const minutes = new Set<number>();
    for (const range of hovered) {
      const start = Math.max(range.start, 0);
      const end = Math.min(range.end, DAY_MINUTES);
      for (let minute = Math.floor(start / CELL_MINUTES) * CELL_MINUTES; minute < end; minute += CELL_MINUTES) minutes.add((minute + startOfDayMinutes) % DAY_MINUTES);
    }
    return buildFlowHoverOverlaySegments({ blocks: [...minutes].map(minuteOfDay => ({ minuteOfDay })) }, CELL_MINUTES, startOfDayMinutes);
  }, [hovered, startOfDayMinutes]);
  // Cards are placed by the lane's height in pixels, and shed their name when too short for it.
  const laneRef = useRef<HTMLDivElement>(null);
  const [laneHeight, setLaneHeight] = useState(0);
  useLayoutEffect(() => {
    const element = laneRef.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    // Card positions share the chart's layout pixels, including in the scaled
    // onboarding picture; the visual transform must not shorten them again.
    const measure = () => setLaneHeight(element.clientHeight || element.getBoundingClientRect().height);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const scroller = laneRef.current?.closest(".flow-chart-scroll-area");
    if (!scroller) return;
    const clear = () => {
      if (!laneRef.current?.contains(document.activeElement)) setHovered(null);
    };
    scroller.addEventListener("scroll", clear, { passive: true });
    return () => scroller.removeEventListener("scroll", clear);
  }, []);

  // Which card is open, by its own time: a record crossing a card's edge
  // belongs to both cards, so the chart's group alone would mark two.
  const [openedRanges, setOpenedRanges] = useState<string | null>(null);
  useEffect(() => { if (!highlightedGroup) setOpenedRanges(null); }, [highlightedGroup]);
  const open = (items: readonly LaneItem[], column: DayColumnId, logicalMinute: number, target: HTMLElement, ranges: readonly LaneRange[] = []) => {
    setOpenedRanges(column + rangesKey(ranges));
    // The panel's log describes the card that was clicked, not just the chart cell it opens through.
    const item = items.find((entry) => ranges.some((range) => range.start === entry.top && range.end === entry.bottom));
    const dayStartMs = logicalDayStartMs(day, startOfDayMinutes);
    inspection.laneSelection.current = item ? {
      label: item.label ?? null,
      stretch: { startMs: dayStartMs + item.top * 60_000, endMs: dayStartMs + item.bottom * 60_000, segmentIds: item.event.segmentIds, computer: byComputer !== null },
      atMs: Date.now(),
      event: item.event,
      projectBySegmentId: source.projectBySegmentId,
    } : null;
    onOpenMinute((((logicalMinute + startOfDayMinutes) % 1440) + 1440) % 1440, target);
  };
  // A card belongs to a chart block when they share records within the card's time.
  const holdsGroup = (item: LaneItem, group: FlowBlockHoverGroup) =>
    item.event.segmentIds.some(id => group.segmentIds.includes(id))
    && group.blocks.some(block => {
      const minute = logicalMinuteOfDay(block.minuteOfDay, startOfDayMinutes);
      return minute < item.bottom && minute + CELL_MINUTES > item.top;
    });
  const interactIn = (items: readonly LaneItem[], column: DayColumnId): LaneInteract => (ranges, openAt) => ({
    "data-flow-highlighted": Boolean(highlightedGroup && items.some(item =>
      ranges.some(range => range.start === item.top && range.end === item.bottom)
      && holdsGroup(item, highlightedGroup)
    )),
    "data-lane-selected": (highlightedGroup !== null && openedRanges === column + rangesKey(ranges)) || undefined,
    onClick: (click) => open(items, column, openAt, click.currentTarget, ranges),
    onMouseEnter: () => setHovered(ranges),
    onMouseLeave: () => setHovered(null),
    onFocus: () => setHovered(ranges),
    onBlur: () => setHovered(null),
  });
  const icon = (item: LaneItem, className: string) => {
    const identity = item.event.identities[0];
    return identity ? (
      <span className={className} aria-hidden="true">
        <WeekCalendarIdentityIcon appIcons={appIcons} identity={identity} />
      </span>
    ) : null;
  };
  const notesOf = (items: readonly LaneItem[], column: DayColumnId): LaneNotesProps => ({
    items,
    interact: interactIn(items, column),
    matchesLegend: matchesLegend && (item => matchesLegend({ ...item.event, projectId: item.projectId })),
    duration: (minutes) => formatLocalizedCompactDurationFromSeconds(minutes * 60, effectiveLanguage),
    icon,
    height: laneHeight,
    historySegmentId: source.historySegmentId,
    naming: { chip: t("dashboard.today.laneNaming"), note: t("dashboard.today.laneNamingNote") },
  });

  return (
    <>
      {highlightSegments.map((segment) => {
        const style: LaneHighlightStyle = { "--flow-hover-hour": segment.hourIndex, "--flow-hover-row": segment.rowIndex, "--flow-hover-row-span": segment.rowSpan };
        return <span aria-hidden="true" className="flow-hover-group-highlight" key={segment.hourIndex + ":" + segment.rowIndex} style={style} />;
      })}
      <div ref={laneRef} className="your-day-lane your-day-lane--notes" data-split={split || undefined}>
        {columns.includes("activity") ? <LaneNotes {...notesOf(items, "activity")} /> : null}
      </div>
      {columns.map((column) => {
        if (isComputerColumn(column)) {
          return (
            <div key={column} className="your-day-lane your-day-lane--notes your-day-lane--device your-day-lane--computer" data-column={column} data-split
              data-moving={movingColumn === column || undefined} style={columnStyle(column)}>
              <ComputerLane source={{ ...shared, segments: byComputer?.get(column) ?? [], computer: true }}>
                {(own) => <LaneNotes {...notesOf(own, column)} />}
              </ComputerLane>
            </div>
          );
        }
        const device = DAY_COLUMN_DEVICE[column];
        return device ? (
          <YourDayPhoneColumn key={column} column={column} blocks={deviceBlocks.filter((block) => block.device === device)}
            day={day} startOfDayMinutes={startOfDayMinutes} height={laneHeight} onPin={inspection.dismissSelection} />
        ) : null;
      })}
    </>
  );
}

/** Name the activity column without turning its block count into a metric. */
export function YourDayLaneTitle() {
  const { t } = useLocalization();
  return <span className="your-day-lane-title">{t("dashboard.today.laneActivity")}</span>;
}
