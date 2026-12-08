import { lastOnScreen } from "./briefSources";
import type { BriefDay, BriefDone, BriefItem, BriefItemThread, BriefScreen } from "./briefTypes";

/** Minutes after the source day's local midnight. */
export function dayClock(sourceDay: string) {
  const [year, month, date] = sourceDay.split("-").map(Number);
  const midnight = new Date(year, month - 1, date).getTime();
  return (iso: string) => (Date.parse(iso) - midnight) / 60000;
}

/**
 * Minutes after the source day's midnight a stop may sit at: the person's whole day, from its start
 * to the next one, as the brief was made from. Work before it, like the night before, belongs to
 * another day; work after this computer stopped recording (on another one, say) still belongs here.
 */
/** The day a ribbon draws: a made briefing's, or a record read before it is made. */
export type RibbonDay = Pick<BriefDay, "sourceDay" | "dayStartMinutes">;

function dayWindow(brief: RibbonDay): readonly [number, number] {
  const start = brief.dayStartMinutes ?? 240;
  return [start, 24 * 60 + start];
}

/**
 * When an entry's threads last moved within the day: their last turn that day, so a thread that
 * went on past the day's end still pins where the work happened.
 */
function stopOf(threads: readonly BriefItemThread[], brief: RibbonDay): string | undefined {
  const minute = dayClock(brief.sourceDay);
  const [from, to] = dayWindow(brief);
  return threads
    .flatMap((thread) => (thread.turnTimes && thread.turnTimes.length > 0 ? thread.turnTimes : thread.lastAt ? [thread.lastAt] : []))
    .filter((at) => minute(at) >= from && minute(at) < to)
    .sort()
    .pop();
}

type Cited = { readonly threads: readonly BriefItemThread[]; readonly screens?: readonly BriefScreen[] };

/**
 * When an entry's work stopped within the day: its threads' last turn that day, or, for work Drifty
 * alone records, when its activity was last on screen. None means the entry is not about that day.
 */
export function entryStop(entry: Cited, brief: RibbonDay): string | undefined {
  const byThread = stopOf(entry.threads, brief);
  if (byThread) return byThread;
  const at = lastOnScreen(entry.screens);
  if (!at) return undefined;
  const minute = dayClock(brief.sourceDay)(at);
  const [from, to] = dayWindow(brief);
  if (minute >= from && minute <= to) return at;
  // Screens come from the day's own record, so one that ran past the day's end stops there, as the
  // ribbon's last time does.
  if (minute > to) {
    const [year, month, date] = brief.sourceDay.split("-").map(Number);
    return new Date(year, month - 1, date, 0, to).toISOString();
  }
  return undefined;
}

/** A list item with its 1-based place in the brief, the key its feedback is stored under. */
export type PlacedItem = { readonly item: BriefItem; readonly position: number };

/**
 * The standup's parts: yesterday's done work and today's work. What an agent left waiting on the
 * person is folded into the work it belongs to; nothing is split out as waiting.
 */
export type StandupParts = {
  readonly done: readonly BriefDone[];
  readonly next: readonly PlacedItem[];
};

/**
 * Yesterday's done work is only work with a time inside that day: the parser keeps no other, and a
 * briefing stored before it did leaves such an entry out here, so the count, the ribbon and the
 * copied text all list the same work.
 */
export function standupParts(brief: BriefDay): StandupParts {
  return {
    done: (brief.done ?? []).filter((entry) => entryStop(entry, brief) !== undefined),
    next: brief.items.map((item, index) => ({ item, position: index + 1 })),
  };
}

export type StandupLabels = {
  /** Heading for yesterday, already naming its date. */
  readonly yesterday: string;
  readonly today: string;
};

/**
 * The standup as plain text for a team channel or a note: yesterday and today as headed lists,
 * leaving out today's items the person marked already done or not useful, and empty parts.
 */
export function standupText(brief: BriefDay, labels: StandupLabels): string {
  const parts = standupParts(brief);
  const kept = (entry: PlacedItem) => {
    const feedback = brief.feedback[String(entry.position)];
    return feedback !== "done" && feedback !== "not_useful";
  };
  const block = (head: string, lines: readonly string[]) => (lines.length > 0 ? [head, ...lines.map((line) => "- " + line)].join("\n") : "");
  return [
    block(labels.yesterday, parts.done.map((entry) => entry.title)),
    block(labels.today, parts.next.filter(kept).map(({ item }) => item.title)),
  ].filter(Boolean).join("\n\n");
}
