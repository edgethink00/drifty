import driftyWordmarkDataUrl from "../../assets/drifty-wordmark.png?inline";
import { escapeXml } from "../share/badgeSvg";

/** Same frame as the day and week share cards, so every Drifty card posts at one size. */
export const ACHIEVEMENT_SHARE_SIZE = { width: 1200, height: 900 } as const;

/** What the image says, already in the person's language. */
export type AchievementShareContent = {
  readonly eyebrow: string;
  readonly name: string;
  readonly condition: string;
  /** "November 20 · 6h 12m tracked, no drift": the day that earned it and what it reached. */
  readonly day: string | null;
  /** "Earned by 0.7% of Drifty users"; null until shares of users exist. */
  readonly rarity: string | null;
  /** The medal as a data URL: an SVG drawn as an image loads nothing from outside itself. */
  readonly medalDataUrl: string | null;
  readonly language: string;
};

// The day card's palette (shareCardUnifiedSvg, dark) with the achievements' gold.
const INK = "#f1f0e7";
const SOFT = "#a6a79c";
const BG = "#171914";
const GOLD = "#e2c078";
// A card drawn as an image cannot use the app's web fonts; name the system faces, Hangul and Windows included.
const FONT = "'Avenir Next', -apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', 'Segoe UI Variable Display', 'Segoe UI', 'Malgun Gothic', sans-serif";

/** Rough width in ems: wide scripts take a full em, Latin a little over half. */
function ems(text: string): number {
  return [...text].reduce((sum, char) => sum + (/[\u1100-\uffdc]/u.test(char) ? 1 : char === " " ? 0.3 : 0.56), 0);
}

/** The largest size up to `size` at which the text fits one line. */
function fitSize(text: string, size: number, maxWidth: number, floor: number): number {
  const width = ems(text);
  return width === 0 ? size : Math.max(floor, Math.min(size, maxWidth / width));
}

/**
 * Break at spaces into at most `maxLines` lines, balanced so a second line is
 * never one stranded word; the last line ends with an ellipsis when text is left over.
 */
function wrapLines(text: string, size: number, maxWidth: number, maxLines: number): string[] {
  const words = text.split(" ");
  if (ems(text) * size > maxWidth && maxLines >= 2 && words.length > 1) {
    // Two lines: split where the longer half is shortest, if both halves fit.
    let best: [string, string] | null = null;
    for (let index = 1; index < words.length; index += 1) {
      const pair: [string, string] = [words.slice(0, index).join(" "), words.slice(index).join(" ")];
      const longest = Math.max(ems(pair[0]), ems(pair[1])) * size;
      if (longest <= maxWidth && (!best || longest < Math.max(ems(best[0]), ems(best[1])) * size)) best = pair;
    }
    if (best) return best;
  }
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? line + " " + word : word;
    if (ems(next) * size <= maxWidth || !line) line = next;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  kept[maxLines - 1] = kept[maxLines - 1]!.replace(/\s*\S*$/u, "") + "…";
  return kept;
}

function text(value: string, x: number, y: number, size: number, fill: string, weight = 400): string {
  return `<text x="${x}" y="${y}" font-family="${FONT}" font-size="${size.toFixed(1)}" font-weight="${weight}" fill="${fill}" text-anchor="middle">${escapeXml(value)}</text>`;
}

/** The new-achievement share image: the medal over its name, rule, day and share of users, Drifty's mark at the foot. */
export function renderAchievementShareSvg(content: AchievementShareContent): string {
  const { width: W, height: H } = ACHIEVEMENT_SHARE_SIZE;
  const center = W / 2;
  const parts: string[] = [];
  parts.push(text(content.eyebrow, center, 100, 30, GOLD, 600));
  if (content.medalDataUrl) {
    // A soft contact shadow, narrower than the medal, so it reads as the medal resting rather than a bar under it.
    parts.push(`<ellipse cx="${center}" cy="432" rx="92" ry="9" fill="#000" opacity=".5" filter="url(#soft)"/>`);
    parts.push(`<image x="${center - 170}" y="100" width="340" height="340" href="${content.medalDataUrl}"/>`);
  }
  let y = 520;
  parts.push(text(content.name, center, y, fitSize(content.name, 68, 1000, 44), INK, 700));
  y += 52;
  for (const line of wrapLines(content.condition, 30, 980, 2)) {
    parts.push(text(line, center, y, 30, SOFT));
    y += 42;
  }
  if (content.day) {
    y += 12;
    parts.push(text(content.day, center, y, fitSize(content.day, 30, 980, 22), INK, 500));
    y += 42;
  }
  if (content.rarity) {
    y += 18;
    parts.push(text(content.rarity, center, y, fitSize(content.rarity, 34, 980, 24), GOLD, 600));
  }
  const mark = `<svg x="84" y="793" width="148" height="41" viewBox="48 236 1680 471" preserveAspectRatio="xMinYMid meet"><image width="2030" height="1035" href="${driftyWordmarkDataUrl}" filter="url(#invert)"/></svg>`;
  const site = `<text x="1116" y="834" font-family="${FONT}" font-size="34" fill="${SOFT}" text-anchor="end" letter-spacing="0.6">drifty.so</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" lang="${escapeXml(content.language)}" role="img" aria-label="${escapeXml(content.name)}"><defs>`
    + `<radialGradient id="glow" cx=".5" cy=".3" r=".55"><stop offset="0" stop-color="${GOLD}" stop-opacity=".16"/><stop offset="1" stop-color="${GOLD}" stop-opacity="0"/></radialGradient>`
    + `<filter id="soft" x="-50%" y="-200%" width="200%" height="500%"><feGaussianBlur stdDeviation="14"/></filter>`
    + `<filter id="invert"><feColorMatrix type="matrix" values="-1 0 0 0 1 0 -1 0 0 1 0 0 -1 0 1 0 0 0 1 0"/></filter>`
    + `</defs><rect width="${W}" height="${H}" fill="${BG}"/><rect width="${W}" height="${H}" fill="url(#glow)"/>${parts.join("")}${mark}${site}</svg>`;
}

/** Read a bundled image into a data URL for the share image; null when it cannot be read. */
export async function imageDataUrl(url: string): Promise<string | null> {
  const response = await fetch(url);
  if (!response.ok) return null;
  const blob = await response.blob();
  return await new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });
}
