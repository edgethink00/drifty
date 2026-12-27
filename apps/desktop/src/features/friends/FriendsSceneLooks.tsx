import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { getPetModeCoatSpec, type PetModeCoat } from "../pet-mode/petModeCoats";
import {
  PET_MODE_FACE_EYES,
  PET_MODE_FACE_EYE_RADIUS,
  PET_MODE_FACE_MOUTH_PATH,
  PET_MODE_SIT_BODY_PATH,
  PET_MODE_SIT_FACE_TRANSFORM,
  PET_MODE_SLEEP_BODY_PATH,
  PET_MODE_SLEEP_EYE_FRONT_PATH,
  PET_MODE_SLEEP_EYE_REAR_PATH,
  PET_MODE_SLEEP_MOUTH_PATH,
} from "../pet-mode/petModeVectorArt";
import { sceneUnits, stretchSitPath } from "./friendsSceneModel";

/** What the focus is drawn as. Each is one way to read the same totals. */
export type SceneLook = "plain" | "cattower" | "city" | "books" | "balloon";

export function CatFace() {
  return (
    <g transform={PET_MODE_SIT_FACE_TRANSFORM}>
      <g className="frs-eyes">
        {PET_MODE_FACE_EYES.map((eye) => <circle key={eye.cx} cx={eye.cx} cy={eye.cy} r={PET_MODE_FACE_EYE_RADIUS} fill="currentColor" />)}
      </g>
      <path d={PET_MODE_FACE_MOUTH_PATH} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
    </g>
  );
}

/** Pet mode's own cat, in one coat: sitting, or asleep. */
export function SceneCat({ coat, asleep = false }: { readonly coat: PetModeCoat; readonly asleep?: boolean }) {
  const { fur, ink } = getPetModeCoatSpec(coat);
  return (
    <svg className="frs-cat" viewBox="14 17 126 96" aria-hidden="true" focusable="false" style={{ color: ink }}>
      <path d={asleep ? PET_MODE_SLEEP_BODY_PATH : PET_MODE_SIT_BODY_PATH} fill={fur} />
      {asleep ? (
        <g fill="none" stroke="currentColor" strokeLinecap="round">
          <path d={PET_MODE_SLEEP_EYE_FRONT_PATH} strokeWidth="2.2" />
          <path d={PET_MODE_SLEEP_EYE_REAR_PATH} strokeWidth="2.2" />
          <path d={PET_MODE_SLEEP_MOUTH_PATH} strokeWidth="1.9" />
        </g>
      ) : <CatFace />}
    </svg>
  );
}

const BOOK_TONES = ["#c9b68c", "#8fa08a", "#b98d78", "#8c97a8", "#cfc3a8", "#a68f9c"] as const;

/** What a cat sits on. Its height is the share of the tallest one, set as --h. */
export function SceneSupport({ look, seconds, topSeconds, index, share }: {
  readonly look: Exclude<SceneLook, "balloon">;
  readonly seconds: number;
  readonly topSeconds: number;
  readonly index: number;
  readonly share: number;
}) {
  if (look === "books") {
    const { count, topCount } = sceneUnits(seconds, topSeconds, 16);
    return (
      <span className="frs-books" style={{ "--h": topCount ? count / topCount : 0 } as CSSProperties} aria-hidden="true">
        {Array.from({ length: count }, (_, book) => (
          <i key={book} style={{ "--tone": BOOK_TONES[(book * 5 + index * 2) % 6], "--w": 82 + ((book * 37 + index * 23) % 5) * 4.5 + "%", "--x": ((book * 53 + index * 31) % 7) - 3 + "px" } as CSSProperties} />
        ))}
      </span>
    );
  }
  if (look === "city") {
    const { count, topCount } = sceneUnits(seconds, topSeconds, 36);
    const floors = Math.ceil(count / 4);
    const topFloors = Math.ceil(topCount / 4);
    return (
      <span className="frs-house" style={{ "--h": topFloors ? floors / topFloors : 0 } as CSSProperties} aria-hidden="true">
        {Array.from({ length: floors * 4 }, (_, pane) => {
          // Windows light from the street up, so a half-lit floor is always the top one.
          const lit = (floors - 1 - Math.floor(pane / 4)) * 4 + (pane % 4) < count;
          return <i key={pane} className={lit ? "is-lit" : undefined} style={{ "--d": ((pane * 7) % 11) * 40 + "ms" } as CSSProperties} />;
        })}
      </span>
    );
  }
  if (look === "cattower") {
    return (
      <span className={"frs-perch" + (index === 0 && share > 0.45 ? " has-den" : "") + (index === 2 && share > 0.35 ? " has-toy" : "")} style={{ "--h": share } as CSSProperties} aria-hidden="true"><i /><b /></span>
    );
  }
  return <span className="frs-post__bar" style={{ "--h": share } as CSSProperties} aria-hidden="true" />;
}

/** A cat in a balloon the colour of its own coat. */
export function BalloonCat({ coat, index }: { readonly coat: PetModeCoat; readonly index: number }) {
  const { fur, ink } = getPetModeCoatSpec(coat);
  return (
    <svg className="frs-balloon" viewBox="0 0 130 214" aria-hidden="true" focusable="false" style={{ color: ink, "--d": index * -1.3 + "s" } as CSSProperties}>
      <path d="M38 118 44 176M92 118 86 176" className="frs-balloon__rope" />
      <path d="M65 4a58 58 0 0 1 58 58c0 28-20 42-30 58H37C27 104 7 90 7 62A58 58 0 0 1 65 4Z" fill={fur} className="frs-balloon__skin" />
      <path d="M65 4C31 18 33 90 50 120h30c17-30 19-102-15-116Z" className="frs-balloon__gore" />
      <path d="M65 4c-10 22-10 88-4 116h8c6-28 6-94-4-116Z" className="frs-balloon__gore" />
      <path d="M37 120h56l-3 7H40Z" fill={ink} opacity="0.5" />
      <g transform="translate(20 125) scale(0.58)"><path d={PET_MODE_SIT_BODY_PATH} fill={fur} className="frs-balloon__skin" /><CatFace /></g>
      <path d="M36 174h58l-5 34a5 5 0 0 1-5 4H46a5 5 0 0 1-5-4Z" className="frs-balloon__basket" />
      <path d="M38.500 186h53M40 198h50" className="frs-balloon__weave" />
      <rect x="33" y="171" width="64" height="7" rx="3.500" className="frs-balloon__rim" />
    </svg>
  );
}

const LONG_UNIT = 0.8;
/** Kept free past the longest cat for what is new about them. */
const LONG_NEWS_ROOM = 156;

/** The cat itself is the measure: its body is as long as the person's focus. */
export function LongCat({ coat, share, asleep, children }: { readonly coat: PetModeCoat; readonly share: number; readonly asleep: boolean; readonly children?: ReactNode }) {
  const { fur, ink } = getPetModeCoatSpec(coat);
  const box = useRef<HTMLDivElement | null>(null);
  const [room, setRoom] = useState(0);
  const target = asleep ? 0 : Math.max(0, (room - LONG_NEWS_ROOM) / LONG_UNIT - 122) * share;
  const [stretch, setStretch] = useState(0);
  const shown = useRef(0);
  useEffect(() => {
    const element = box.current;
    if (!element) return undefined;
    const measure = () => setRoom(element.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const from = shown.current;
    const still = typeof window.matchMedia !== "function" || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still || Math.abs(target - from) < 1) {
      shown.current = target;
      setStretch(target);
      return undefined;
    }
    let frame = 0;
    let start = 0;
    const step = (now: number) => {
      start ||= now;
      const progress = Math.min(1, (now - start) / 620);
      shown.current = from + (target - from) * (1 - (1 - progress) ** 4);
      setStretch(shown.current);
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target]);
  const width = 122 + stretch;
  return (
    <div className="frs-long__lane" ref={box}>
      <svg className="frs-cat" aria-hidden="true" viewBox={"14 17 " + width + " 97"} style={{ color: ink, width: width * LONG_UNIT, height: 97 * LONG_UNIT }} focusable="false">
        <path d={asleep ? PET_MODE_SLEEP_BODY_PATH : stretchSitPath(PET_MODE_SIT_BODY_PATH, stretch)} fill={fur} />
        {asleep ? (
          <g fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="2.1">
            <path d={PET_MODE_SLEEP_EYE_FRONT_PATH} /><path d={PET_MODE_SLEEP_EYE_REAR_PATH} /><path d={PET_MODE_SLEEP_MOUTH_PATH} />
          </g>
        ) : <g transform={"translate(" + stretch + " 0)"}><CatFace /></g>}
      </svg>
      {children}
    </div>
  );
}
