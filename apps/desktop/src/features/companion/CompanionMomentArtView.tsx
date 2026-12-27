import { useId, type CSSProperties } from "react";
import type { CompanionMomentArt, CompanionMomentSlice } from "./companionMomentArt";

/** What the card's color means: a match burns warm, a record or a place is gold, the rest is focus. */
export function companionArtTone(art: CompanionMomentArt): "warm" | "gold" | "focus" {
  if (art.kind === "match") return "warm";
  return art.kind === "hours" || art.kind === "session" ? "focus" : "gold";
}

/**
 * The picture on a Companion card (owner review 2026-12-27). Drawn in code
 * from the card's data. In light it sits straight on the card's tinted ground;
 * in dark it has its own near-black panel.
 */
export function CompanionMomentArtView({ art }: { readonly art: CompanionMomentArt }) {
  return <div className="mart" data-art={art.kind} aria-hidden="true">{renderArt(art)}</div>;
}

function renderArt(art: CompanionMomentArt) {
  switch (art.kind) {
    case "match": return <MatchArt rounds={art.rounds} />;
    case "hours": return <ColumnsArt slices={art.slices} label={(index) => hourLabel(art.startHour + index, art.slices.length)} />;
    case "session": return <ColumnsArt slices={art.slices} wide={art.slices.length <= 8} label={(index) => art.numbered ? String(index + 1) : null} />;
    case "standing": return <StandingArt topPercent={art.topPercent} />;
    case "record": return <RecordArt {...art} />;
    case "first": return <FirstPlaceArt />;
  }
}

const FLAME = "M0 10A9 9 0 0 1-9 1C-9-5-5-8-3.500-12C-1-10.500 0-9 .5-7C2.500-10 2.500-14 1.500-18C7-13.500 9-6 9 1A9 9 0 0 1 0 10Z";

/** Up to four matches stand at full size; five to eight are slimmer and closer. */
export function matchPositions(rounds: number): number[] {
  const count = Math.max(1, Math.min(8, Math.round(rounds)));
  const start = count === 1 ? 58 : count === 2 ? 46 : count === 3 ? 38 : count === 4 ? 30 : 20;
  return Array.from({ length: count }, (_unused, index) => {
    if (index === 0) return start;
    return start + (count <= 4 ? index * 23 : 19 + (index - 1) * (70 / (count - 2)));
  });
}

function MatchArt({ rounds }: { readonly rounds: number }) {
  const id = useId();
  const positions = matchPositions(rounds);
  const scale = positions.length <= 4 ? 1 : 0.62;
  const lit = positions[0];
  return (
    <svg className="mart__svg" viewBox="0 0 128 101">
      <defs>
        <linearGradient id={`${id}-stick`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="mart__stick" stopOpacity=".95" />
          <stop offset="1" className="mart__stick" stopOpacity=".15" />
        </linearGradient>
        <radialGradient id={`${id}-glow`}>
          <stop offset="0" className="mart__glow mart__glow--core" />
          <stop offset=".5" className="mart__glow mart__glow--mid" />
          <stop offset="1" className="mart__glow" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-flame`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="mart__flame-top" />
          <stop offset="1" className="mart__flame-base" />
        </linearGradient>
      </defs>
      <circle className="mart__fade" cx={lit} cy="42" r="52" fill={`url(#${id}-glow)`} />
      {positions.map((x, index) => (
        <g key={index} data-match={index === 0 ? "lit" : "waiting"}>
          <rect x={x - 2.5 * scale} y="58" width={5 * scale} height="46" rx="1" fill={`url(#${id}-stick)`} opacity={index === 0 ? 1 : 0.5} />
          {index > 0 ? (
            <>
              <ellipse className="mart__head" cx={x} cy="53" rx={5.2 * scale} ry="7.5" strokeOpacity={Math.max(0.06, 0.5 - 0.08 * index)} />
              <ellipse cx={x - 1} cy="50" rx={2.6 * scale} ry="3" fill="#fff" opacity={Math.max(0.04, 0.3 - 0.05 * index)} />
            </>
          ) : null}
        </g>
      ))}
      <g className="mart__flame" style={{ transformOrigin: `${lit}px 58px` }}>
        <path d={FLAME} transform={`translate(${lit} 45) scale(1.35)`} fill={`url(#${id}-flame)`} />
      </g>
    </svg>
  );
}

function hourLabel(hour: number, columns: number): string | null {
  const clock = hour % 24;
  return clock % (columns > 14 ? 6 : 3) === 0 ? String(clock) : null;
}

function ColumnsArt({ slices, label, wide = false }: {
  readonly slices: readonly CompanionMomentSlice[];
  readonly label: (index: number) => string | null;
  readonly wide?: boolean;
}) {
  return (
    <div className="mart__columns" data-wide={wide || undefined}>
      {slices.map((slice, index) => {
        const text = label(index);
        return (
          <div className="mart__column" key={index} style={{ animationDelay: `${index * 30}ms` }}>
            <span className="mart__track">
              {slice.drift > 0.01 ? <i className="mart__drift" style={{ height: percent(slice.focus + slice.drift) }} /> : null}
              {slice.focus > 0.01 ? <i className="mart__focus" style={{ height: percent(slice.focus) }} /> : null}
            </span>
            {text ? <span className="mart__label">{text}</span> : null}
          </div>
        );
      })}
    </div>
  );
}

const STANDING_BARS = 44;
/** A bell curve from the lowest focus on the left to the highest on the right. */
const STANDING_HEIGHTS = Array.from({ length: STANDING_BARS }, (_unused, index) => {
  const distance = (index - 20) / 9;
  return 10 + 82 * Math.exp(-(distance * distance) / 2);
});

/** The bar with topPercent of the curve's area at or beyond it. */
export function standingIndex(topPercent: number): number {
  const total = STANDING_HEIGHTS.reduce((sum, height) => sum + height, 0);
  let beyond = 0;
  for (let index = STANDING_BARS - 1; index >= 0; index -= 1) {
    beyond += STANDING_HEIGHTS[index];
    if ((beyond / total) * 100 >= topPercent) return Math.min(STANDING_BARS - 2, index);
  }
  return 0;
}

function StandingArt({ topPercent }: { readonly topPercent: number }) {
  const mine = standingIndex(topPercent);
  return (
    <div className="mart__curve">
      {STANDING_HEIGHTS.map((height, index) => (
        <i key={index} data-place={index === mine ? "me" : index > mine ? "ahead" : undefined}
          style={{ height: percent(index === mine ? 0.62 : height / 100), animationDelay: `${index * 9}ms` }} />
      ))}
    </div>
  );
}

function RecordArt({ days, previousBest, current }: { readonly days: readonly number[]; readonly previousBest: number; readonly current: number }) {
  // The new run is the tallest; everything else is measured against it.
  const scale = (seconds: number) => percent(0.86 * Math.min(1, Math.max(0, seconds) / Math.max(1, current)));
  return (
    <div className="mart__record">
      {days.map((seconds, index) => <i key={index} style={{ height: scale(seconds), animationDelay: `${index * 14}ms` }} />)}
      <i data-place="me" style={{ height: scale(current) }} />
      {previousBest > 0 ? <span className="mart__best" style={{ bottom: scale(previousBest) }} /> : null}
    </div>
  );
}

const FIRST_PLACE_HEIGHTS = [16.9, 30.4, 40.2, 48.4, 56, 65, 72.4, 78, 68.5, 60, 52.2, 44.6, 35.2, 24];
const FIRST_PLACE_INDEX = 7;

function FirstPlaceArt() {
  return (
    <div className="mart__beams">
      {FIRST_PLACE_HEIGHTS.map((height, index) => (
        <i key={index} data-place={index === FIRST_PLACE_INDEX ? "me" : undefined}
          style={{ "--h": `${height}%`, animationDelay: `${index * 35}ms` } as CSSProperties} />
      ))}
    </div>
  );
}

function percent(share: number): string {
  return `${Math.round(share * 1000) / 10}%`;
}
