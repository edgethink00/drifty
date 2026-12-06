import { memo, type CSSProperties } from "react";
import type { PetAccessoryId } from "./petAccessories";
import { getPetModeCoatSpec, type PetModeCoat } from "./petModeCoats";
import santaHatPlacement from "./accessories/santa-hat.placement.json";
import blueEarmuffsPlacement from "./accessories/blue-earmuffs.placement.json";
import jazzSunglassesPlacement from "./accessories/jazz-sunglasses.placement.json";
import amberGlassesPlacement from "./accessories/amber-glasses.placement.json";
import beeWingsPlacement from "./accessories/bee-wings.placement.json";
import gingerbreadPinPlacement from "./accessories/gingerbread-pin.placement.json";

/**
 * One placement table per item, generated outside this repository from a
 * still capture of every frame and the item's approved head fit. Sprites are
 * drawn in the CSS coordinates of the facing-right idle frame; each frame
 * entry maps them into the local coordinates of the layer that hosts the
 * accessory for that frame, so the accessory inherits that layer's breathing,
 * leaning, head swing and mirroring instead of being animated separately.
 * PetModeAccessory.test.tsx fails when the cat gains a frame with no entry.
 */
type PetAccessorySprite = {
  readonly href: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

type PetAccessoryFrame = {
  /** SVG matrix(a b c d e f) from sprite coordinates to the host layer. */
  readonly m: readonly number[];
  /**
   * Draws one of the placement's alternate sprites instead of the main one,
   * for a pose the main drawing cannot serve (the sleeping cat faces the
   * viewer, so its earmuffs are drawn from the front).
   */
  readonly sprite?: string;
  /**
   * Gaps between the item and the head, in host coordinates. They are filled
   * with the coat colour under the item so the desktop never shows through.
   */
  readonly gap?: string;
};

export type PetAccessoryPlacement = {
  readonly version: number;
  /**
   * What the item rides. A head item follows the head's own swing; a body item
   * stays with the torso while the walking head turns. Defaults to head.
   */
  readonly slot?: PetAccessorySlot;
  readonly sprite: PetAccessorySprite;
  /** Alternate drawings named by frame entries. */
  readonly sprites?: Readonly<Record<string, PetAccessorySprite>>;
  /** Contact shadow multiplied onto the fur under the item. */
  readonly shadow?: PetAccessorySprite;
  readonly frames: Readonly<Record<string, PetAccessoryFrame>>;
};

/**
 * head: rides the head (and the walking head's own swing).
 * face: like head, but also drawn above the redrawn face of an expression
 *   (blink, happy, drowsy) so the eyes stay behind the glasses.
 * body: stays with the torso while the walking head turns.
 */
export type PetAccessorySlot = "head" | "face" | "body";

export const PET_ACCESSORY_PLACEMENTS: Readonly<Record<PetAccessoryId, PetAccessoryPlacement>> = {
  "santa-hat": santaHatPlacement,
  "blue-earmuffs": blueEarmuffsPlacement as PetAccessoryPlacement,
  "jazz-sunglasses": jazzSunglassesPlacement as PetAccessoryPlacement,
  "amber-glasses": amberGlassesPlacement as PetAccessoryPlacement,
  "bee-wings": beeWingsPlacement as PetAccessoryPlacement,
  "gingerbread-pin": gingerbreadPinPlacement as PetAccessoryPlacement,
};

export function petAccessorySlot(item: PetAccessoryId): PetAccessorySlot {
  return PET_ACCESSORY_PLACEMENTS[item].slot ?? "head";
}

const SHADOW_STYLE: CSSProperties = { mixBlendMode: "multiply" };

function gapColor(coat: PetModeCoat): string {
  const spec = getPetModeCoatSpec(coat);
  // A pointed coat has its dark points around the ears, where the gaps open.
  return spec.pattern ? spec.pattern.dark : spec.fur;
}

function AccessoryContents({ placement, frame, coat }: {
  readonly placement: PetAccessoryPlacement;
  readonly frame: string;
  readonly coat: PetModeCoat;
}) {
  const entry = placement.frames[frame];
  if (!entry) return <g data-accessory-frame={frame} data-accessory-missing="" />;
  const alternate = entry.sprite ? placement.sprites?.[entry.sprite] : undefined;
  const sprite = alternate ?? placement.sprite;
  // A contact shadow belongs to the main drawing only.
  const shadow = alternate ? undefined : placement.shadow;
  return (
    <g data-accessory-frame={frame}>
      {entry.gap ? <path d={entry.gap} fill={gapColor(coat)} /> : null}
      <g transform={`matrix(${entry.m.join(" ")})`}>
        {shadow ? <image href={shadow.href} x={shadow.x} y={shadow.y} width={shadow.width} height={shadow.height} preserveAspectRatio="none" style={SHADOW_STYLE} /> : null}
        <image href={sprite.href} x={sprite.x} y={sprite.y} width={sprite.width} height={sprite.height} preserveAspectRatio="none" />
      </g>
    </g>
  );
}

/**
 * The worn item for one frame. `host="html"` draws its own SVG at the origin
 * of an absolutely positioned HTML layer; `host="svg"` draws into the
 * enclosing vector artwork (the walking head group).
 */
export const PetModeAccessory = memo(function PetModeAccessory({ item, frame, coat, host, className, variant }: {
  readonly item: PetAccessoryId;
  readonly frame: string;
  readonly coat: PetModeCoat;
  readonly host: "html" | "svg";
  /** A host layer class whose transform and timing the item must share. */
  readonly className?: string;
  /** Repeats a host raster's own transform (see petMode.css). */
  readonly variant?: "paw";
}) {
  const placement = PET_ACCESSORY_PLACEMENTS[item];
  const contents = <AccessoryContents placement={placement} frame={frame} coat={coat} />;
  if (host === "svg") return <g className="pet-mode-cat__accessory" data-accessory={item}>{contents}</g>;
  return (
    <svg
      className={`pet-mode-cat__accessory${variant ? ` pet-mode-cat__accessory--${variant}` : ""}${className ? ` ${className}` : ""}`}
      data-accessory={item}
      aria-hidden="true"
    >
      {contents}
    </svg>
  );
});
