import type { CSSProperties, ReactNode } from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { formatLocalizedDuration, localeForDisplayLanguage } from "../../lib/formatting";
import { useLocalization } from "../localization/LocalizationContext";
import { shortNews, type FriendsSceneProps } from "./FriendsScene";
import { newsTitle, ReactionControl, ReactionTotals, RowMenu } from "./FriendsShared";
import { fieldSeed, FRIEND_FIELDS, paintField, SELF_FIELD, shareTiles } from "./friendsFieldModel";
import { EyeOffIcon, FlameIcon } from "./friendsIcons";
import type { FriendNewsItem, FriendStanding } from "./friendsModel";
import { isFriendWeekStale } from "./friendsModel";
import { assignThingKinds, latestNewsByPerson, sceneUnits } from "./friendsSceneModel";
import "./friendsFields.css";

/**
 * The composed looks under review (2026-12-27), browser preview only. Each one
 * is a single picture that fills the page, however many friends there are.
 */
export const FIELD_LOOKS = ["covers", "threads", "plates"] as const;
export type FieldLook = (typeof FIELD_LOOKS)[number];
export const isFieldLook = (look: string): look is FieldLook => (FIELD_LOOKS as readonly string[]).includes(look);

const FALLBACK = { width: 960, height: 600 };

function useBox() {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState(FALLBACK);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = node;
      if (width > 0 && height > 0) setBox((now) => (now.width === width && now.height === height ? now : { width, height }));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return { ref, ...box };
}

export function FriendsFields({ look, ...props }: FriendsSceneProps & { readonly look: FieldLook }) {
  if (look === "covers") return <Covers key={props.period} {...props} />;
  return (
    <>
      {look === "threads" ? <Threads key={props.period} {...props} /> : <Plates key={props.period} {...props} />}
      <NewsStrip {...props} />
    </>
  );
}

function useListLabel(period: FriendsSceneProps["period"]) {
  const { t } = useLocalization();
  return t(period === "day" ? "friends.listTitleDay" : "friends.listTitle");
}

function InviteButtons({ onInvite, onAdd }: Pick<FriendsSceneProps, "onInvite" | "onAdd">) {
  const { t } = useLocalization();
  return (
    <div className="frl-invite">
      <button type="button" className="app-btn app-btn--primary" onClick={onInvite}>{t("friends.invite.row")}</button>
      <button type="button" className="app-btn app-btn--secondary" onClick={onAdd}>{t("friends.invite.addById")}</button>
    </div>
  );
}

/* ---------- Covers: the page is shared out by focus, one field of colour a person ---------- */

function Covers(props: FriendsSceneProps) {
  const label = useListLabel(props.period);
  const { ref, width, height } = useBox();
  const friends = props.standings.filter((entry) => !entry.isSelf);
  const kinds = assignThingKinds(friends.map((entry) => entry.id));
  const fresh = latestNewsByPerson(props.news, props.period, props.windowEndDay);
  const top = Math.max(0, ...props.standings.map((entry) => entry.totalSeconds));
  // Nobody shrinks past reading: the smallest tile is a share of the largest.
  const floor = Math.max(top * 0.1, 60);
  const weights = props.standings.map((entry) => Math.max(entry.totalSeconds, floor));
  const alone = friends.length === 0;
  const tiles = shareTiles(alone ? [...weights, (weights[0] ?? 1) * 0.6] : weights, width, height, 6);
  return (
    <div className="frl-stage" ref={ref} style={{ "--people": props.standings.length } as CSSProperties}>
      <ol className="frl-covers" aria-label={label}>
        {tiles.map((tile) => {
          const entry = props.standings[tile.index];
          const style = {
            left: tile.x, top: tile.y, width: tile.width, height: tile.height,
            "--figure": Math.round(Math.max(18, Math.min(60, tile.width / 6.4, tile.height / 3.4))) + "px",
            "--order": tile.index,
          } as CSSProperties;
          if (!entry) return <li key="open" className="frl-cover is-open" style={style}><InviteButtons {...props} /></li>;
          const size = tile.width < 150 || tile.height < 104 ? " is-tiny" : tile.width < 250 ? " is-small" : "";
          const edge = (tile.x < 180 && tile.width < 200 ? " opens-right" : "") + (tile.y + 190 > height ? " opens-up" : "");
          return (
            <li key={entry.id} className={"frl-cover" + size + edge + (entry.totalSeconds < 60 ? " is-none" : "")} style={style}>
              <Field id={entry.id} stops={entry.isSelf ? SELF_FIELD : FRIEND_FIELDS[(kinds.get(entry.id) ?? 0) % FRIEND_FIELDS.length]!} width={tile.width} height={tile.height} />
              <div className="frl-cover__foot">
                <Person entry={entry} note={fresh.get(entry.isSelf ? "self" : entry.id)} {...props} />
                <Cheers item={fresh.get(entry.isSelf ? "self" : entry.id)} onReact={props.onReact} />
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

const FIELD_SCALE = 6;

/** Painted small and scaled up, which is what makes it soft. It moves only under the pointer. */
function Field({ id, stops, width, height }: { readonly id: string; readonly stops: Parameters<typeof paintField>[3]; readonly width: number; readonly height: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const phase = useRef(0);
  const w = Math.max(16, Math.round(width / FIELD_SCALE));
  const h = Math.max(16, Math.round(height / FIELD_SCALE));
  useEffect(() => {
    const node = canvas.current;
    const context = node?.getContext("2d");
    if (!node || !context) return;
    const image = context.createImageData(w, h);
    const draw = () => {
      paintField(image.data, w, h, stops, fieldSeed(id), phase.current);
      context.putImageData(image, 0, 0);
    };
    draw();
    const tile = node.parentElement;
    if (!tile || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    let previous = 0;
    let speed = 0;
    let over = false;
    const step = (now: number) => {
      const elapsed = Math.min(64, now - previous);
      if (elapsed >= 30) {
        previous = now;
        speed += ((over ? 1 : 0) - speed) * Math.min(1, elapsed / 260);
        phase.current += (elapsed / 1000) * 0.55 * speed;
        draw();
      }
      frame = over || speed > 0.02 ? requestAnimationFrame(step) : 0;
    };
    const enter = () => {
      over = true;
      if (!frame) { previous = performance.now(); frame = requestAnimationFrame(step); }
    };
    const leave = () => { over = false; };
    tile.addEventListener("pointerenter", enter);
    tile.addEventListener("pointerleave", leave);
    return () => {
      cancelAnimationFrame(frame);
      tile.removeEventListener("pointerenter", enter);
      tile.removeEventListener("pointerleave", leave);
    };
  }, [h, id, stops, w]);
  return <span className="frl-field" aria-hidden="true"><canvas ref={canvas} width={w} height={h} /></span>;
}

/* ---------- Threads: everyone's focus runs into one total ---------- */

function Threads(props: FriendsSceneProps) {
  const { t, effectiveLanguage } = useLocalization();
  const label = useListLabel(props.period);
  const { ref, width, height } = useBox();
  const alone = props.standings.length === 1;
  const rows = props.standings.length + (alone ? 1 : 0);
  const dense = rows > 7;
  const top = Math.max(0, ...props.standings.map((entry) => entry.totalSeconds));
  const total = props.standings.reduce((sum, entry) => sum + entry.totalSeconds, 0);
  const pitch = Math.min(dense ? 48 : 128, (height - 40) / rows);
  const first = height / 2 - (pitch * (rows - 1)) / 2;
  const start = dense ? 268 : 196;
  const end = width - Math.min(260, width * 0.27);
  const thickness = props.standings.map((entry) => (top > 0 ? (entry.totalSeconds / top) * Math.min(98, pitch * 0.76) : 0));
  const all = thickness.reduce((sum, value) => sum + value, 0) || 1;
  const waist = Math.min(18, all * 0.1 + 3);
  const reach = end - start;
  const path = (from: number, to: number) => "M" + start + " " + from.toFixed(1) + "C" + (start + reach * 0.46) + " " + from.toFixed(1) + " " + (start + reach * 0.5) + " " + to.toFixed(2) + " " + end + " " + to.toFixed(2);
  let used = 0;
  return (
    <div className={"frl-stage frl-panel frl-threads" + (dense ? " is-dense" : "")} ref={ref} style={{ "--people": rows, "--end": width - end + "px" } as CSSProperties}>
      <svg width={width} height={height} aria-hidden="true">
        <defs>
          {["friend", "self"].map((who) => (
            <linearGradient key={who} id={"frl-" + who} className={"is-" + who} gradientUnits="userSpaceOnUse" x1={start} x2={end} y1="0" y2="0">
              <stop offset="0" stopOpacity="0" /><stop offset=".07" stopOpacity=".5" /><stop offset=".6" stopOpacity=".62" /><stop offset=".9" stopOpacity="1" /><stop offset="1" stopOpacity="0" />
            </linearGradient>
          ))}
          <radialGradient id="frl-glow"><stop offset="0" stopColor="#e2f3b4" stopOpacity=".3" /><stop offset=".3" stopColor="#cfe796" stopOpacity=".09" /><stop offset="1" stopColor="#c3dd86" stopOpacity="0" /></radialGradient>
        </defs>
        {total > 0 ? <circle cx={end - reach * 0.06} cy={height / 2} r={170} fill="url(#frl-glow)" /> : null}
        {props.standings.map((entry, index) => {
          const thick = thickness[index] ?? 0;
          const count = entry.totalSeconds < 60 ? 0 : Math.max(1, Math.round(thick / 3.2));
          const before = used;
          used += thick;
          return (
            <g key={entry.id} stroke={"url(#frl-" + (entry.isSelf ? "self" : "friend") + ")"}>
              {Array.from({ length: count }, (_, line) => {
                const at = count > 1 ? line / (count - 1) - 0.5 : 0;
                return <path key={line} pathLength={1} style={{ "--order": index } as CSSProperties} d={path(first + index * pitch + at * thick, height / 2 + ((before + (at + 0.5) * thick) / all - 0.5) * waist)} />;
              })}
            </g>
          );
        })}
        {alone ? <path className="is-open" d={path(first + pitch, height / 2)} /> : null}
      </svg>
      <ol aria-label={label}>
        {props.standings.map((entry, index) => (
          <li key={entry.id} className={entry.isSelf ? "is-self" : undefined} style={{ top: first + index * pitch }}><Person entry={entry} {...props} /></li>
        ))}
        {alone ? <li className="is-open" style={{ top: first + pitch }}><InviteButtons {...props} /></li> : null}
      </ol>
      <div className="frl-total">
        <span>{effectiveLanguage === "ko" ? "함께" : "Together"}</span>
        <strong><Figure value={formatLocalizedDuration(total, effectiveLanguage)} /></strong>
        <span className="sr-only">{t("friends.title")}</span>
      </div>
    </div>
  );
}

/* ---------- Plates: a stack a person ---------- */

const MOST_PLATES = 20;

function Plates(props: FriendsSceneProps) {
  const label = useListLabel(props.period);
  const { ref, width, height } = useBox();
  const alone = props.standings.length === 1;
  const people = props.standings.length + (alone ? 1 : 0);
  const cell = Math.max(84, width / people);
  const top = Math.max(0, ...props.standings.map((entry) => entry.totalSeconds));
  const half = Math.min(104, cell * 0.37);
  const rise = half * 0.5;
  const base = height - 112 - rise;
  const { topCount } = sceneUnits(top, top, MOST_PLATES);
  const step = Math.min(26, (base - rise - 34) / Math.max(1, topCount - 1));
  const thick = Math.min(8, step * 0.4);
  const face = (y: number) => plate(cell / 2, y, half, rise, half * 0.13);
  return (
    <div className="frl-stage frl-panel frl-plates" ref={ref} style={{ "--people": people } as CSSProperties}>
      <svg width="0" height="0" aria-hidden="true">
        <defs>
          <linearGradient id="frl-top-friend" x1=".1" y1="0" x2=".9" y2="1"><stop offset="0" stopColor="#fbfbf6" /><stop offset="1" stopColor="#9fa198" /></linearGradient>
          <linearGradient id="frl-top-self" x1=".1" y1="0" x2=".9" y2="1"><stop offset="0" stopColor="#ecfbc4" /><stop offset="1" stopColor="#8ab647" /></linearGradient>
        </defs>
      </svg>
      <ol aria-label={label} style={{ gridAutoColumns: cell }}>
        {props.standings.map((entry) => {
          const { count } = sceneUnits(entry.totalSeconds, top, MOST_PLATES);
          return (
            <li key={entry.id} className={entry.isSelf ? "is-self" : undefined}>
              <svg width={cell} height={height - 104} aria-hidden="true">
                <ellipse cx={cell / 2} cy={base + rise * 0.7} rx={half * 1.25} ry={rise * 1.1} />
                {count === 0 ? <path className="is-open" d={face(base)} /> : null}
                {Array.from({ length: count }, (_, index) => {
                  const last = index === count - 1;
                  const y = base - index * step;
                  return (
                    <g key={index} className={last ? "is-top" : undefined} style={{ "--lit": count > 1 ? index / (count - 1) : 1, "--order": index } as CSSProperties}>
                      <path className="frl-side" d={face(y + thick)} />
                      <path className="frl-face" d={face(y)} fill={last ? "url(#frl-top-" + (entry.isSelf ? "self" : "friend") + ")" : undefined} />
                    </g>
                  );
                })}
              </svg>
              <Person entry={entry} {...props} />
            </li>
          );
        })}
        {alone ? (
          <li>
            <svg width={cell} height={height - 104} aria-hidden="true">{[0, 1, 2].map((index) => <path key={index} className="is-open" d={face(base - index * step)} />)}</svg>
            <InviteButtons {...props} />
          </li>
        ) : null}
      </ol>
    </div>
  );
}

function plate(cx: number, cy: number, half: number, rise: number, round: number): string {
  const corners = [[cx, cy - rise], [cx + half, cy], [cx, cy + rise], [cx - half, cy]] as const;
  const toward = (from: readonly [number, number], to: readonly [number, number]) => {
    const share = round / Math.hypot(to[0] - from[0], to[1] - from[1]);
    return (from[0] + (to[0] - from[0]) * share).toFixed(1) + " " + (from[1] + (to[1] - from[1]) * share).toFixed(1);
  };
  return corners.map((corner, index) => (index ? "L" : "M") + toward(corner, corners[(index + 3) % 4]!) + "Q" + corner[0].toFixed(1) + " " + corner[1].toFixed(1) + " " + toward(corner, corners[(index + 1) % 4]!)).join("") + "Z";
}

/* ---------- Words ---------- */

function Person({ entry, note, onHide, onMute, onRemove }: { readonly entry: FriendStanding; readonly note?: FriendNewsItem | undefined } & FriendsSceneProps): ReactNode {
  const { t, effectiveLanguage } = useLocalization();
  const stale = isFriendWeekStale(entry.updatedAt) && entry.updatedAt
    ? t("friends.updated", { date: new Intl.DateTimeFormat(localeForDisplayLanguage(effectiveLanguage), { month: "short", day: "numeric" }).format(new Date(entry.updatedAt)) })
    : null;
  const streak = !entry.isSelf && (entry.streakDays ?? 0) >= 2 ? entry.streakDays ?? 0 : 0;
  return (
    <div className="frl-person">
      <div className="frl-name">
        <span title={entry.displayName}>{entry.isSelf ? t("friends.you") : entry.displayName}</span>
        {streak ? <small title={t("friends.streakBadge", { count: streak, name: entry.displayName })}><FlameIcon />{streak}</small> : null}
        {entry.hidesMyFocus ? <small title={t("friends.hiddenByMe")}><EyeOffIcon /><span className="sr-only">{t("friends.hiddenByMe")}</span></small> : null}
        {note && hasNews(note) ? <em title={newsTitle(t, note)}>{shortNews(note, effectiveLanguage === "ko")}</em> : null}
        {entry.isSelf ? null : <RowMenu name={entry.displayName} idLabel={entry.handle ? "@" + entry.handle : null} hidden={entry.hidesMyFocus === true} muted={entry.mutesNews === true} onHide={() => onHide(entry)} onMute={() => onMute(entry)} onRemove={() => onRemove(entry)} />}
      </div>
      <strong className={"frl-time" + (stale ? " is-stale" : "")} title={stale ?? undefined}>
        <Figure value={formatLocalizedDuration(entry.totalSeconds, effectiveLanguage)} />
        {stale ? <span className="sr-only">{stale}</span> : null}
      </strong>
    </div>
  );
}

/** Your own moment says something only once a friend reacted to it. */
const hasNews = (item: FriendNewsItem) => !(item.isMine && item.reactions.length === 0);

function Cheers({ item, onReact }: { readonly item: FriendNewsItem | undefined; readonly onReact: FriendsSceneProps["onReact"] }) {
  if (!item || !hasNews(item)) return null;
  return item.isMine ? <ReactionTotals counts={item.reactions} /> : <ReactionControl item={item} onReact={onReact} />;
}

/** The newest moments, one a person, under the picture. */
function NewsStrip(props: FriendsSceneProps) {
  const { t, effectiveLanguage } = useLocalization();
  const items = [...latestNewsByPerson(props.news, props.period, props.windowEndDay).values()].filter(hasNews)
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)).slice(0, 3);
  if (items.length === 0) return null;
  return (
    <ul className="frl-news">
      {items.map((item) => (
        <li key={item.id} title={newsTitle(t, item)}>
          <div><b>{item.isMine ? t("friends.you") : item.displayName}</b><span>{shortNews(item, effectiveLanguage === "ko")}</span></div>
          <Cheers item={item} onReact={props.onReact} />
        </li>
      ))}
    </ul>
  );
}

/** Digits large, their units small. */
function Figure({ value }: { readonly value: string }) {
  return <>{value.split(/(\d+)/u).map((part, index) => (index % 2 === 1 ? part : part ? <small key={index}>{part}</small> : null))}</>;
}
