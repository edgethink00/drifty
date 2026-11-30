import { useCallback, useLayoutEffect, useRef } from "react";

/** Menu rows that slide when the macOS sidebar folds or opens. */
const RAIL_ITEMS = ".sidebar-scroll .nav-item";
/** The slide (--sidebar-duration, 380ms) plus the label fade that follows it. */
const MOTION_SETTLE_MS = 640;

export type RailMotionState = "opening" | "closing";

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Where each menu row sits now, keyed by its element. */
export function measureRailItems(sidebar: ParentNode): Map<HTMLElement, number> {
  return new Map(Array.from(sidebar.querySelectorAll<HTMLElement>(RAIL_ITEMS), (item) => [item, item.getBoundingClientRect().top]));
}

/**
 * Moves each row back to where it was and lets it slide to where it now is.
 * Heights change at once, so every row travels in one direction instead of
 * the centred menu re-centring on every frame while heights animate.
 */
export function slideRailItems(previous: ReadonlyMap<HTMLElement, number>): HTMLElement[] {
  const moved: HTMLElement[] = [];
  for (const [item, top] of previous) {
    if (!item.isConnected) continue;
    const offset = top - item.getBoundingClientRect().top;
    if (Math.abs(offset) < 0.5) continue;
    item.style.transition = "none";
    item.style.translate = `0 ${offset}px`;
    moved.push(item);
  }
  if (moved.length === 0) return moved;
  // Commit the start position before the slide begins.
  void moved[0].offsetHeight;
  for (const item of moved) {
    item.style.transition = "translate var(--sidebar-duration) var(--sidebar-ease)";
    item.style.translate = "0 0";
    item.addEventListener("transitionend", () => {
      item.style.removeProperty("transition");
      item.style.removeProperty("translate");
    }, { once: true });
  }
  return moved;
}

/**
 * macOS sidebar motion. Call the returned `captureSlide` right before the
 * sidebar folds or opens; the rows then slide from there. While the change
 * settles the sidebar carries `data-rail-motion`, which times the labels'
 * fade in the stylesheet. `sidebarRef` also keeps `--rail-item-count` on the
 * sidebar so a short window can share its height among the rail's rows.
 */
export function useRailMotion({ collapsed, enabled }: { readonly collapsed: boolean; readonly enabled: boolean }) {
  const sidebarElement = useRef<HTMLElement | null>(null);
  const stopCounting = useRef<(() => void) | null>(null);
  const previous = useRef<Map<HTMLElement, number> | null>(null);
  const firstRender = useRef(true);

  const sidebarRef = useCallback((node: HTMLElement | null) => {
    stopCounting.current?.();
    stopCounting.current = null;
    sidebarElement.current = node;
    if (!node || !enabled) return;
    const count = () => {
      const rows = node.querySelectorAll(RAIL_ITEMS).length;
      node.style.setProperty("--rail-item-count", String(Math.max(rows, 1)));
    };
    count();
    // Memory, Chat and the review items load late; recount when they arrive.
    const observer = new MutationObserver(count);
    observer.observe(node, { childList: true, subtree: true });
    stopCounting.current = () => observer.disconnect();
  }, [enabled]);

  const captureSlide = useCallback(() => {
    const sidebar = sidebarElement.current;
    previous.current = enabled && sidebar && !prefersReducedMotion() ? measureRailItems(sidebar) : null;
  }, [enabled]);

  useLayoutEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return undefined;
    }
    const sidebar = sidebarElement.current;
    const before = previous.current;
    previous.current = null;
    if (!enabled || !sidebar) return undefined;
    const state: RailMotionState = collapsed ? "closing" : "opening";
    sidebar.dataset.railMotion = state;
    if (before) slideRailItems(before);
    const settle = window.setTimeout(() => {
      if (sidebar.dataset.railMotion === state) delete sidebar.dataset.railMotion;
    }, MOTION_SETTLE_MS);
    return () => window.clearTimeout(settle);
  }, [collapsed, enabled]);

  return { sidebarRef, captureSlide };
}
