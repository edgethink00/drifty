import { isRemoteDeviceSegment, type ActivityCategory, type ActivitySegment, type ClassificationOptions, type ExcludedAppRule, type ProductivityLabel } from "@drifty/domain";
import { exclusionHistoryQuery, exclusionRuleFor, historyExclusionTarget, type HistoryExclusionTarget } from "../history/historyExclusion";
import type { ClassificationSourceSummary } from "./classificationViewData";

/**
 * A source moved to another category keeps one productivity for all of it, as
 * a rule does: the category's own productivity when the user set one, else
 * the productivity most of the source's time already had.
 */
export function movedSourceProductivity(
  category: ActivityCategory,
  summary: Pick<ClassificationSourceSummary, "productivityMix"> | null,
  options: Pick<ClassificationOptions, "categoryProductivity">,
  fallback: ProductivityLabel,
): ProductivityLabel {
  const preferred = options.categoryProductivity?.[category];
  if (preferred) return preferred;
  const dominant = [...(summary?.productivityMix ?? [])].sort((a, b) => b.totalSeconds - a.totalSeconds)[0];
  return dominant?.productivity ?? fallback;
}

/** What deleting a source can reach beyond the records on screen. */
export type ClassificationSourceExclusion = {
  readonly target: HistoryExclusionTarget;
  readonly rule: ExcludedAppRule;
  /** Every record of the site or app, on any day and in any category. */
  readonly historyQuery: ReturnType<typeof exclusionHistoryQuery>;
};

/**
 * A site, or an app that is not a browser, can be kept out of history and
 * have all its records deleted, as History's "don't record" does. A browser
 * window without a site is never offered either: its app name covers every
 * site visited in that browser.
 */
export function classificationSourceExclusion(segment: ActivitySegment | null | undefined): ClassificationSourceExclusion | null {
  if (!segment) return null;
  const target = historyExclusionTarget(segment);
  if (!target) return null;
  const rule = exclusionRuleFor(target);
  return { target, rule, historyQuery: exclusionHistoryQuery(rule) };
}

/** What deleting a source row can reach. */
export type ClassificationSourceDeleteScope = {
  readonly exclusion: ClassificationSourceExclusion | null;
  /** Records on screen that this computer recorded, which it can delete. */
  readonly localCount: number;
  /** Records on screen synced from another device; they are deleted there. */
  readonly syncedCount: number;
};

export function buildClassificationSourceDeleteScope(records: readonly ActivitySegment[]): ClassificationSourceDeleteScope {
  const local = records.filter((segment) => !isRemoteDeviceSegment(segment));
  return {
    exclusion: classificationSourceExclusion(local[0] ?? records[0]),
    localCount: local.length,
    syncedCount: records.length - local.length,
  };
}

export type SourceMenuAnchor =
  | { readonly kind: "point"; readonly x: number; readonly y: number }
  | { readonly kind: "rect"; readonly left: number; readonly right: number; readonly top: number; readonly bottom: number };

export type SourceMenuPlacement = {
  readonly left: number;
  readonly top: number;
  /** Which side the category list opens on, so it never leaves the window. */
  readonly submenuSide: "right" | "left";
  /** The corner the menu grows from. */
  readonly origin: "top left" | "top right" | "bottom left" | "bottom right";
};

export const SOURCE_MENU_MARGIN = 8;
const SOURCE_MENU_GAP = 4;

/**
 * A right-click opens the menu at the pointer, like a native context menu; a
 * button or key opens it under the row's trailing edge. Either way it flips
 * to stay inside the window.
 */
export function sourceMenuPlacement(
  anchor: SourceMenuAnchor,
  size: { readonly width: number; readonly height: number },
  submenuWidth: number,
  viewport: { readonly width: number; readonly height: number },
): SourceMenuPlacement {
  const margin = SOURCE_MENU_MARGIN;
  let left: number;
  let top: number;
  let fromRight = false;
  let fromBottom = false;
  if (anchor.kind === "point") {
    left = anchor.x;
    top = anchor.y;
    if (left + size.width > viewport.width - margin) {
      left = anchor.x - size.width;
      fromRight = true;
    }
    if (top + size.height > viewport.height - margin) {
      top = anchor.y - size.height;
      fromBottom = true;
    }
  } else {
    left = anchor.right - size.width;
    fromRight = true;
    top = anchor.bottom + SOURCE_MENU_GAP;
    if (top + size.height > viewport.height - margin && anchor.top - SOURCE_MENU_GAP - size.height >= margin) {
      top = anchor.top - SOURCE_MENU_GAP - size.height;
      fromBottom = true;
    }
  }
  left = Math.min(Math.max(left, margin), Math.max(margin, viewport.width - size.width - margin));
  top = Math.min(Math.max(top, margin), Math.max(margin, viewport.height - size.height - margin));
  const roomRight = viewport.width - margin - (left + size.width);
  const roomLeft = left - margin;
  const submenuSide = roomRight >= submenuWidth || roomRight >= roomLeft ? "right" : "left";
  return {
    left,
    top,
    submenuSide,
    origin: `${fromBottom ? "bottom" : "top"} ${fromRight ? "right" : "left"}`,
  };
}
