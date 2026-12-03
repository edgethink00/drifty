import driftyWordmarkDataUrl from "../../assets/drifty-wordmark.png?inline";
import { escapeXml } from "../share/badgeSvg";

/** Same frame as the day and week share cards, so every Drifty card posts at one size. */
export const ACHIEVEMENT_SHARE_SIZE = { width: 1200, height: 900 } as const;

export type AchievementShareTheme = "light" | "dark";

/** What the image says, already in the person's language. */
export type AchievementShareContent = {
  readonly eyebrow: string;
  readonly name: string;
  readonly condition: string;
  /** The day that earned it ("November 20"). */
  readonly day: string | null;
  /** What that day reached ("6h 12m tracked, no drift"). */
  readonly figure: string | null;
  /** The share of users as its figure ("0.7%") with its words under it, gold when rare as in the app; null until shares exist. */
  readonly rarity: { readonly figure: string; readonly caption: string; readonly notable: boolean } | null;
  /** The medal as a data URL: an SVG drawn as an image loads nothing from outside itself. */
  readonly medalDataUrl: string | null;
  /** The medal's enamel colour as #rrggbb: the card is lit and tinted with it, so the medal sits in its own light. */
  readonly tint: string;
  readonly theme: AchievementShareTheme;
  readonly language: string;
};

type Rgb = readonly [number, number, number];

// A card drawn as an image cannot use the app's web fonts; name the system faces, Hangul and Windows included.
const FONT = "'Avenir Next', -apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', 'Segoe UI Variable Display', 'Segoe UI', 'Malgun Gothic', sans-serif";

/** The medal on the left half, the words on the right, both centred on one line. The baked medal is 384px; past about 1.25× it softens. */
const MEDAL = { size: 480, cx: 322, cy: 420 } as const;
const COLUMN = { x: 640, width: 480 } as const;

function parseHex(hex: string): Rgb {
  const value = Number.parseInt(hex.replace("#", ""), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function mix(from: Rgb, to: Rgb, amount: number): Rgb {
  return from.map((channel, index) => Math.round(channel * (1 - amount) + to[index]! * amount)) as unknown as Rgb;
}

const css = (color: Rgb) => "rgb(" + color.join(",") + ")";

/** Rough width in ems: wide scripts take a full em, Latin a little over half. */
function ems(text: string): number {
  return [...text].reduce((sum, char) => sum + (/[\u1100-\uffdc]/u.test(char) ? 1 : char === " " ? 0.3 : 0.56), 0);
}

/**
 * Break at spaces into at most `maxLines` lines, balanced so a second line is
 * never one stranded word; the last line ends with an ellipsis when text is left over.
 */
function wrapLines(text: string, size: number, maxWidth: number, maxLines: number): string[] {
  const words = text.split(" ");
  if (ems(text) * size <= maxWidth || words.length === 1) return [text];
  if (maxLines >= 2) {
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

type Line = { readonly text: string; readonly size: number; readonly fill: string; readonly weight: number; readonly y: number; readonly spacing?: number };

function line({ text, size, fill, weight, y, spacing }: Line): string {
  return '<text x="' + COLUMN.x + '" y="' + y.toFixed(1) + '" font-family="' + FONT + '" font-size="' + size.toFixed(1) + '" font-weight="' + weight + '" fill="' + fill + '"'
    + (spacing ? ' letter-spacing="' + spacing + '"' : "") + ">" + escapeXml(text) + "</text>";
}

/**
 * The new-achievement share image. The medal is large on the left, standing in
 * a pool of its own enamel colour on a ground tinted the same way, so it belongs
 * to the card; the name, rule, day and share of users read down the right; the
 * Drifty mark sits at the foot.
 */
export function renderAchievementShareSvg(content: AchievementShareContent): string {
  const { width: W, height: H } = ACHIEVEMENT_SHARE_SIZE;
  const dark = content.theme === "dark";
  const tint = parseHex(content.tint);
  const ground = dark ? mix(tint, [14, 15, 13], 0.86) : mix(tint, [245, 243, 236], 0.9);
  const groundEdge = dark ? mix(tint, [8, 9, 8], 0.93) : mix(tint, [238, 235, 226], 0.86);
  const light = dark ? mix(tint, [255, 255, 255], 0.15) : mix(tint, [255, 255, 255], 0.35);
  const ink = dark ? "#f3f2ea" : "#1b1c17";
  const soft = dark ? "rgba(243,242,234,.64)" : "rgba(27,28,23,.62)";
  const accent = css(dark ? mix(tint, [255, 255, 255], 0.55) : mix(tint, [20, 20, 18], 0.45));
  const gold = dark ? "#e6c27a" : "#8a6a2f";

  // The words, laid out first so the block can be centred on the medal.
  // Bold Latin runs about a tenth wider than ems() counts. The name shrinks to 44 to stay on one line
  // before it breaks, so "Not a moment adrift" never leaves one word stranded below.
  const nameWidth = COLUMN.width / 1.1;
  const nameSize = Math.max(44, Math.min(64, nameWidth / Math.max(1, ems(content.name))));
  const lines: (Omit<Line, "y"> & { readonly gap: number })[] = [];
  lines.push({ text: content.eyebrow, size: 24, fill: accent, weight: 700, spacing: 0.5, gap: 24 });
  wrapLines(content.name, nameSize, nameWidth, 2).forEach((text, index) => lines.push({ text, size: nameSize, fill: ink, weight: 700, gap: index ? nameSize * 1.12 : 26 + nameSize * 0.97 }));
  wrapLines(content.condition, 27, COLUMN.width, 3).forEach((text, index) => lines.push({ text, size: 27, fill: soft, weight: 400, gap: index ? 38 : 52 }));
  const ruleGap = 40;
  const facts: (Omit<Line, "y"> & { readonly gap: number })[] = [];
  if (content.day) facts.push({ text: content.day, size: 28, fill: ink, weight: 500, gap: 56 });
  if (content.figure) facts.push({ text: content.figure, size: 26, fill: soft, weight: 400, gap: content.day ? 38 : 56 });
  if (content.rarity) {
    facts.push({ text: content.rarity.figure, size: 84, fill: content.rarity.notable ? gold : ink, weight: 700, spacing: -1, gap: facts.length ? 86 : 100 });
    facts.push({ text: content.rarity.caption, size: 24, fill: soft, weight: 400, gap: 40 });
  }
  const height = [...lines, ...facts].reduce((sum, entry) => sum + entry.gap, 0) + (facts.length ? ruleGap : 0);
  let y = MEDAL.cy - height / 2 + 10;
  const text: string[] = [];
  for (const entry of lines) {
    y += entry.gap;
    text.push(line({ ...entry, y }));
  }
  if (facts.length) {
    y += ruleGap;
    text.push('<rect x="' + COLUMN.x + '" y="' + (y - 20).toFixed(1) + '" width="56" height="3" rx="1.5" fill="' + accent + '" opacity=".7"/>');
    for (const entry of facts) {
      y += entry.gap;
      text.push(line({ ...entry, y }));
    }
  }

  const { size: M, cx, cy } = MEDAL;
  const medal = content.medalDataUrl
    ? '<circle cx="' + cx + '" cy="' + cy + '" r="380" fill="url(#pool)"/>'
      // The baked medal keeps a tenth clear on each side; its contact shadow sits at the visible foot.
      + '<ellipse cx="' + cx + '" cy="' + (cy + M * 0.4) + '" rx="' + M * 0.28 + '" ry="14" fill="#000" opacity="' + (dark ? 0.55 : 0.22) + '" filter="url(#soft)"/>'
      + '<image x="' + (cx - M / 2) + '" y="' + (cy - M / 2) + '" width="' + M + '" height="' + M + '" href="' + content.medalDataUrl + '"/>'
    : "";
  const mark = '<svg x="84" y="796" width="140" height="38" viewBox="48 236 1680 471" preserveAspectRatio="xMinYMid meet"><image width="2030" height="1035" href="' + driftyWordmarkDataUrl + '"' + (dark ? ' filter="url(#invert)"' : "") + "/></svg>";
  const site = '<text x="1116" y="830" font-family="' + FONT + '" font-size="30" fill="' + soft + '" text-anchor="end">drifty.so</text>';
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + " " + H + '" lang="' + escapeXml(content.language) + '" role="img" aria-label="' + escapeXml(content.name) + '"><defs>'
    + '<radialGradient id="ground" cx=".27" cy=".46" r=".9"><stop offset="0" stop-color="' + css(ground) + '"/><stop offset="1" stop-color="' + css(groundEdge) + '"/></radialGradient>'
    + '<radialGradient id="pool" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="' + css(light) + '" stop-opacity="' + (dark ? 0.5 : 0.75) + '"/><stop offset=".55" stop-color="' + css(light) + '" stop-opacity="' + (dark ? 0.16 : 0.25) + '"/><stop offset="1" stop-color="' + css(light) + '" stop-opacity="0"/></radialGradient>'
    + '<filter id="soft" x="-50%" y="-300%" width="200%" height="700%"><feGaussianBlur stdDeviation="16"/></filter>'
    + '<filter id="invert"><feColorMatrix type="matrix" values="-1 0 0 0 1 0 -1 0 0 1 0 0 -1 0 1 0 0 0 1 0"/></filter>'
    + '</defs><rect width="' + W + '" height="' + H + '" fill="url(#ground)"/>' + medal + text.join("") + mark + site + "</svg>";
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

