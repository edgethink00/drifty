import { useRef } from "react";
import type { ActivitySegment } from "@drifty/domain";
import { reuseUnchangedSegments } from "../../lib/activitySegments";

/**
 * Returns the previously returned array while `next` holds the same records.
 *
 * A selection rebuilt from new source arrays (a reloaded week, a longer
 * calendar read replacing the 90-day one, an expired cache entry read again)
 * is usually unchanged, yet every model memoized on it would rebuild. Holding
 * the previous array keeps those models, and the main thread, idle.
 */
export function useStableSegments(next: ActivitySegment[]): ActivitySegment[] {
  const held = useRef(next);
  held.current = reuseUnchangedSegments(held.current, next);
  return held.current;
}
