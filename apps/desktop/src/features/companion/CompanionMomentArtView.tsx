import { useId, type CSSProperties } from "react";
import type { CompanionMomentArt } from "./companionMomentArt";

/** What the card's color means: a fire or a sun is warm, a record or a place is gold. */
export function companionArtTone(art: CompanionMomentArt): "warm" | "gold" {
  return art.kind === "match" || art.kind === "session" || art.kind === "sun" ? "warm" : "gold";
}

/**
 * The picture on a Companion card (owner review 2026-12-28): one lit object
 * per card, drawn in code. In light it sits straight on the card's tinted
 * ground; in dark it has its own near-black panel.
 */
export function CompanionMomentArtView({ art }: { readonly art: CompanionMomentArt }) {
  return <div className="mart" data-art={art.kind} aria-hidden="true">{renderArt(art)}</div>;
}

function renderArt(art: CompanionMomentArt) {
  switch (art.kind) {
    case "match": return <MatchArt rounds={art.rounds} />;
    case "session": return <SessionArt rounds={art.rounds} />;
    case "sun": return <SunArt hours={art.hours} />;
    case "record": return <RecordArt previousBest={art.previousBest} current={art.current} />;
    case "standing": return <StandingArt />;
    case "first": return <FirstPlaceArt />;
  }
}

/** Two decimals keep the markup short; the pictures are 150px wide. */
const at = (value: number) => Math.round(value * 100) / 100;

function MatchDefs({ id }: { readonly id: string }) {
  return (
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
  );
}

/** The light around a sun, a star or a summit, and the object's own shading. */
function SkyDefs({ id }: { readonly id: string }) {
  return (
    <defs>
      <radialGradient id={`${id}-halo`}>
        <stop offset="0" className="mart__halo" stopOpacity=".62" />
        <stop offset=".45" className="mart__halo" stopOpacity=".17" />
        <stop offset="1" className="mart__halo" stopOpacity="0" />
      </radialGradient>
      <linearGradient id={`${id}-orb`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" className="mart__hi" />
        <stop offset="1" className="mart__lo" />
      </linearGradient>
    </defs>
  );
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
      <MatchDefs id={id} />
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

/** Where each burned match stands and how big its flame is; a round without focus keeps an ember. */
export function sessionMatches(rounds: readonly number[]): { x: number; flame: number }[] {
  const shares = rounds.slice(0, 8);
  const crowded = shares.length > 4;
  const gap = crowded ? 14 : 28;
  const start = crowded ? 69 - ((shares.length - 1) * gap) / 2 : 68 - ((shares.length - 1) * gap) / 2;
  return shares.map((share, index) => {
    const focus = Math.min(1, Math.max(0, share));
    return { x: start + index * gap, flame: at(crowded ? 0.28 + 0.44 * focus : 0.35 + 0.8 * focus) };
  });
}

function SessionArt({ rounds }: { readonly rounds: readonly number[] }) {
  const id = useId();
  const matches = sessionMatches(rounds);
  return (
    <svg className="mart__svg" viewBox="0 0 150 118">
      <MatchDefs id={id} />
      {matches.map(({ x }) => <circle className="mart__fade" key={x} cx={x} cy="50" r="34" fill={`url(#${id}-glow)`} opacity={matches.length > 4 ? 0.45 : 0.75} />)}
      {matches.map(({ x, flame }, index) => (
        <g key={x} data-match="burned">
          <rect x={x - 2.5} y="64" width="5" height="56" rx="1" fill={`url(#${id}-stick)`} />
          <g className="mart__flame" style={{ transformOrigin: `${x}px 67px`, animationDelay: `${250 + index * 140}ms` }}>
            <path d={FLAME} transform={`translate(${x} ${at(67 - 8 * flame)}) scale(${flame})`} fill={`url(#${id}-flame)`} />
          </g>
        </g>
      ))}
    </svg>
  );
}

const HORIZON = 70;
const SUN_RADIUS = { 3: 23, 5: 27, 8: 31 } as const;

/** One ripple under the sun for each hour. */
function SunArt({ hours }: { readonly hours: 3 | 5 | 8 }) {
  const id = useId();
  const radius = SUN_RADIUS[hours];
  const gap = 37 / hours;
  return (
    <svg className="mart__svg" viewBox="0 0 150 118" data-hours={hours}>
      <SkyDefs id={id} />
      <clipPath id={`${id}-above`}><rect width="150" height={HORIZON} /></clipPath>
      <circle className="mart__fade" cx="70" cy={HORIZON - 6} r={radius * 2.5} fill={`url(#${id}-halo)`} />
      <g clipPath={`url(#${id}-above)`}>
        <circle className="mart__rise" cx="70" cy={at(HORIZON - radius * 0.32)} r={radius} fill={`url(#${id}-orb)`} />
      </g>
      <path className="mart__ink" d={`M0 ${HORIZON}H150`} strokeOpacity=".2" strokeWidth=".8" />
      {Array.from({ length: hours }, (_unused, index) => {
        const width = radius * 2.05 * (1 - 0.62 * Math.pow(index / hours, 0.9)) + (index % 2 ? 5 : 0);
        return (
          <rect className="mart__ripple mart__fade" key={index} rx="1.5"
            x={at(70 - width / 2 + ((index % 3) - 1) * 1.6)} y={at(HORIZON + 5 + index * gap)} width={at(width)} height={hours === 8 ? 2.2 : 3}
            opacity={at(0.9 - (0.62 * index) / hours)} style={{ animationDelay: `${350 + index * 70}ms` }} />
        );
      })}
    </svg>
  );
}

const STARS = [[22, 20], [52, 34], [88, 16], [138, 58], [112, 104], [40, 56], [74, 98], [14, 44]] as const;
const TAIL_X = Math.cos(Math.PI * 0.8);
const TAIL_Y = Math.sin(Math.PI * 0.8);

function tail(x: number, y: number, length: number, width: number) {
  const endX = at(x + TAIL_X * length);
  const endY = at(y + TAIL_Y * length);
  const sideX = -TAIL_Y * width;
  const sideY = TAIL_X * width;
  return {
    endX,
    endY,
    d: `M${at(x + sideX)} ${at(y + sideY)}A${width} ${width} 0 0 0 ${at(x - sideX)} ${at(y - sideY)}L${endX} ${endY}Z`,
  };
}

/** The new run's star, and the previous best's smaller one with its tail in proportion. */
function RecordArt({ previousBest, current }: { readonly previousBest: number; readonly current: number }) {
  const id = useId();
  const share = Math.min(1, Math.max(0, previousBest) / Math.max(1, current));
  const mine = tail(106, 49, 106, 6.2);
  const last = tail(126, 80, 65.7 * share, 2.4);
  return (
    <svg className="mart__svg" viewBox="0 0 150 118">
      <SkyDefs id={id} />
      <linearGradient id={`${id}-mine`} gradientUnits="userSpaceOnUse" x1="106" y1="49" x2={mine.endX} y2={mine.endY}>
        <stop offset="0" className="mart__hi" />
        <stop offset=".35" className="mart__lo" stopOpacity=".55" />
        <stop offset="1" className="mart__lo" stopOpacity="0" />
      </linearGradient>
      <linearGradient id={`${id}-last`} gradientUnits="userSpaceOnUse" x1="126" y1="80" x2={last.endX} y2={last.endY}>
        <stop offset="0" className="mart__ink-stop" stopOpacity=".5" />
        <stop offset=".35" className="mart__ink-stop" stopOpacity=".28" />
        <stop offset="1" className="mart__ink-stop" stopOpacity="0" />
      </linearGradient>
      {STARS.map(([x, y], index) => <circle className="mart__ink-fill" key={index} cx={x} cy={y} r={0.6 + (index % 3) * 0.25} opacity={0.22 + (index % 3) * 0.12} />)}
      <circle className="mart__fade" cx="106" cy="49" r="44" fill={`url(#${id}-halo)`} />
      <g className="mart__comet" data-star="now">
        <path d={mine.d} fill={`url(#${id}-mine)`} />
        <circle className="mart__hi-fill" cx="106" cy="49" r="6.2" />
      </g>
      {share > 0 ? (
        <g data-star="previous">
          <path d={last.d} fill={`url(#${id}-last)`} />
          <circle className="mart__ink-fill" cx="126" cy="80" r="2.4" opacity=".55" />
        </g>
      ) : null}
    </svg>
  );
}

/** Ten peaks, one of them far above the rest. */
const PEAKS = [16, 25, 18, 29, 20, 31, 60, 30, 17, 24].map((height, index) => ({ x: at(10 + index * 13.2), y: 108 - height }));
const TALLEST = 6;

function StandingArt() {
  const id = useId();
  const { x, y } = PEAKS[TALLEST];
  const peak = (index: number, width: number, opacity: number) => (
    <path key={index} d={`M${at(PEAKS[index].x - width)} 124L${PEAKS[index].x} ${PEAKS[index].y}L${at(PEAKS[index].x + width)} 124Z`} fill={`url(#${id}-rock)`} opacity={opacity} />
  );
  return (
    <svg className="mart__svg" viewBox="0 0 150 118">
      <SkyDefs id={id} />
      <linearGradient id={`${id}-rock`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" className="mart__rock" />
        <stop offset="1" className="mart__rock-base" />
      </linearGradient>
      <linearGradient id={`${id}-face`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" className="mart__hi" />
        <stop offset=".6" className="mart__lo" stopOpacity=".5" />
        <stop offset="1" className="mart__lo" stopOpacity="0" />
      </linearGradient>
      <linearGradient id={`${id}-ground`} x1="0" y1="0" x2="0" y2="1">
        <stop offset=".55" stopColor="#fff" />
        <stop offset="1" stopColor="#fff" stopOpacity="0" />
      </linearGradient>
      <mask id={`${id}-mask`} maskUnits="userSpaceOnUse" width="150" height="118"><rect width="150" height="118" fill={`url(#${id}-ground)`} /></mask>
      <circle className="mart__fade" cx={x} cy={y - 8} r="50" fill={`url(#${id}-halo)`} />
      <g mask={`url(#${id}-mask)`}>
        {PEAKS.map((_unused, index) => index === TALLEST ? null : peak(index, 21 + PEAKS[index].x % 5, 0.62))}
        {peak(TALLEST, 40, 1)}
        <path d={`M${x} ${y}L${x + 40} 124H${x + 14}L${x + 5} ${y + 34}L${x + 7} ${y + 20}Z`} fill={`url(#${id}-face)`} />
      </g>
      <circle className="mart__pop" cx={x} cy={y - 10} r="5.5" fill={`url(#${id}-orb)`} style={{ transformOrigin: `${x}px ${y - 10}px` }} />
    </svg>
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
