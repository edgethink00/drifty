import type { CSSProperties, ReactNode } from "react";
import { sceneUnits } from "./friendsSceneModel";

/** Scenes with no cat in them: the thing itself is the person's focus. */
export const THING_LOOKS = ["street", "peaks", "plants", "stack", "flowers", "candles", "balloons"] as const;
export type ThingLook = (typeof THING_LOOKS)[number];

/** One quiet colour per friend, the same in every scene. The viewer is always the green. */
const TINTS = ["#94809f", "#bd8054", "#6b87a3", "#c79f49", "#6d9690", "#b87277", "#8c8a5c", "#7d7fae", "#a88a72", "#5f8fa0"] as const;
const SELF_TINT = "#6f8f58";
const WAITING_TINT = "#a5a89e";

/** Things that have colours of their own: stone, petals, wax. The viewer's comes first. */
const OWN_TINTS: Partial<Record<ThingLook, readonly string[]>> = {
  peaks: ["#7b9a72", "#8493a0", "#a39880", "#6f8a92", "#9a8f9c", "#7f9088", "#b0987f", "#75839a", "#8e9a83", "#a08d86", "#6e8f8a"],
  flowers: ["#e8b84e", "#b59ad0", "#e58f7b", "#8fb0d6", "#e7a5b8", "#d97f63", "#93bcae", "#c78bb0", "#f0c987", "#8c9ad0", "#dd8f9c"],
  candles: ["#c3d6a8", "#d8cbe2", "#f0d3b8", "#cddbe6", "#f1e2b4", "#c9ddd6", "#efc9c4", "#dedbb8", "#d2d3ea", "#e6d5c6", "#c6dde2"],
};

export function thingTint(look: ThingLook, kind: number, isSelf: boolean): string {
  const slot = ((kind % TINTS.length) + TINTS.length) % TINTS.length;
  const own = OWN_TINTS[look];
  if (own) return own[isSelf ? 0 : slot + 1];
  return isSelf ? SELF_TINT : TINTS[slot];
}

type ThingProps = {
  readonly look: ThingLook;
  readonly seconds: number;
  readonly topSeconds: number;
  /** Share of the tallest, 0 to 1. */
  readonly share: number;
  /** Room the tallest one may use, px. */
  readonly room: number;
  /** Drawing width, px. */
  readonly width: number;
  /** Fixed per person, so a house keeps its roof when the order changes. */
  readonly kind: number;
  readonly tint: string;
  /** Someone who has asked and is not a friend yet. */
  readonly waiting?: boolean;
};

const round = (value: number) => Number(value.toFixed(1));

function Frame({ width, height, over = 0, className, children }: { readonly width: number; readonly height: number; readonly over?: number; readonly className: string; readonly children: ReactNode }) {
  // y runs up from the ground at 0, so every drawing stands on the same line.
  const tall = Math.max(1, round(height + over));
  return (
    <svg className={"frt " + className} width={round(width)} height={tall} viewBox={[round(-width / 2), -tall, round(width), tall].join(" ")} aria-hidden="true" focusable="false">
      {children}
    </svg>
  );
}

function House({ seconds, topSeconds, room, width, kind, tint, waiting }: ThingProps) {
  const { count, topCount } = sceneUnits(seconds, topSeconds, 48);
  const floors = waiting ? 1 : Math.max(1, Math.ceil(count / 4));
  const height = (Math.max(1, floors) / Math.max(1, Math.ceil(topCount / 4))) * room;
  const bodyHeight = Math.max(width * 0.36, waiting ? 0 : height);
  const half = width * 0.46;
  const roof = kind % 5;
  const y = -bodyHeight;
  const gap = width * 0.092;
  const pane = (half * 2 - gap * 5) / 4;
  const floor = (bodyHeight - gap * 0.9) / floors;
  const round4 = roof === 1 ? pane / 2 : 1.5;
  return (
    <Frame width={width * 1.06} height={bodyHeight} over={width * 0.46} className="frt-house">
      <g fill={tint}>
        {roof === 0 ? <path d={`M${-half * 1.12} ${y + 1}L0 ${y - width * 0.34}L${half * 1.12} ${y + 1}Z`} /> : null}
        {roof === 1 ? <><path d={`M${-half} ${y + 1}a${half} ${width * 0.3} 0 0 1 ${half * 2} 0Z`} /><path d={`M-1.500 ${y - width * 0.28}h3v${-width * 0.14}h-3Z`} /></> : null}
        {roof === 2 ? <><path d={`M${-half * 1.1} ${y - 5}h${half * 2.2}v7h${-half * 2.2}Z`} /><rect x={half * 0.2} y={y - width * 0.32} width={width * 0.25} height={width * 0.18} rx="3" /><path d={`M${half * 0.3} ${y - width * 0.16}v${width * 0.14}M${half * 0.62} ${y - width * 0.16}v${width * 0.14}`} stroke={tint} strokeWidth="2.500" /></> : null}
        {roof === 3 ? <path d={`M${-half} ${y + 1}V${y - width * 0.28}L${half} ${y - width * 0.04}V${y + 1}Z`} /> : null}
        {roof === 4 ? <path d={`M${-half} ${y + 1}v${-width * 0.13}h${half * 0.5}v${-width * 0.12}h${half}v${width * 0.12}h${half * 0.5}v${width * 0.13}Z`} /> : null}
        <rect x={-half} y={y} width={half * 2} height={bodyHeight} />
      </g>
      <rect x={half * 0.62} y={y} width={half * 0.38} height={bodyHeight} fill="#000" opacity="0.07" />
      {Array.from({ length: floors * 4 }, (_, index) => {
        const row = Math.floor(index / 4);
        const lit = !waiting && (floors - 1 - row) * 4 + (index % 4) < count;
        return <rect key={index} className={lit ? "frt-lit" : "frt-pane"} style={{ "--d": ((index * 7) % 11) * 45 + 260 + "ms" } as CSSProperties} x={round(-half + gap + (index % 4) * (pane + gap))} y={round(y + gap + row * floor)} width={round(pane)} height={round(Math.max(3, floor - gap))} rx={round4} />;
      })}
    </Frame>
  );
}

function Peak({ share, room, width, tint, waiting }: ThingProps) {
  if (waiting) {
    const w = width * 0.8;
    return (
      <Frame width={w * 1.2} height={w * 0.62} className="frt-tent">
        <path d={`M${-w * 0.52} 0L0 ${-w * 0.56}L${w * 0.52} 0Z`} fill="#d58f62" />
        <path d={`M${-w * 0.16} 0L0 ${-w * 0.56}L${w * 0.16} 0Z`} fill="#6b4a37" />
        <path d={`M0 ${-w * 0.56}L${w * 0.52} 0H${w * 0.16}Z`} fill="#000" opacity="0.1" />
      </Frame>
    );
  }
  const h = Math.max(share * room, width * 0.16);
  const w = width < 80 ? width * 0.5 + h * 0.06 : width * 0.62 + h * 0.44;
  const p = (x: number, y: number) => `${round(x * w)} ${round(-y * h)}`;
  return (
    <Frame width={w * 2} height={h} over={30} className="frt-peak">
      <path d={`M${p(-1, 0)}L${p(-0.44, 0.54)}L${p(-0.3, 0.6)}L${p(0, 1)}L${p(0.24, 0.7)}L${p(0.4, 0.57)}L${p(1, 0)}Z`} fill={tint} />
      <path d={`M${p(0, 1)}L${p(0.24, 0.7)}L${p(0.4, 0.57)}L${p(1, 0)}L${p(0.26, 0)}L${p(0.04, 0.5)}L${p(0.08, 0.76)}Z`} fill="#000" opacity="0.13" />
      <path d={`M${p(0, 1)}L${p(-0.15, 0.8)}L${p(-0.05, 0.765)}L${p(0.03, 0.83)}L${p(0.11, 0.775)}L${p(0.15, 0.8125)}Z`} className="frt-snow" />
      <path d={`M0 ${round(-h)}v-24`} className="frt-pole" />
      <path d={`M1 ${round(-h - 24)}l17 5.500-17 6.500Z`} className="frt-flag" />
    </Frame>
  );
}

const LEAF = "M0 0C5 -13 25 -17 40 -11C33 3 14 7 0 0Z";

function Plant({ share, room, width, kind, tint, waiting }: ThingProps) {
  const pot = width * 0.46;
  const stem = waiting ? width * 0.14 : share * Math.max(0, room - pot);
  const pairs = Math.max(1, Math.round(stem / (width * 0.19)));
  const lean = (kind % 2 ? 1 : -1) * Math.min(12, stem * 0.05);
  const green = ["#7c9a6a", "#5f8a4e", "#8da65e", "#6d9480", "#94a05a"][kind % 5];
  const at = (part: number) => 2 * part * (1 - part) * lean * 1.8;
  return (
    <Frame width={width * 1.1} height={pot + stem} over={12} className="frt-plant">
      <g className="frt-sway">
        <path d={`M0 ${round(-pot)}Q${round(lean * 1.8)} ${round(-pot - stem / 2)} 0 ${round(-pot - stem)}`} fill="none" stroke={green} strokeWidth={Math.max(2, width * 0.034)} strokeLinecap="round" />
        {Array.from({ length: pairs }, (_, index) => {
          const part = pairs === 1 ? 1 : (index + 0.6) / (pairs - 0.4);
          const size = (width / 84) * (1 - 0.5 * part) * (waiting ? 0.7 : 1);
          return [1, -1].map((side) => <path key={index + ":" + side} d={LEAF} fill={green} transform={`translate(${round(at(part))} ${round(-pot - stem * part + (part > 0.99 ? 2 : 0))}) scale(${round(size * side * 100) / 100} ${round(size * 100) / 100}) rotate(${part > 0.99 ? -28 : -8})`} />);
        })}
      </g>
      <path d={`M${-width * 0.3} ${round(-pot * 0.86)}h${width * 0.6}l${-width * 0.075} ${round(pot * 0.86)}h${-width * 0.45}Z`} fill={tint} />
      <rect x={-width * 0.345} y={round(-pot)} width={width * 0.69} height={round(pot * 0.26)} rx="3" fill={tint} />
      <rect x={-width * 0.3} y={round(-pot * 0.74)} width={width * 0.6} height="3" fill="#000" opacity="0.13" />
    </Frame>
  );
}

function Balloon({ share, room, width, tint, waiting }: ThingProps) {
  const w = width * (waiting ? 0.3 : 0.5);
  const drop = w * 2.9;
  const up = waiting ? 0 : share * Math.max(0, room - drop);
  const at = (x: number, y: number) => `${round(x * w)} ${round(-up - y * w)}`;
  const envelope = `M${at(0, 2.86)}C${at(0.62, 2.86)} ${at(1, 2.42)} ${at(1, 1.9)}C${at(1, 1.36)} ${at(0.56, 1.1)} ${at(0.34, 0.74)}L${at(-0.34, 0.74)}C${at(-0.56, 1.1)} ${at(-1, 1.36)} ${at(-1, 1.9)}C${at(-1, 2.42)} ${at(-0.62, 2.86)} ${at(0, 2.86)}Z`;
  return (
    <Frame width={w * 2.1} height={up + drop} className="frt-balloon">
      {up > 6 ? <ellipse cx="0" cy="-3" rx={round(w * (0.6 - 0.25 * share))} ry="3.500" fill="#000" opacity="0.1" /> : null}
      <g className="frt-float">
        <path d={`M${at(-0.32, 0.76)}L${at(-0.2, 0.36)}M${at(0.32, 0.76)}L${at(0.2, 0.36)}`} fill="none" stroke="#8a8069" strokeWidth="1.500" />
        <path d={envelope} fill={tint} />
        <path d={`M${at(0, 2.86)}C${at(-0.62, 2.5)} ${at(-0.6, 1.3)} ${at(-0.2, 0.74)}L${at(0.2, 0.74)}C${at(0.6, 1.3)} ${at(0.62, 2.5)} ${at(0, 2.86)}Z`} fill="#fff" opacity="0.26" />
        <path d={`M${at(0, 2.86)}C${at(0.62, 2.86)} ${at(1, 2.42)} ${at(1, 1.9)}C${at(1, 1.36)} ${at(0.56, 1.1)} ${at(0.34, 0.74)}L${at(0.2, 0.74)}C${at(0.62, 1.3)} ${at(0.72, 2.4)} ${at(0, 2.86)}Z`} fill="#000" opacity="0.09" />
        <path d={`M${at(-0.24, 0.36)}L${at(0.24, 0.36)}L${at(0.18, 0.02)}L${at(-0.18, 0.02)}Z`} fill="#b18a58" />
        <path d={`M${at(-0.27, 0.38)}L${at(0.27, 0.38)}`} stroke="#8f6c40" strokeWidth={round(Math.max(2, w * 0.07))} strokeLinecap="round" />
      </g>
    </Frame>
  );
}

const COVERS = ["#c8ab6b", "#87a07c", "#bd8468", "#8094ab", "#d6c8a8", "#a5879a"] as const;

/** What each person leaves on top of their pile. */
function Topper({ kind, at, unit }: { readonly kind: number; readonly at: number; readonly unit: number }) {
  return (
    <g transform={`translate(0 ${round(at)}) scale(${unit})`}>
      {kind % 5 === 0 ? <><path d="M16-24h7a8 8 0 0 1 0 16h-7" fill="none" stroke="#e3ddd0" strokeWidth="4.500" /><path d="M-17-30h34v22a8 8 0 0 1-8 8H-9a8 8 0 0 1-8-8Z" fill="#efe9dc" /><path d="M-17-22h34v5h-34Z" fill="#c9775a" /></> : null}
      {kind % 5 === 1 ? <><path d="M-13-17h26l-4 17H-9Z" fill="#c98563" /><path d="M0-16C-4-26-16-30-21-27C-19-18-9-14 0-16ZM0-16C2-30 14-37 20-34C20-24 11-15 0-16ZM0-15C-5-28-2-38 2-41C8-34 6-24 0-15Z" fill="#6f9a5a" /></> : null}
      {kind % 5 === 2 ? <><path d="M0-25C-8-31-19-25-18-13C-17-4-9 1 0-1C9 1 17-4 18-13C19-25 8-31 0-25Z" fill="#c9594a" /><path d="M0-25C0-31 2-35 5-37" fill="none" stroke="#6b4a37" strokeWidth="2.500" strokeLinecap="round" /><path d="M4-31C8-38 16-38 19-35C16-29 9-28 4-31Z" fill="#7d9a5c" /></> : null}
      {kind % 5 === 3 ? <><path d="M-12-4L-15 0M12-4L15 0" stroke="#5b6675" strokeWidth="3" strokeLinecap="round" /><circle cy="-18" r="17" fill="#6f8299" /><circle cy="-18" r="12.500" fill="#f6f1e4" /><path d="M0-26V-18L6-14" fill="none" stroke="#4a4f55" strokeWidth="2.200" strokeLinecap="round" /><path d="M-15-33l6-5M15-33l-6-5" stroke="#5b6675" strokeWidth="4" strokeLinecap="round" /></> : null}
      {kind % 5 === 4 ? <><path d="M-16-5h32v5h-32Z" fill="#8f7a55" /><path d="M-9-5V-22a9 9 0 0 1 18 0V-5Z" fill="#f4dfa5" /><path d="M-13-22a13 13 0 0 1 26 0Z" fill="#7a8f6b" /><path d="M0-35v-4" stroke="#7a8f6b" strokeWidth="3" strokeLinecap="round" /></> : null}
    </g>
  );
}

function Stack({ seconds, topSeconds, room, width, kind, waiting }: ThingProps) {
  const { count, topCount } = sceneUnits(seconds, topSeconds, 24);
  const books = waiting ? 1 : count;
  const each = Math.min(30, room / Math.max(1, topCount));
  return (
    <Frame width={width * 1.24} height={books * each} className="frt-stack" over={waiting ? 0 : width * 0.4}>
      {Array.from({ length: books }, (_, book) => {
        const w = width * (0.98 + ((book * 37 + kind * 23) % 5) * 0.045);
        const x = -w / 2 + (((book * 53 + kind * 31) % 7) - 3) * (width / 100);
        const y = -(book + 1) * each;
        const tone = waiting ? WAITING_TINT : COVERS[(book * 5 + kind * 2) % 6];
        return (
          <g key={book} className="frt-book" style={{ "--d": book * 22 + "ms" } as CSSProperties}>
            <rect x={round(x)} y={round(y + 0.5)} width={round(w)} height={round(each - 1)} rx="2.500" fill={tone} />
            <path d={`M${round(x + w * 0.09)} ${round(y + 0.5)}v${round(each - 1)}M${round(x + w * 0.91)} ${round(y + 0.5)}v${round(each - 1)}`} stroke="#fff" strokeOpacity="0.5" strokeWidth="1.800" />
            {(book + kind) % 3 === 0 ? <rect x={round(x + w * 0.32)} y={round(y + each * 0.32)} width={round(w * 0.32)} height={round(each * 0.36)} rx="1" fill="#fff" opacity="0.55" /> : null}
          </g>
        );
      })}
      {waiting || books === 0 ? null : <g className="frt-book" style={{ "--d": books * 22 + 60 + "ms" } as CSSProperties}><Topper kind={kind} at={-books * each} unit={width / 100} /></g>}
    </Frame>
  );
}

function Flower({ seconds, share, room, width, kind, tint, waiting }: ThingProps) {
  const count = 7 + Math.round(share * 7);
  const bud = waiting || seconds < 60;
  const size = bud ? width * 0.16 : width * (0.3 + 0.24 * share);
  const stem = Math.max(width * 0.4, (waiting ? 0.16 : share) * room - size);
  const bend = (kind % 2 ? 1 : -1) * Math.min(14, stem * 0.07);
  const green = ["#7f9a69", "#6f9170", "#8d9d5f"][kind % 3];
  const thick = Math.max(2.5, width * 0.042);
  return (
    <Frame width={width * 1.12} height={stem + size} over={4} className="frt-flower">
      <g className="frt-sway">
        <path d={`M0 0Q${round(bend * 2)} ${round(-stem / 2)} 0 ${round(-stem)}`} fill="none" stroke={green} strokeWidth={thick} strokeLinecap="round" />
        {[0.12, 0.4].map((part, index) => (stem * part > 10 && stem > width * (0.5 + index) ? <path key={part} d={LEAF} fill={green} transform={`translate(${round(4 * part * (1 - part) * bend)} ${round(-stem * part)}) scale(${round(((index + kind) % 2 ? -1 : 1) * width) / 110} ${round(width) / 110}) rotate(-18)`} /> : null))}
        <g transform={`translate(0 ${round(-stem)})`}>
          {bud ? <path d={`M0 ${size * 0.6}C${-size} ${size * 0.2} ${-size * 0.7} ${-size * 0.8} 0 ${-size}C${size * 0.7} ${-size * 0.8} ${size} ${size * 0.2} 0 ${size * 0.6}Z`} fill={tint} /> : (
            <>
              {Array.from({ length: count }, (_, petal) => <ellipse key={petal} cx="0" cy={round(-size * 0.63)} rx={round(Math.min(size * 0.3, (size * 1.75) / count))} ry={round(size * 0.38)} fill={tint} className="frt-petal" transform={`rotate(${round((petal * 360) / count)})`} />)}
              <circle r={round(size * 0.27)} fill="#ecd08a" />
              <circle r={round(size * 0.15)} fill="#d9b25e" />
            </>
          )}
        </g>
      </g>
    </Frame>
  );
}

function Candle({ seconds, share, room, width, kind, tint, waiting }: ThingProps) {
  const dish = width * 0.12;
  const w = width * 0.25;
  const lit = !waiting && seconds >= 60;
  const wax = Math.max(width * 0.18, share * (room - dish));
  const y = -dish - wax;
  const flame = width * 0.42;
  const drip = kind % 2 ? 1 : -1;
  return (
    <Frame width={width * 1.1} height={dish + wax} over={flame + 14} className="frt-candle">
      {lit ? <circle cx="0" cy={y - flame * 0.4} r={width * 1.15} className="frt-glow" fill="url(#frt-glow)" /> : null}
      <path d={`M0 ${y + 2}v-10`} stroke="#4a3b2c" strokeWidth="2.500" strokeLinecap="round" />
      {lit ? (
        <g className="frt-flame" style={{ "--d": kind * -0.7 + "s" } as CSSProperties}>
          <path d={`M0 ${y - flame - 6}C${flame * 0.36} ${y - flame * 0.52} ${flame * 0.28} ${y - 4} 0 ${y - 4}C${-flame * 0.28} ${y - 4} ${-flame * 0.36} ${y - flame * 0.52} 0 ${y - flame - 6}Z`} fill="#f7bd58" />
          <path d={`M0 ${y - flame * 0.58}C${flame * 0.17} ${y - flame * 0.3} ${flame * 0.14} ${y - 5} 0 ${y - 5}C${-flame * 0.14} ${y - 5} ${-flame * 0.17} ${y - flame * 0.3} 0 ${y - flame * 0.58}Z`} fill="#fff3d0" />
        </g>
      ) : null}
      <path d={`M${-w} ${y + 4}Q0 ${y - 5} ${w} ${y + 4}V${-dish + 1}H${-w}Z`} fill={tint} />
      {wax > width * 0.5 ? <path d={`M${drip * w} ${y + 4}V${y + 4 + Math.min(44, wax * 0.3)}q${-drip * w * 0.18} 7 ${-drip * w * 0.36} 0V${y + 4 + Math.min(18, wax * 0.12)}q${-drip * w * 0.16} -6 ${-drip * w * 0.34} 0v5q${-drip * w * 0.15} 5 ${-drip * w * 0.3} 0V${y}Z`} fill="#fff" opacity="0.32" /> : null}
      <path d={`M${-width * 0.44} ${-dish}h${width * 0.88}l${-width * 0.1} ${dish}h${-width * 0.68}Z`} className="frt-dish" />
    </Frame>
  );
}

const THINGS: Record<ThingLook, (props: ThingProps) => ReactNode> = { street: House, peaks: Peak, plants: Plant, stack: Stack, flowers: Flower, candles: Candle, balloons: Balloon };

export function SceneThing(props: ThingProps) {
  const Thing = THINGS[props.look];
  return <Thing {...props} />;
}

export function waitingThing(look: ThingLook, width: number, room: number): ReactNode {
  return <SceneThing look={look} seconds={0} topSeconds={3600} share={0} room={room} width={width} kind={0} tint={WAITING_TINT} waiting />;
}

/** Shared paint, once per scene. */
export function ThingDefs() {
  return (
    <svg width="0" height="0" className="frt-defs" aria-hidden="true" focusable="false">
      <defs><radialGradient id="frt-glow"><stop stopColor="#ffc864" stopOpacity="0.42" /><stop offset="1" stopColor="#ffc864" stopOpacity="0" /></radialGradient></defs>
    </svg>
  );
}
