import type { BriefDay, BriefDone, BriefItem } from "./briefTypes";

/** A list item with its 1-based place in the brief, the key its feedback is stored under. */
export type PlacedItem = { readonly item: BriefItem; readonly position: number };

/**
 * The standup's parts: yesterday's done work and today's work. What an agent left waiting on the
 * person is folded into the work it belongs to, so nothing is split out as waiting any more; the
 * empty list stays for the layout candidates that still read it until one is chosen.
 */
export type StandupParts = {
  readonly done: readonly BriefDone[];
  readonly next: readonly PlacedItem[];
  readonly waiting: readonly PlacedItem[];
};

export function standupParts(brief: BriefDay): StandupParts {
  return { done: brief.done ?? [], next: brief.items.map((item, index) => ({ item, position: index + 1 })), waiting: [] };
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
