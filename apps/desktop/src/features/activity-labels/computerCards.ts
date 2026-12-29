import { capturedActivityDurationSeconds, type ActivitySegment, type ActivityTimelineWindowRecord } from "@drifty/domain";

/**
 * The stored cards as one computer's own column reads them. A card is written from every computer's
 * records together, so its title can name what another one did. A card keeps its title where most of
 * the records the title names are this computer's; otherwise this computer's own activities in the
 * card name its cards. A card without that detail stays only where this computer holds most of its time.
 */
export function computerCardWindows(windows: readonly ActivityTimelineWindowRecord[], records: ReadonlyMap<string, ActivitySegment>, allRecords: ReadonlyMap<string, ActivitySegment>): ActivityTimelineWindowRecord[] {
  const seconds = (ids: readonly string[], from: ReadonlyMap<string, ActivitySegment>) => ids.reduce((sum, id) => {
    const record = from.get(id);
    return sum + (record ? capturedActivityDurationSeconds(record) : 0);
  }, 0);
  const mostlyOwn = (ids: readonly string[]) => seconds(ids, records) > seconds(ids, allRecords) / 2;
  return windows.flatMap((window) => {
    const cards = window.cards.flatMap((card) => {
      const segmentIds = card.segmentIds.filter((id) => records.has(id));
      if (segmentIds.length === 0) return [];
      if (segmentIds.length === card.segmentIds.length) return [card];
      const named = card.details?.filter((detail) => detail.named).flatMap((detail) => detail.segmentIds) ?? [];
      if (mostlyOwn(named.length > 0 ? named : card.segmentIds)) return [{ ...card, segmentIds }];
      const own = (card.details ?? []).flatMap((detail) => {
        const held = detail.segmentIds.flatMap((id) => records.get(id) ?? []);
        if (held.length === 0) return [];
        const ids = held.map((record) => record.id);
        return [{ title: detail.activity, segmentIds: ids, seconds: seconds(ids, records),
          startMs: Math.min(...held.map((record) => Date.parse(record.startedAt))), endMs: Math.max(...held.map((record) => Date.parse(record.endedAt))) }];
      }).sort((a, b) => a.startMs - b.startMs);
      // Activities that took turns are cards of their own; ones that ran into each other stay one card.
      const inTurn = own.every((activity, index) => index === 0 || own[index - 1]!.endMs <= activity.startMs);
      if (inTurn) {
        return own.map((activity, index) => ({ ...card, position: (card.position + 1) * 100 + index, segmentIds: activity.segmentIds, title: activity.title, description: "",
          startedAt: new Date(activity.startMs).toISOString(), endedAt: new Date(activity.endMs).toISOString() }));
      }
      const longest = [...own].sort((a, b) => b.seconds - a.seconds)[0]!;
      return [{ ...card, segmentIds, title: longest.title, description: "" }];
    });
    return cards.length > 0 ? [{ ...window, cards }] : [];
  });
}
