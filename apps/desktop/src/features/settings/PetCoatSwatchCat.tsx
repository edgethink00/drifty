import type { CSSProperties } from "react";
import { getPetModeCoatSpec, type PetModeCoat } from "../pet-mode/petModeCoats";
import { PetAccessoryOnStillFrame } from "../pet-mode/PetModeAccessory";
import type { PetAccessoryId } from "../pet-mode/petAccessories";
import "./petCoatPattern.css";

// The pet's resting pose is a baked bitmap, not a vector, so an approximated
// path never quite matches what the user sees on their desktop. Instead the
// swatch masks a solid fill with that exact bitmap: the silhouette is pixel
// identical to the real pet, and the fill follows each coat's fur token. The
// face is drawn on top from the same frame's ink positions.
export function PetCoatSwatchCat({ coat, accessory = null }: {
  readonly coat?: PetModeCoat;
  /** Dresses the swatch cat, placed exactly as on the resting pet. */
  readonly accessory?: PetAccessoryId | null;
}) {
  const pattern = coat ? getPetModeCoatSpec(coat).pattern : undefined;
  return (
    <span className="pet-coat-swatch__cat" aria-hidden="true">
      <span className="pet-coat-swatch__body" />
      {/* A pattern skin shows its points from the same resting frame's masks as the pet. */}
      {pattern ? (
        <>
          <span className="pet-coat-swatch__pattern" style={{ background: pattern.mid, "--pet-coat-pattern-mask": 'url("/pet-mode/siamese/paw/f001-a.png")' } as CSSProperties} />
          <span className="pet-coat-swatch__pattern" style={{ background: pattern.dark, "--pet-coat-pattern-mask": 'url("/pet-mode/siamese/paw/f001-b.png")' } as CSSProperties} />
        </>
      ) : null}
      <svg className="pet-coat-swatch__face" viewBox="0 0 797 581">
        <ellipse cx="581.3" cy="254.7" rx="11.8" ry="12.8" />
        <ellipse cx="679.7" cy="244.1" rx="10" ry="12.4" />
        <path
          d="M616 263 Q616 279 626.5 280 Q634.5 280 636.2 263 Q638 280 646.5 280 Q656 279 656 261"
          fill="none"
          strokeWidth="9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {accessory ? <PetAccessoryOnStillFrame item={accessory} coat={coat ?? "ivory"} className="pet-coat-swatch__accessory" /> : null}
    </span>
  );
}

