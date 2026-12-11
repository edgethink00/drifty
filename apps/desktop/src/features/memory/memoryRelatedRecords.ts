import type { MemoryWikiLine, MemoryWikiPage } from "../screen-context/memoryWire";
import { normalize } from "./memoryWikiModel";

const PARTICLES = ["에게서는", "님께서", "님에게", "님께", "님과", "님은", "님이", "에게", "한테", "에서는", "에서", "으로", "과의", "와의", "님", "씨", "께서", "부터", "까지", "이", "가", "은", "는", "을", "를", "의", "과", "와", "에", "로", "도", "만"];
const COMMON = new Set([
  "drifty", "the", "and", "for", "from", "with", "this", "that", "after", "before", "then", "did", "has", "was", "were",
  "app", "apps", "project", "test", "tests", "testing", "release", "version", "build", "fixed", "updated", "check", "passed", "plan",
  "chrome", "safari", "mac", "macos", "windows", "linux", "production", "debug",
  "기록", "작업", "프로젝트", "문서", "수정", "버전", "검증", "확인", "결과", "테스트", "진행", "완료", "배포", "릴리스", "정리", "기존", "관련",
  "아직", "보인다", "않았다", "있다", "있었다", "봤다", "된다", "했다", "않음", "작업중", "빌드",
]);
const REGULAR_WORD = /[\p{L}][\p{L}\p{N}]*/gu;
const REFERENCE = /(?:https?:\/\/github\.com\/([a-z0-9_.-]+\/[a-z0-9_.-]+)\/(?:pull|issues)\/(\d+)\b|(?<![\w./-])([a-z0-9_.-]+\/[a-z0-9_.-]+)#(\d+)\b)/gi;
const VERSION = /(?<![a-z0-9.])v?(\d+\.\d+\.\d+)(?!\d|\.\d)/gi;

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

function terms(value: string): Set<string> {
  const words = (value.match(REGULAR_WORD) ?? []).map((word) => {
    const suffix = /[가-힣]$/u.test(word) && PARTICLES.find((part) => word.length >= part.length + 2 && word.endsWith(part));
    return suffix ? word.slice(0, -suffix.length) : word;
  });
  return new Set(words.filter((word) => !COMMON.has(word) && word.length >= (/[a-z]/u.test(word) ? 3 : 2)));
}

function shared(a: ReadonlySet<string>, b: ReadonlySet<string>): string[] {
  return [...a].filter((word) => b.has(word));
}

function identify(value: string) {
  const text = normalize(value);
  return {
    terms: terms(text),
    refs: new Set([...text.matchAll(REFERENCE)].map((match) => `${match[1] ?? match[3]}#${match[2] ?? match[4]}`)),
    versions: new Set([...text.matchAll(VERSION)].map((match) => match[1])),
  };
}

function projectEvidence(page: MemoryWikiPage) {
  const title = identify(page.title);
  const rows = page.lines.filter((line) => line.status === "current").map((line) => {
    const found = identify(line.text);
    return { line, ...found, versions: found.versions.size ? found.versions : title.versions };
  });
  return {
    title, rows,
    refs: new Set(rows.flatMap((row) => [...row.refs])),
    versions: new Set(rows.flatMap((row) => [...row.versions])),
  };
}

export type RelatedRecord = {
  readonly page: MemoryWikiPage;
  readonly here: MemoryWikiLine;
  readonly there: MemoryWikiLine;
  readonly reason: { readonly kind: "reference" | "clues"; readonly values: readonly string[] };
};

/** Suggest reading together, using both current lines. A version alone is only a project candidate. */
export function relatedRecords(source: MemoryWikiPage, pages: readonly MemoryWikiPage[], linkedIds: ReadonlySet<string>): RelatedRecord[] {
  if (source.kind !== "project") return [];
  const anchor = projectEvidence(source);
  const candidates: { record: RelatedRecord; rank: number }[] = [];
  for (const page of pages) {
    if (page.kind !== "project" || page.id === source.id) continue;
    const candidate = projectEvidence(page);
    const titleWords = shared(anchor.title.terms, candidate.title.terms);
    const known = linkedIds.has(page.id);
    const sharedRefs = shared(anchor.refs, candidate.refs);
    const sharedVersions = shared(anchor.versions, candidate.versions);
    if (!sharedRefs.length && (known || (titleWords.length < 2 && !sharedVersions.length))) continue;
    const titleRank = Math.min(titleWords.length, 6);
    // Once a pair reaches the page's upper bound, later ties cannot improve it.
    const maxRank = sharedRefs.length ? 100 + sharedRefs.length : (sharedVersions.length ? 10 : 0) + 6 + titleRank;
    let best: (typeof candidates)[number] | undefined;
    evidence: for (const here of anchor.rows) {
      for (const there of candidate.rows) {
        const refs = shared(here.refs, there.refs);
        if (known && !refs.length) continue;
        // Equal numbers in different repositories identify different objects.
        if (!refs.length && [...here.refs].some((a) => [...there.refs].some((b) => a.split("#")[1] === b.split("#")[1]))) continue;
        const versions = shared(here.versions, there.versions);
        if (!refs.length && here.versions.size && there.versions.size && !versions.length) continue;
        const cues = shared(here.terms, there.terms).filter((term) => !/^v\d/u.test(term));
        if (!refs.length && !(titleWords.length >= 2 && cues.length >= 2) && !(versions.length && cues.length)) continue;
        const rank = refs.length ? 100 + refs.length : (versions.length ? 10 : 0) + Math.min(cues.length, 6) + titleRank;
        if (!best || rank > best.rank) {
          const values = refs.length ? refs : [...versions, ...cues].slice(0, 3);
          best = { rank, record: { page, here: here.line, there: there.line, reason: { kind: refs.length ? "reference" : "clues", values } } };
          if (rank === maxRank) break evidence;
        }
      }
    }
    if (best) candidates.push(best);
  }
  return candidates.sort((a, b) => b.rank - a.rank || b.record.there.observedAt - a.record.there.observedAt).slice(0, 3).map(({ record }) => record);
}
