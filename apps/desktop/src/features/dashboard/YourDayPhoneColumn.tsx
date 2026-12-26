import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { logicalDayStartMs } from "@drifty/domain";
import { formatLocalizedCompactDurationFromSeconds } from "../../lib/formatting";
import { moveFlowHoverCardToPointer } from "../flow-chart/FlowChartHoverCards";
import { useLocalization } from "../localization/LocalizationContext";
import { isWindowsHost } from "../onboarding/cliInstall";
import type { PhoneTimeBlock } from "../phone-time/phoneFlowCells";
import { PhoneFlowHoverCard, type PhoneFlowHoverState } from "../phone-time/PhoneFlowHoverCard";
import { phoneTimeDurationLabel, phoneTimeRangeLabel } from "../phone-time/phoneTimeFormat";
import { DAY_MINUTES, LANE_ONE_LINE_PX } from "./yourDayLaneNotes";

/*
 * Your Day's device columns (owner decisions 2026-12-07): the computer's cards and the iPhone's
 * time side by side, each at its own time, in place of the flow chart on a day the iPhone sent
 * time for. The iPhone's blocks are display only, as in the chart: approximate, never an activity.
 */

/** The least a block is drawn at, so a five-minute one can still be pointed at. */
const MIN_BLOCK_PX = 4;

export type PhoneBlockPlace = { readonly block: PhoneTimeBlock; readonly top: number; readonly height: number };

/** Each block at its own time on the lane's scale, in time order. A block too short for its length
 *  on one line is raised to that line only where the next block leaves the room. */
export function phoneBlockPlaces(blocks: readonly PhoneTimeBlock[], day: string, startOfDayMinutes: number, height: number): PhoneBlockPlace[] {
  if (height <= 0) return [];
  const dayStartMs = logicalDayStartMs(day, startOfDayMinutes);
  const px = (iso: string) => Math.min(Math.max((Date.parse(iso) - dayStartMs) / 60_000, 0), DAY_MINUTES) / DAY_MINUTES * height;
  const spans = blocks
    .map((block) => ({ block, top: px(block.startedAt), bottom: px(block.endedAt) }))
    .filter(({ top, bottom }) => bottom > top)
    .sort((a, b) => a.top - b.top);
  return spans.map(({ block, top, bottom }, index) => {
    const room = (spans[index + 1]?.top ?? height) - top;
    const exact = bottom - top;
    return { block, top, height: room >= LANE_ONE_LINE_PX ? Math.max(exact, LANE_ONE_LINE_PX) : Math.max(exact, MIN_BLOCK_PX) };
  });
}

type PhoneCardState = PhoneFlowHoverState & { readonly pinned: boolean };

export function YourDayPhoneColumn({ blocks, day, startOfDayMinutes, height, onPin }: {
  readonly blocks: readonly PhoneTimeBlock[];
  readonly day: string;
  readonly startOfDayMinutes: number;
  /** The lane's height in pixels (0 before it is measured). */
  readonly height: number;
  /** Keeping an iPhone card open closes the open activity, so one thing is selected at a time. */
  readonly onPin: () => void;
}) {
  const { effectiveLanguage, t } = useLocalization();
  const places = useMemo(() => phoneBlockPlaces(blocks, day, startOfDayMinutes, height), [blocks, day, startOfDayMinutes, height]);
  // The chart's iPhone card while pointing or focused, kept open by a click.
  const [card, setCard] = useState<PhoneCardState | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (card) moveFlowHoverCardToPointer(cardRef.current, card.x, card.y);
  }, [card]);
  const shown = card !== null;
  useEffect(() => {
    if (!shown) return undefined;
    const close = () => setCard(null);
    const closeOutside = (event: PointerEvent) => {
      if (!(event.target instanceof Element && event.target.closest(".your-day-phone-block"))) close();
    };
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    window.addEventListener("pointerdown", closeOutside);
    window.addEventListener("keydown", closeOnEscape);
    // Scrolling would leave the card behind its block.
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("pointerdown", closeOutside);
      window.removeEventListener("keydown", closeOnEscape);
      window.removeEventListener("scroll", close, true);
    };
  }, [shown]);
  const follow = (block: PhoneTimeBlock, x: number, y: number) => setCard((current) => (current?.pinned ? current : { block, x, y, pinned: false }));
  const leave = () => setCard((current) => (current?.pinned ? current : null));
  const beside = (target: HTMLElement) => {
    const rect = target.getBoundingClientRect();
    return { x: rect.left, y: rect.top };
  };

  return <>
    {places.map(({ block, top, height: blockHeight }) => {
      const selected = Boolean(card?.pinned && card.block === block);
      return (
        <button key={block.startedAt} type="button" className="your-day-phone-block" style={{ top, height: blockHeight }}
          aria-pressed={selected}
          aria-label={t("dashboard.today.phoneTimeCell", {
            label: block.label.trim() || t("dashboard.today.phoneTimeDefaultGroup"),
            range: phoneTimeRangeLabel(block, effectiveLanguage),
            duration: phoneTimeDurationLabel(block, effectiveLanguage),
          })}
          onMouseEnter={(event) => follow(block, event.clientX, event.clientY)}
          onMouseMove={(event) => follow(block, event.clientX, event.clientY)}
          onMouseLeave={leave}
          onFocus={(event) => {
            if (!event.currentTarget.matches(":focus-visible")) return;
            const { x, y } = beside(event.currentTarget);
            follow(block, x, y);
          }}
          onBlur={() => setCard(null)}
          onClick={(event) => {
            if (selected) { setCard(null); return; }
            onPin();
            // A key press has no pointer position.
            const { x, y } = event.detail === 0 ? beside(event.currentTarget) : { x: event.clientX, y: event.clientY };
            setCard({ block, x, y, pinned: true });
          }}>
          {blockHeight >= LANE_ONE_LINE_PX
            ? <span className="your-day-length">{formatLocalizedCompactDurationFromSeconds(block.minutes * 60, effectiveLanguage)}</span>
            : null}
        </button>
      );
    })}
    {card ? createPortal(<PhoneFlowHoverCard hover={card} cardRef={cardRef} />, document.body) : null}
  </>;
}

/** Names the two columns in the band over the timeline. */
export function YourDayDeviceHeads() {
  const { t } = useLocalization();
  return (
    <span className="your-day-device-heads">
      <span className="your-day-device-head">
        <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="3" width="12" height="8" rx="1.2" /><path d="M1 13h14" /></svg>
        <span>{isWindowsHost() ? "PC" : "Mac"}</span>
      </span>
      <span className="your-day-device-head">
        <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="4.5" y="1.5" width="7" height="13" rx="1.6" /><path d="M7 12.4h2" /></svg>
        <span>{t("dashboard.today.phoneTime")}</span>
      </span>
    </span>
  );
}
