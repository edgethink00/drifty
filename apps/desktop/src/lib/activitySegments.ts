import type { ActivitySegment } from "@drifty/domain";

export const EMPTY_ACTIVITY_SEGMENTS: ActivitySegment[] = [];

export type LiveTailCursor = {
  readonly afterSegmentId: string | null;
  readonly afterEndedAt: string | null;
};

export function activitySegmentEndedAtMs(segment: ActivitySegment): number {
  const endedAtMs = new Date(segment.endedAt).getTime();
  return Number.isFinite(endedAtMs) ? endedAtMs : Number.NEGATIVE_INFINITY;
}

/**
 * Keeps `previous` when a re-read returns the same records in the same order.
 * Every Insights and calendar model is memoized on the loaded array, so handing
 * React an equal copy rebuilds 90 days of models after each window return.
 */
export function reuseUnchangedSegments(previous: ActivitySegment[], next: ActivitySegment[]): ActivitySegment[] {
  if (previous === next || previous.length !== next.length) return next;
  // Reclassification and new captures show in these fields, so a real change
  // is found without walking every nested value of an unchanged 90-day range.
  for (let index = 0; index < next.length; index += 1) {
    if (!sameSegmentSummary(previous[index], next[index])) return next;
  }
  for (let index = next.length - 1; index >= 0; index -= 1) {
    if (!sameJsonValue(previous[index], next[index])) return next;
  }
  return previous;
}

function sameSegmentSummary(left: ActivitySegment, right: ActivitySegment): boolean {
  if (left === right) return true;
  return left.id === right.id
    && left.revision === right.revision
    && left.endedAt === right.endedAt
    && left.durationSeconds === right.durationSeconds
    && left.classification?.category === right.classification?.category
    && left.classification?.productivity === right.classification?.productivity
    && left.classification?.source === right.classification?.source;
}

function sameJsonValue(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (typeof left !== "object" || typeof right !== "object" || left === null || right === null) return false;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    for (let index = 0; index < left.length; index += 1) {
      if (!sameJsonValue(left[index], right[index])) return false;
    }
    return true;
  }
  const leftRecord = left as Record<string, unknown>;
  const rightRecord = right as Record<string, unknown>;
  let leftKeyCount = 0;
  for (const key in leftRecord) {
    leftKeyCount += 1;
    if (!Object.prototype.hasOwnProperty.call(rightRecord, key) || !sameJsonValue(leftRecord[key], rightRecord[key])) return false;
  }
  let rightKeyCount = 0;
  for (const _key in rightRecord) rightKeyCount += 1;
  return leftKeyCount === rightKeyCount;
}

export function latestActivitySegmentCursor(segments: readonly ActivitySegment[]): LiveTailCursor {
  let latestSegment: ActivitySegment | null = null;
  let latestEndedAtMs = Number.NEGATIVE_INFINITY;
  let highestIdSegment: ActivitySegment | null = null;
  let highestId = Number.NEGATIVE_INFINITY;

  for (const segment of segments) {
    // Insert order and wall time are independent after history imports or a
    // clock correction. Advancing only the newest timestamp can replay the
    // same bounded page forever and hide later captures.
    const id = Number(segment.id);
    if (Number.isFinite(id) && id > highestId) {
      highestIdSegment = segment;
      highestId = id;
    }
    const endedAtMs = activitySegmentEndedAtMs(segment);
    if (endedAtMs > latestEndedAtMs) {
      latestSegment = segment;
      latestEndedAtMs = endedAtMs;
      continue;
    }
    if (endedAtMs !== latestEndedAtMs || latestSegment === null) continue;

    const latestId = Number(latestSegment.id);
    const segmentId = Number(segment.id);
    if (Number.isFinite(segmentId) && (!Number.isFinite(latestId) || segmentId > latestId)) {
      latestSegment = segment;
    }
  }

  if (!latestSegment && segments.length > 0) {
    latestSegment = segments[segments.length - 1] ?? null;
  }

  return {
    afterSegmentId: highestIdSegment?.id ?? latestSegment?.id ?? null,
    afterEndedAt: latestSegment?.endedAt ?? null,
  };
}

export function mergeActivitySegments(baseSegments: readonly ActivitySegment[], liveSegments: readonly ActivitySegment[]): ActivitySegment[] {
  if (liveSegments.length === 0) return [...baseSegments];

  const segmentsById = new Map<string, ActivitySegment>();
  for (const segment of baseSegments) {
    segmentsById.set(segment.id, segment);
  }
  for (const segment of liveSegments) {
    const existing = segmentsById.get(segment.id) ?? null;
    if (existing === segment) continue;
    segmentsById.set(segment.id, existing ? selectActivitySegment(existing, segment) : segment);
  }

  return Array.from(segmentsById.values());
}

export function selectActivitySegment(existing: ActivitySegment, incoming: ActivitySegment): ActivitySegment {
  const existingRevision = activitySegmentRevision(existing);
  const incomingRevision = activitySegmentRevision(incoming);
  if (existingRevision !== null && incomingRevision !== null && existingRevision !== incomingRevision) {
    // A newer local row revision is authoritative even when an idle trim made
    // the interval shorter or removed a classification. Do not fill fields
    // from the stale copy across this boundary.
    return incomingRevision > existingRevision ? incoming : existing;
  }

  const existingEndedAtMs = activitySegmentEndedAtMs(existing);
  const incomingEndedAtMs = activitySegmentEndedAtMs(incoming);

  if (Number.isFinite(existingEndedAtMs) && Number.isFinite(incomingEndedAtMs)) {
    if (incomingEndedAtMs > existingEndedAtMs) return preserveClassification(incoming, existing);
    if (incomingEndedAtMs < existingEndedAtMs) return existing;
  }

  if (existing.classification && !incoming.classification) return existing;
  return incoming;
}

function activitySegmentRevision(segment: ActivitySegment): number | null {
  return typeof segment.revision === "number" && Number.isFinite(segment.revision)
    ? segment.revision
    : null;
}

export function preserveClassification(segment: ActivitySegment, fallbackSegment: ActivitySegment): ActivitySegment {
  if (segment.classification || !fallbackSegment.classification) return segment;
  return { ...segment, classification: fallbackSegment.classification };
}
