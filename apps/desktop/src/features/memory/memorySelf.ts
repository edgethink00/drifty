import type { MemoryDocPoint, MemoryMe, MemoryWikiDoc, MemoryWikiPage } from "../screen-context/memoryWire";

/**
 * How the person's own page shows once they marked a person page as themselves (v0.1 comparison):
 * "page" keeps it as its own page beside About me, "merge" shows its memories inside About me,
 * and "rename" shows the person's names as "me" wherever they appear.
 */
export type SelfView = "page" | "merge" | "rename";

export function selfViewFromLocation(search = typeof window === "undefined" ? "" : window.location.search): SelfView {
  const value = new URLSearchParams(search).get("memorySelfView");
  return value === "merge" || value === "rename" ? value : "page";
}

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

// Korean particles after a name, and what they become after "나".
const KOREAN: readonly (readonly [string, string])[] = [
  ["님이", "내가"], ["님은", "나는"], ["님의", "나의"], ["님께서", "내가"], ["님", "나"], ["이", "내가"], ["가", "내가"],
  ["은", "나는"], ["는", "나는"], ["을", "나를"], ["를", "나를"], ["의", "나의"], ["과", "나와"], ["와", "나와"], ["에게", "나에게"], ["도", "나도"],
];

/** Shows the person's own names as "me" in remembered text; a link to their page goes with it. */
export function asMe(text: string, titles: readonly string[], label: string) {
  let result = text;
  for (const title of titles) {
    const particles = KOREAN.map(([particle]) => particle).join("|");
    result = result.replace(new RegExp("(?:\\[\\[)?" + mention(title) + "(?:\\]\\])?(" + particles + ")?", "giu"), (_, particle?: string) =>
      label === "나" ? KOREAN.find(([from]) => from === particle)?.[1] ?? "나" : label);
  }
  return result;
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

