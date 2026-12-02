import { memo, type CSSProperties } from "react";
import type { PetAccessoryId } from "./petAccessories";
import { getPetModeCoatSpec, type PetModeCoat } from "./petModeCoats";
import santaHatPlacement from "./accessories/santa-hat.placement.json";

/**
 * One generated placement table per item (scripts/pet-accessories). Sprites
 * are drawn in the CSS coordinates of the facing-right idle frame; each frame
 * entry maps them into the local coordinates of the layer that hosts the
 * accessory for that frame, so the accessory inherits that layer's breathing,
 * leaning, head swing and mirroring instead of being animated separately.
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
   * Gaps between the item and the head, in host coordinates. They are filled
   * with the coat colour under the item so the desktop never shows through.
   */
  readonly gap?: string;
};

export type PetAccessoryPlacement = {
  readonly version: number;
  readonly sprite: PetAccessorySprite;
  /** Contact shadow multiplied onto the fur under the item. */
  readonly shadow?: PetAccessorySprite;
  readonly frames: Readonly<Record<string, PetAccessoryFrame>>;
};

export const PET_ACCESSORY_PLACEMENTS: Readonly<Record<PetAccessoryId, PetAccessoryPlacement>> = {
  "santa-hat": santaHatPlacement,
};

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
  const { sprite, shadow } = placement;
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

// The resting frame (paw/f001, 797 x 581) is drawn with object-fit: contain
// in the 121.2 x 92.4 cat box, so this viewBox is that bitmap's rectangle in
// the box's coordinates: an SVG laid over the bitmap alone (a settings swatch)
// reuses the "still" placement unchanged.
const CAT_BOX = { width: 121.2, height: 92.4 } as const;
const STILL_SCALE = Math.min(CAT_BOX.width / 797, CAT_BOX.height / 581);
const STILL_VIEW_BOX = [
  (CAT_BOX.width - 797 * STILL_SCALE) / 2,
  (CAT_BOX.height - 581 * STILL_SCALE) / 2,
  797 * STILL_SCALE,
  581 * STILL_SCALE,
].map((value) => value.toFixed(4)).join(" ");

/** The item on the resting frame, for an element that shows that bitmap edge to edge. */
export function PetAccessoryOnStillFrame({ item, coat, className }: {
  readonly item: PetAccessoryId;
  readonly coat: PetModeCoat;
  readonly className?: string;
}) {
  return (
    <svg className={className} viewBox={STILL_VIEW_BOX} preserveAspectRatio="none" aria-hidden="true">
      <AccessoryContents placement={PET_ACCESSORY_PLACEMENTS[item]} frame="still" coat={coat} />
    </svg>
  );
}
