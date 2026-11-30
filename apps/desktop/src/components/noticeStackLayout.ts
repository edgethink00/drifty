/**
 * The bottom-right notice stack.
 *
 * Every notice in the shared lane sits on the corner and moves only through the
 * CSS translate and scale properties, so a notice that leaves never reflows the
 * others and each move is one continuous transition (the entrance and leave
 * keyframes own transform, which these properties compose with).
 *
 * With more than one notice and no pointer or keyboard focus on the stack, the
 * front notice shows in full and the others tuck behind it as a deck: each one
 * 10px higher and 3.5% smaller than the one in front, trimmed to the front
 * notice's height, at most four deep. Pointer or focus on the stack opens it
 * into a column with the app's 12px gap.
 *
 * Long-lived notices (an AI failure, a failed update check, the trial-end
 * offer) mark themselves with data-notice-lane="persistent" and a
 * data-notice-rank; a higher rank sits nearer the front. Short notices sit in
 * front of them, newest first, and leave on their own.
 */

export const NOTICE_STACK_GAP = 12;
export const NOTICE_STACK_PEEK = 10;
export const NOTICE_STACK_SCALE_STEP = 0.035;
export const NOTICE_STACK_MIN_SCALE = 0.88;
export const NOTICE_STACK_VISIBLE = 4;

export type NoticeStackEntry = {
  readonly lane: "persistent" | "transient";
  readonly rank: number;
  /** Order of arrival; a later notice is newer. */
  readonly seq: number;
};

export type NoticeStackPlacement = {
  /** Vertical offset from the corner, in px; negative is up. */
  readonly y: number;
  readonly scale: number;
  /** Bottom trim that keeps a taller notice behind the front one, in px. */
  readonly clipBottom: number;
  readonly behind: boolean;
  /** Deeper than the visible stack. */
  readonly hidden: boolean;
};

/** Back-to-front order: long-lived notices by rank, then short ones by arrival. */
export function orderNoticeStack<T extends NoticeStackEntry>(entries: readonly T[]): T[] {
  return [...entries].sort((a, b) => {
    if (a.lane !== b.lane) return a.lane === "persistent" ? -1 : 1;
    if (a.lane === "persistent" && a.rank !== b.rank) return a.rank - b.rank;
    return a.seq - b.seq;
  });
}

/** Placements for notices given back-to-front with their natural heights. */
export function layoutNoticeStack(heights: readonly number[], { open }: { readonly open: boolean }): {
  readonly placements: NoticeStackPlacement[];
  readonly height: number;
} {
  const count = heights.length;
  const frontHeight = count ? heights[count - 1] : 0;
  const stacked = count > 1 && !open;
  let above = 0;
  const column: number[] = new Array(count);
  for (let index = count - 1; index >= 0; index -= 1) {
    column[index] = above === 0 ? 0 : -above;
    above += heights[index] + NOTICE_STACK_GAP;
  }
  const columnHeight = count ? above - NOTICE_STACK_GAP : 0;
  const placements = heights.map((height, index): NoticeStackPlacement => {
    const depth = count - 1 - index;
    if (!stacked || depth === 0) {
      return { y: stacked ? 0 : column[index], scale: 1, clipBottom: 0, behind: false, hidden: false };
    }
    return {
      y: height - frontHeight - NOTICE_STACK_PEEK * depth,
      scale: Math.max(NOTICE_STACK_MIN_SCALE, 1 - depth * NOTICE_STACK_SCALE_STEP),
      clipBottom: Math.max(0, height - frontHeight),
      behind: true,
      hidden: depth >= NOTICE_STACK_VISIBLE,
    };
  });
  return { placements, height: stacked || !open ? frontHeight : columnHeight };
}

/** True for a notice playing its leave animation; it no longer takes a place. */
function isLeaving(element: HTMLElement): boolean {
  return element.classList.contains("is-leaving") || element.hidden;
}

/** Keeps a lane element laid out as a stack until the returned cleanup runs. */
export function attachNoticeStack(host: HTMLElement): () => void {
  const arrival = new WeakMap<Element, number>();
  const heights = new WeakMap<Element, number>();
  let next = 0;
  let open = false;
  let frame = 0;
  let sizingTimer = 0;

  const layout = () => {
    frame = 0;
    const elements = Array.from(host.children).filter((child): child is HTMLElement => child instanceof HTMLElement);
    for (const element of elements) if (!arrival.has(element)) arrival.set(element, next++);
    const entries = elements.filter((element) => !isLeaving(element)).map((element) => ({
      element,
      lane: element.dataset.noticeLane === "persistent" ? "persistent" as const : "transient" as const,
      rank: Number(element.dataset.noticeRank ?? 0),
      seq: arrival.get(element) ?? 0,
    }));
    const ordered = orderNoticeStack(entries);
    const { placements, height } = layoutNoticeStack(ordered.map(({ element }) => element.offsetHeight), { open });
    ordered.forEach(({ element }, index) => {
      const placement = placements[index];
      const fresh = element.dataset.noticePlaced !== "true";
      // A new notice starts where it belongs; one that arrives behind fades in quietly.
      if (fresh) {
        element.style.transition = "none";
        if (placement.behind) element.classList.add("is-stacked-arriving");
      }
      element.style.zIndex = String(10 + index);
      element.style.transformOrigin = "50% 0";
      element.style.translate = "0 " + placement.y + "px";
      element.style.scale = String(placement.scale);
      // Negative insets keep the shadow; a positive bottom trims a taller notice.
      element.style.clipPath = "inset(-40px -40px " + (placement.behind ? placement.clipBottom : -40) + "px -40px)";
      element.classList.toggle("is-stacked-behind", placement.behind);
      element.classList.toggle("is-stacked-hidden", placement.hidden);
      if (fresh) {
        element.dataset.noticePlaced = "true";
        void element.offsetWidth;
        element.style.transition = "";
      }
    });
    // While open, the gaps between notices count as the stack so the pointer can cross them.
    host.style.height = height + "px";
    host.classList.toggle("is-open", open && ordered.length > 0);
  };
  const schedule = () => { if (!frame) frame = requestAnimationFrame(layout); };
  const setOpen = (value: boolean) => { if (open !== value) { open = value; layout(); } };

  // A notice whose height really changed (a fold, wrapping text) is followed
  // frame by frame; first sightings and removals keep the eased layout.
  const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver((entries) => {
    let changed = false;
    for (const entry of entries) {
      const element = entry.target as HTMLElement;
      const height = element.offsetHeight;
      const previous = heights.get(element);
      heights.set(element, height);
      if (element.isConnected && !isLeaving(element) && previous !== undefined && previous > 0 && height > 0 && Math.abs(previous - height) > 0.5) changed = true;
    }
    if (!changed) return;
    host.classList.add("is-sizing");
    layout();
    window.clearTimeout(sizingTimer);
    sizingTimer = window.setTimeout(() => host.classList.remove("is-sizing"), 80);
  });
  const children = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type !== "childList") continue;
      record.addedNodes.forEach((node) => { if (node instanceof HTMLElement) sizes?.observe(node); });
      record.removedNodes.forEach((node) => { if (node instanceof HTMLElement) sizes?.unobserve(node); });
    }
    schedule();
  });
  children.observe(host, { childList: true, attributes: true, subtree: true, attributeFilter: ["class", "hidden"] });
  Array.from(host.children).forEach((child) => sizes?.observe(child));

  const onEnter = () => setOpen(true);
  const onLeave = () => setOpen(host.contains(document.activeElement));
  const onFocusIn = () => setOpen(true);
  const onFocusOut = (event: FocusEvent) => {
    if (event.relatedTarget instanceof Node && host.contains(event.relatedTarget)) return;
    setOpen(host.matches(":hover"));
  };
  // The quiet arrival gives way to the notice's own animations once it has played.
  const onAnimationEnd = (event: AnimationEvent) => {
    if (event.animationName === "notice-stack-arrive" && event.target instanceof HTMLElement) event.target.classList.remove("is-stacked-arriving");
  };
  host.addEventListener("mouseenter", onEnter);
  host.addEventListener("mouseleave", onLeave);
  host.addEventListener("focusin", onFocusIn);
  host.addEventListener("focusout", onFocusOut);
  host.addEventListener("animationend", onAnimationEnd);
  window.addEventListener("resize", schedule);
  layout();

  return () => {
    if (frame) cancelAnimationFrame(frame);
    window.clearTimeout(sizingTimer);
    children.disconnect();
    sizes?.disconnect();
    host.removeEventListener("mouseenter", onEnter);
    host.removeEventListener("mouseleave", onLeave);
    host.removeEventListener("focusin", onFocusIn);
    host.removeEventListener("focusout", onFocusOut);
    host.removeEventListener("animationend", onAnimationEnd);
    window.removeEventListener("resize", schedule);
  };
}
