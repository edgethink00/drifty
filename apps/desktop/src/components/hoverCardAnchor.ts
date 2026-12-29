import { useLayoutEffect, useRef, type RefObject } from "react";
import { clampHoverCoordinate, getViewportSafeHoverPosition, HOVER_CARD_VIEWPORT_PADDING, type FixedHoverPosition } from "./hoverCardPosition";

export const HOVER_CARD_ANCHOR_GAP = 8;

/**
 * What a chart hover card describes, and where the card sits next to it. The card stays there
 * while the pointer moves inside the element: its content is the same everywhere in it.
 */
export type HoverCardAnchor = {
  readonly element: Element;
  /**
   * "below" keeps a chart's other columns and rows in view; "beside" suits a block in a tall lane.
   * "below-start" lines up left edges, for an element whose cards differ in width.
   */
  readonly placement: "beside" | "below" | "below-start";
};

/** A card that still follows the pointer, as over the small cells of a rhythm grid. */
export type HoverCardPointer = { readonly x: number; readonly y: number };

type AnchorRect = Pick<DOMRectReadOnly, "left" | "top" | "right" | "bottom">;

export function getAnchoredHoverPosition(
  anchor: AnchorRect,
  placement: HoverCardAnchor["placement"],
  width: number,
  height: number,
): FixedHoverPosition {
  const maxLeft = window.innerWidth - width - HOVER_CARD_VIEWPORT_PADDING;
  const maxTop = window.innerHeight - height - HOVER_CARD_VIEWPORT_PADDING;
  let left: number;
  let top: number;
  if (placement === "beside") {
    const right = anchor.right + HOVER_CARD_ANCHOR_GAP;
    const flipped = anchor.left - width - HOVER_CARD_ANCHOR_GAP;
    left = right > maxLeft && flipped >= HOVER_CARD_VIEWPORT_PADDING ? flipped : right;
    top = anchor.top;
  } else {
    const below = anchor.bottom + HOVER_CARD_ANCHOR_GAP;
    const flipped = anchor.top - height - HOVER_CARD_ANCHOR_GAP;
    left = placement === "below-start" ? anchor.left : (anchor.left + anchor.right - width) / 2;
    top = below > maxTop && flipped >= HOVER_CARD_VIEWPORT_PADDING ? flipped : below;
  }
  return {
    left: clampHoverCoordinate(left, HOVER_CARD_VIEWPORT_PADDING, maxLeft),
    top: clampHoverCoordinate(top, HOVER_CARD_VIEWPORT_PADDING, maxTop),
  };
}

/** Places a fixed hover card by its anchor, and again when the page scrolls or resizes under it. */
export function useAnchoredHoverCard(anchor: HoverCardAnchor | HoverCardPointer | null): RefObject<HTMLDivElement> {
  const cardRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card || !anchor) return undefined;
    const place = () => {
      if ("element" in anchor && !anchor.element.isConnected) return;
      // The offset size ignores the entrance animation's scale.
      const { left, top } = "element" in anchor
        ? getAnchoredHoverPosition(anchor.element.getBoundingClientRect(), anchor.placement, card.offsetWidth, card.offsetHeight)
        : getViewportSafeHoverPosition(anchor.x, anchor.y, card.offsetWidth, card.offsetHeight);
      card.style.left = `${left}px`;
      card.style.top = `${top}px`;
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  });
  return cardRef;
}
