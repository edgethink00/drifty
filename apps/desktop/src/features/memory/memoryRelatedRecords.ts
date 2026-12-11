import type { MemoryWikiLine, MemoryWikiPage } from "../screen-context/memoryWire";
import { normalize } from "./memoryWikiModel";

const PARTICLES = ["에게서는", "님께서", "님에게", "님께", "님과", "님은", "님이", "에게", "한테", "에서는", "에서", "으로", "과의", "와의", "님", "씨", "께서", "부터", "까지", "이", "가", "은", "는", "을", "를", "의", "과", "와", "에", "로", "도", "만"];
const REFERENCE = /(?:https?:\/\/github\.com\/([a-z0-9_.-]+\/[a-z0-9_.-]+)\/(?:pull|issues)\/(\d+)\b|(?<![\w./-])([a-z0-9_.-]+\/[a-z0-9_.-]+)#(\d+)\b)/gi;

type RecordMatch = { readonly page: MemoryWikiPage; readonly line: MemoryWikiLine };

export type RecordMatchGroup = {
  readonly app: string;
  readonly firstSeenAt: number;
  readonly records: readonly RecordMatch[];
};

/** Exact terms in remembered lines. A name in a summary alone is not a sighting. */
export function matchingRecords(pages: readonly MemoryWikiPage[], query: string): RecordMatchGroup[] {
  const term = normalize(query);
  if (!/[\p{L}\p{N}]/u.test(term)) return [];
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}_-])${escaped}(?:${PARTICLES.join("|")})?(?![\\p{L}\\p{N}_-])`, "u");
  const groups = new Map<string, { app: string; firstSeenAt: number; records: RecordMatch[] }>();
  for (const page of pages) {
    for (const line of page.lines) {
      if (line.status !== "current" || !pattern.test(normalize(line.text))) continue;
      const key = JSON.stringify([line.app, line.firstSeenAt]);
      let group = groups.get(key);
      if (!group) {
        group = { app: line.app, firstSeenAt: line.firstSeenAt, records: [] };
        groups.set(key, group);
      }
      group.records.push({ page, line });
    }
  }
  return [...groups.values()].sort((a, b) => b.firstSeenAt - a.firstSeenAt);
}

function referenceRows(page: MemoryWikiPage) {
  return page.lines.filter((line) => line.status === "current").flatMap((line) => {
    const refs = new Set([...normalize(line.text).matchAll(REFERENCE)]
      .map((match) => `${match[1] ?? match[3]}#${match[2] ?? match[4]}`));
    return refs.size ? [{ line, refs }] : [];
  });
}

export type RelatedRecord = {
  readonly page: MemoryWikiPage;
  readonly here: MemoryWikiLine;
  readonly there: MemoryWikiLine;
  readonly references: readonly string[];
};

/** Both current lines must cite the same issue or pull request. */
export function relatedRecords(source: MemoryWikiPage, pages: readonly MemoryWikiPage[]): RelatedRecord[] {
  if (source.kind !== "project") return [];
  const anchor = referenceRows(source);
  if (!anchor.length) return [];
  const candidates: RelatedRecord[] = [];
  for (const page of pages) {
    if (page.kind !== "project" || page.id === source.id) continue;
    const rows = referenceRows(page);
    let best: RelatedRecord | undefined;
    for (const here of anchor) {
      for (const there of rows) {
        const references = [...here.refs].filter((ref) => there.refs.has(ref));
        if (references.length > (best?.references.length ?? 0)) {
          best = { page, here: here.line, there: there.line, references };
        }
      }
    }
    if (best) candidates.push(best);
  }
  return candidates.sort((a, b) => b.references.length - a.references.length || b.there.observedAt - a.there.observedAt).slice(0, 3);
}
