import type { MemoryDocPoint, MemoryMe, MemoryWikiDoc, MemoryWikiPage } from "../screen-context/memoryWire";
import type { RecordMatchGroup } from "./memoryRelatedRecords";

/*
 * Once the person marks a person page as themselves, their names read as "나" ("me") wherever
 * memory shows them. The stored memory keeps the names as seen on screen; only the view changes.
 */

function escaped(value: string) {
  return value.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&");
}

/** A whole-word mention, as the engine finds one: a Korean particle may follow a Korean name. */
function mention(title: string) {
  return "(?<![\\p{L}\\p{N}_])" + escaped(title) + (/[A-Za-z0-9]$/.test(title) ? "(?![A-Za-z0-9_])" : "");
}

function plain(text: string) {
  return text.replace(/\[\[([^\]]+)\]\]/g, "$1");
}

export function namesAny(text: string, titles: readonly string[]) {
  return titles.some((title) => new RegExp(mention(title), "iu").test(plain(text)));
}

/** Person pages named among About me's people while no page is marked as the person yet. */
export function selfSuggestions(pages: readonly MemoryWikiPage[], me: MemoryMe | null, dismissed: ReadonlySet<string>) {
  if (!me || pages.some((page) => page.isSelf)) return [];
  return pages.filter((page) => page.kind === "person" && !dismissed.has(page.id) && me.people.some((point) => namesAny(point.text, [page.title])));
}

/** The person is never one of the people they work with, also for engines older than the filter. */
export function withoutSelf(me: MemoryMe | null, titles: readonly string[]): MemoryMe | null {
  if (!me || titles.length === 0) return me;
  return { ...me, people: me.people.filter((point) => !namesAny(point.text, titles)) };
}

// Korean particles after a name, and what the name and particle become for "나".
const KOREAN: readonly (readonly [string, string])[] = [
  ["님께서", "내가"], ["님이", "내가"], ["님은", "나는"], ["님의", "나의"], ["님", "나"], ["에게", "나에게"], ["이", "내가"], ["가", "내가"],
  ["은", "나는"], ["는", "나는"], ["을", "나를"], ["를", "나를"], ["의", "나의"], ["과", "나와"], ["와", "나와"], ["도", "나도"],
];
const PARTICLES = KOREAN.map(([particle]) => particle).join("|");
// Quoted text keeps the name as it was written, for instance a message someone else sent.
const QUOTED = /(“[^”]*”|"[^"]*"|‘[^’]*’|「[^」]*」|『[^』]*』)/u;

function english(possessive: boolean, start: boolean) {
  if (possessive) return start ? "My" : "my";
  return start ? "I" : "me";
}

function replaceOutsideQuotes(text: string, title: string, label: string) {
  // Stricter than finding a mention: a longer word such as "윤하람팀" is someone or something else.
  const pattern = new RegExp("(?:\\[\\[)?(?<![\\p{L}\\p{N}_])" + escaped(title) + "(?:\\]\\])?('s|" + PARTICLES + ")?(?![\\p{L}\\p{N}_])", "giu");
  return text.split(QUOTED).map((part, index) => index % 2 === 1 ? part : part.replace(pattern, (_: string, suffix: string | undefined, offset: number) => {
    if (label !== "나") return english(suffix === "'s", !part.slice(0, offset).trim() || /[.!?]\s*$/.test(part.slice(0, offset)));
    return KOREAN.find(([particle]) => particle === suffix)?.[1] ?? "나";
  })).join("");
}

/** Remembered text with the person's own names read as "me". */
export function asMe(text: string, titles: readonly string[], label: string) {
  return titles.reduce((result, title) => replaceOutsideQuotes(result, title, label), text);
}

function pointAsMe(point: MemoryDocPoint, titles: readonly string[], label: string): MemoryDocPoint {
  return { ...point, text: asMe(point.text, titles, label) };
}

function docAsMe(doc: MemoryWikiDoc | null | undefined, titles: readonly string[], label: string) {
  if (!doc) return doc;
  return { ...doc, summary: doc.summary.map((point) => pointAsMe(point, titles, label)),
    sections: doc.sections.map((section) => ({ ...section, points: section.points.map((point) => pointAsMe(point, titles, label)) })) };
}

export function pagesAsMe(pages: readonly MemoryWikiPage[], label: string): MemoryWikiPage[] {
  const titles = pages.filter((page) => page.isSelf).map((page) => page.title);
  if (titles.length === 0) return [...pages];
  return pages.map((page) => ({
    ...page,
    title: page.isSelf ? label : page.title,
    lines: page.lines.map((line) => ({ ...line, text: asMe(line.text, titles, label) })),
    doc: docAsMe(page.doc, titles, label),
  }));
}

export function meAsMe(me: MemoryMe | null, titles: readonly string[], label: string): MemoryMe | null {
  if (!me || titles.length === 0) return me;
  const point = (item: MemoryDocPoint) => pointAsMe(item, titles, label);
  return { ...me, role: me.role.map(point), owns: me.owns.map(point), people: me.people.map(point) };
}

/** Search runs on the names as remembered; its results show as the pages read. */
export function shownMatches(groups: readonly RecordMatchGroup[], pages: readonly MemoryWikiPage[]): RecordMatchGroup[] {
  const byId = new Map(pages.map((page) => [page.id, page]));
  return groups.map((group) => ({ ...group, records: group.records.map(({ page, line }) => {
    const shown = byId.get(page.id) ?? page;
    return { page: shown, line: shown.lines.find((item) => item.id === line.id) ?? line };
  }) }));
}

