import { useSyncExternalStore } from "react";

/**
 * Design review only (dev server): settings a review page changes on a running preview, so it can
 * switch layouts and days without reloading. Each starts from the page's URL (?briefFit=,
 * ?briefIcon=, ?briefToday=, ?briefData=); a review page then calls
 * `window.__driftyBriefReview.set("briefFit", "fill")` inside the preview's frame. Elsewhere every
 * value is null.
 */
export type BriefReviewKey = "briefFit" | "briefIcon" | "briefToday" | "briefSite" | "briefNav" | "briefData" | "briefDays";

const changed: Partial<Record<BriefReviewKey, string | null>> = {};
const listeners = new Set<() => void>();

export function briefReviewValue(key: BriefReviewKey): string | null {
  if (!import.meta.env.DEV || typeof window === "undefined") return null;
  if (key in changed) return changed[key] ?? null;
  return new URLSearchParams(window.location.search).get(key);
}

export function setBriefReviewValue(key: BriefReviewKey, value: string | null): void {
  if (!import.meta.env.DEV) return;
  changed[key] = value;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useBriefReviewValue(key: BriefReviewKey): string | null {
  return useSyncExternalStore(subscribe, () => briefReviewValue(key), () => null);
}

if (import.meta.env.DEV && typeof window !== "undefined") {
  (window as typeof window & { __driftyBriefReview?: unknown }).__driftyBriefReview = { set: setBriefReviewValue };
}
