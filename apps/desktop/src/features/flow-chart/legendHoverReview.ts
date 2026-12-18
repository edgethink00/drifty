import { useEffect, useSyncExternalStore } from "react";

/* REVIEW ONLY (owner review 2026-12-19): switches between legend hover
   behaviours so they can be compared in place. The chosen behaviour is ported
   without this switch; this file does not ship. */
export const LEGEND_HOVER_VARIANTS = ["reset", "sticky", "nearest", "group", "tiers"] as const;
export type LegendHoverVariant = (typeof LEGEND_HOVER_VARIANTS)[number];
export type LegendHoverReview = { readonly variant: LegendHoverVariant; readonly marks: boolean };

export const LEGEND_HOVER_REVIEW_KEY = "drifty:review:legend-hover";
const listeners = new Set<() => void>();

function readRaw(): string {
  try { return window.localStorage.getItem(LEGEND_HOVER_REVIEW_KEY) ?? ""; } catch { return ""; }
}

function parse(raw: string): LegendHoverReview {
  const [variant, marks] = raw.split(":");
  return {
    variant: LEGEND_HOVER_VARIANTS.find((candidate) => candidate === variant) ?? "reset",
    marks: marks === "marks",
  };
}

export function setLegendHoverReview(change: Partial<LegendHoverReview>): void {
  write({ ...parse(readRaw()), ...change });
}

function write(next: LegendHoverReview): void {
  try { window.localStorage.setItem(LEGEND_HOVER_REVIEW_KEY, `${next.variant}:${next.marks ? "marks" : "plain"}`); } catch { return; }
  listeners.forEach((listener) => listener());
}

// 1-5 pick a behaviour and 0 toggles the legend's own marks, so the pointer
// can stay on the legend while the behaviour under it changes.
function onKey(event: KeyboardEvent): void {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable]")) return;
  const current = parse(readRaw());
  if (event.key === "0") write({ ...current, marks: !current.marks });
  const variant = LEGEND_HOVER_VARIANTS[Number(event.key) - 1];
  if (variant && /^[1-5]$/.test(event.key)) write({ ...current, variant });
}

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) {
    window.addEventListener("storage", notifyAll);
    window.addEventListener("keydown", onKey);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      window.removeEventListener("storage", notifyAll);
      window.removeEventListener("keydown", onKey);
    }
  };
}

function notifyAll(): void {
  listeners.forEach((listener) => listener());
}

export function useLegendHoverReview(): LegendHoverReview {
  const raw = useSyncExternalStore(subscribe, readRaw, () => "");
  const review = parse(raw);
  useEffect(() => {
    document.documentElement.dataset.legendHover = review.variant;
    document.documentElement.dataset.legendMarks = review.marks ? "on" : "off";
  }, [review.variant, review.marks]);
  return review;
}
