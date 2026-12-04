import type { BriefDay, BriefDone, BriefItem } from "./briefTypes";

/** A list item with its 1-based place in the brief, the key its feedback is stored under. */
export type PlacedItem = { readonly item: BriefItem; readonly position: number };

/** The standup's three parts: yesterday's done work, today's work, and what waits on the person. */
export type StandupParts = {
  readonly done: readonly BriefDone[];
  readonly next: readonly PlacedItem[];
  readonly waiting: readonly PlacedItem[];
};

export function standupParts(brief: BriefDay): StandupParts {
  const placed = brief.items.map((item, index) => ({ item, position: index + 1 }));
  return {
    done: brief.done ?? [],
    next: placed.filter(({ item }) => !item.waiting),
    waiting: placed.filter(({ item }) => Boolean(item.waiting)),
  };
}

export type StandupLabels = {
  /** Heading for yesterday, already naming its date. */
  readonly yesterday: string;
  readonly today: string;
  readonly waiting: string;
};

/**
 * The standup as plain text for a team channel or a note: the three parts as headed lists,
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
    // The question names what it is about, so it stands alone without the item's title.
    block(labels.waiting, parts.waiting.filter(kept).map(({ item }) => item.waiting ?? item.title)),
  ].filter(Boolean).join("\n\n");
}
