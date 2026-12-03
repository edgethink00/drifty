import driftyWordmarkDataUrl from "../../assets/drifty-wordmark.png?inline";
import { escapeXml } from "../share/badgeSvg";

/**
 * Square (as Steam, Cursor and GitHub's desktop cards are) or the 1200×900 of
 * Drifty's day and week cards. One is used; nobody picks.
 */
export type AchievementShareFormat = "square" | "landscape";
export type AchievementShareTheme = "light" | "dark";

export const ACHIEVEMENT_SHARE_SIZES: Readonly<Record<AchievementShareFormat, { readonly width: number; readonly height: number }>> = {
  square: { width: 1080, height: 1080 },
  landscape: { width: 1200, height: 900 },
};

/** The shape every achievement image takes. */
export const ACHIEVEMENT_SHARE_FORMAT: AchievementShareFormat = "landscape";

/** Loop only: how the image sets itself apart from the share dialog's grey stage. */
export const ACHIEVEMENT_SHARE_LOOK: "flat" | "tinted" | "panel" = "tinted";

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
  readonly format: AchievementShareFormat;
  readonly language: string;
};

type Rgb = readonly [number, number, number];

// A card drawn as an image cannot use the app's web fonts; name the system faces, Hangul and Windows included.
const FONT = "'Avenir Next', -apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', 'Segoe UI Variable Display', 'Segoe UI', 'Malgun Gothic', sans-serif";
/** The hourglass alone, cut tight from the wordmark image (2030×1035): its ink spans x 48–365, y 252–602. */
const MARK_VIEWBOX = "48 252 317 350";
const MARK_ASPECT = 317 / 350;
/** Height of a lowercase ascender ("d") in the address's faces, as a share of the font size (Avenir Next 0.756). */
const ASCENDER = 0.756;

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
 * Break at spaces into at most maxLines lines, balanced so a second line is
 * never one stranded word; the last line ends with an ellipsis when text is left over.
 */
function wrapLines(text: string, size: number, maxWidth: number, maxLines: number): string[] {
  const words = text.split(" ");
  if (ems(text) * size <= maxWidth || words.length === 1) return [text];
  if (maxLines >= 2) {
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

/** Fit a bold name on one line between floor and size before it may break (bold Latin runs about a tenth wider than ems() counts). */
function nameSizeFor(name: string, size: number, floor: number, width: number): number {
  return Math.max(floor, Math.min(size, width / 1.1 / Math.max(1, ems(name))));
}

type Entry = { readonly text: string; readonly size: number; readonly fill: string; readonly weight: number; readonly gap: number; readonly spacing?: number };

function textAt(entry: Entry, x: number, y: number, anchor: "start" | "middle"): string {
  return '<text x="' + x + '" y="' + y.toFixed(1) + '" text-anchor="' + anchor + '" font-family="' + FONT + '" font-size="' + entry.size.toFixed(1) + '" font-weight="' + entry.weight + '" fill="' + entry.fill + '"'
    + (entry.spacing ? ' letter-spacing="' + entry.spacing + '"' : "") + ">" + escapeXml(entry.text) + "</text>";
}

type Palette = { readonly ground: Rgb; readonly groundEdge: Rgb; readonly light: Rgb; readonly ink: string; readonly soft: string; readonly accent: string; readonly gold: string; readonly card: string; readonly dark: boolean };

function palette(content: AchievementShareContent): Palette {
  const dark = content.theme === "dark";
  const tint = parseHex(content.tint);
  const strong = ACHIEVEMENT_SHARE_LOOK !== "flat";
  return {
    dark,
    ground: dark ? mix(tint, [16, 18, 16], strong ? 0.72 : 0.86) : mix(tint, [247, 245, 238], strong ? 0.7 : 0.9),
    groundEdge: dark ? mix(tint, [8, 9, 8], strong ? 0.84 : 0.93) : mix(tint, [236, 232, 220], strong ? 0.6 : 0.86),
    light: dark ? mix(tint, [255, 255, 255], 0.15) : mix(tint, [255, 255, 255], 0.35),
    ink: dark ? "#f3f2ea" : "#1b1c17",
    soft: dark ? "rgba(243,242,234,.64)" : "rgba(27,28,23,.62)",
    accent: css(dark ? mix(tint, [255, 255, 255], 0.55) : mix(tint, [20, 20, 18], 0.45)),
    gold: dark ? "#e6c27a" : "#8a6a2f",
    card: dark ? "#23261c" : "#fbfaf4",
  };
}

/** The medal standing in a pool of its own colour, its contact shadow at the visible foot (the bake keeps a tenth clear). */
function medal(content: AchievementShareContent, p: Palette, cx: number, cy: number, size: number): string {
  if (!content.medalDataUrl) return "";
  return '<circle cx="' + cx + '" cy="' + cy + '" r="' + size * 0.78 + '" fill="url(#pool)"/>'
    + '<ellipse cx="' + cx + '" cy="' + (cy + size * 0.4) + '" rx="' + size * 0.28 + '" ry="' + size * 0.027 + '" fill="#000" opacity="' + (p.dark ? 0.55 : 0.22) + '" filter="url(#soft)"/>'
    + '<image x="' + (cx - size / 2) + '" y="' + (cy - size / 2) + '" width="' + size + '" height="' + size + '" href="' + content.medalDataUrl + '"/>';
}

/**
 * Drifty's hourglass beside its address, one lockup in the corner as Cursor
 * signs its cards. The mark stands on the text's baseline and is as tall as
 * the "d" of drifty.so, so the two read as one line.
 */
function lockup(p: Palette, x: number, baseline: number, size: number): string {
  const markHeight = size * ASCENDER;
  const markWidth = markHeight * MARK_ASPECT;
  return '<svg x="' + x + '" y="' + (baseline - markHeight).toFixed(2) + '" width="' + markWidth.toFixed(2) + '" height="' + markHeight.toFixed(2) + '" viewBox="' + MARK_VIEWBOX + '"><image width="2030" height="1035" href="' + driftyWordmarkDataUrl + '"' + (p.dark ? ' filter="url(#invert)"' : "") + "/></svg>"
    + '<text x="' + (x + markWidth + size * 0.38).toFixed(2) + '" y="' + baseline + '" font-family="' + FONT + '" font-size="' + size + '" font-weight="500" fill="' + p.ink + '" opacity=".78" letter-spacing="0.3">drifty.so</text>';
}

function wrap(content: AchievementShareContent, p: Palette, body: string, poolCenter: { readonly cx: number; readonly cy: number }): string {
  const { width: W, height: H } = ACHIEVEMENT_SHARE_SIZES[content.format];
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + " " + H + '" lang="' + escapeXml(content.language) + '" role="img" aria-label="' + escapeXml(content.name) + '"><defs>'
    + '<radialGradient id="ground" cx="' + poolCenter.cx + '" cy="' + poolCenter.cy + '" r=".9"><stop offset="0" stop-color="' + css(p.ground) + '"/><stop offset="1" stop-color="' + css(p.groundEdge) + '"/></radialGradient>'
    + '<radialGradient id="pool" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="' + css(p.light) + '" stop-opacity="' + (p.dark ? 0.5 : 0.75) + '"/><stop offset=".55" stop-color="' + css(p.light) + '" stop-opacity="' + (p.dark ? 0.16 : 0.25) + '"/><stop offset="1" stop-color="' + css(p.light) + '" stop-opacity="0"/></radialGradient>'
    + '<filter id="soft" x="-50%" y="-300%" width="200%" height="700%"><feGaussianBlur stdDeviation="16"/></filter>'
    + '<filter id="lift" x="-20%" y="-20%" width="140%" height="150%"><feGaussianBlur stdDeviation="22"/></filter>'
    + '<filter id="invert"><feColorMatrix type="matrix" values="-1 0 0 0 1 0 -1 0 0 1 0 0 -1 0 1 0 0 0 1 0"/></filter>'
    + '</defs><rect width="' + W + '" height="' + H + '" fill="url(#ground)"/>' + body + "</svg>";
}

/** The day and what it reached as one line ("November 20 · 6h 12m tracked, no drift"). */
function dayLine(content: AchievementShareContent): string | null {
  return [content.day, content.figure].filter(Boolean).join(" · ") || null;
}

/** Square: the medal over a centred column, the share of users as the closing figure, the lockup bottom left. */
function renderSquare(content: AchievementShareContent): string {
  const p = palette(content);
  const { width: W, height: H } = ACHIEVEMENT_SHARE_SIZES.square;
  const cx = W / 2;
  const textWidth = 900;
  const nameSize = nameSizeFor(content.name, 66, 46, textWidth);
  const entries: Entry[] = [];
  wrapLines(content.name, nameSize, textWidth / 1.1, 2).forEach((text, index) => entries.push({ text, size: nameSize, fill: p.ink, weight: 700, gap: index ? nameSize * 1.12 : 0 }));
  wrapLines(content.condition, 28, textWidth, 2).forEach((text, index) => entries.push({ text, size: 28, fill: p.soft, weight: 400, gap: index ? 40 : 52 }));
  const day = dayLine(content);
  if (day) entries.push({ text: day, size: 28, fill: p.ink, weight: 500, gap: 58 });
  if (content.rarity) {
    entries.push({ text: content.rarity.figure, size: 76, fill: content.rarity.notable ? p.gold : p.ink, weight: 700, spacing: -1, gap: 96 });
    entries.push({ text: content.rarity.caption, size: 24, fill: p.soft, weight: 400, gap: 38 });
  }
  const medalSize = 440;
  // The medal and the words are one block, centred between the eyebrow and the lockup.
  // The bake keeps a tenth clear around the medal, so its visible height is about 0.8 of its box.
  const textHeight = entries.reduce((sum, entry) => sum + entry.gap, 0) + nameSize * 0.8 + 30;
  const blockHeight = medalSize * 0.82 + 52 + textHeight;
  const top = 120 + Math.max(0, (H - 120 - 130 - blockHeight) / 2);
  const medalCy = top + medalSize * 0.41;
  let y = top + medalSize * 0.82 + 52 + nameSize * 0.8;
  const text: string[] = [];
  entries.forEach((entry, index) => {
    if (index) y += entry.gap;
    text.push(textAt(entry, cx, y, "middle"));
  });
  // "New achievement" sits just over the medal, part of the same block.
  const eyebrow = textAt({ text: content.eyebrow, size: 26, fill: p.accent, weight: 700, gap: 0, spacing: 0.5 }, cx, top - 14, "middle");
  return wrap(content, p, medal(content, p, cx, medalCy, medalSize) + eyebrow + text.join("") + lockup(p, 72, H - 64, 30), { cx: 0.5, cy: 0.3 });
}

/** 4:3: the medal large on the left, the words reading down the right and centred on it, the lockup bottom left. */
function renderLandscape(content: AchievementShareContent): string {
  const p = palette(content);
  const { height: H } = ACHIEVEMENT_SHARE_SIZES.landscape;
  const medalSize = 440;
  const panel = ACHIEVEMENT_SHARE_LOOK === "panel";
  const medalCx = panel ? 290 : 312;
  const medalCy = 410;
  // With a panel the words sit on a paper card, as the day card's figures do.
  const panelBox = { x: 540, y: 0, w: 588, h: 0 };
  const x = panel ? panelBox.x + 52 : 590;
  const textWidth = panel ? panelBox.w - 104 : 530;
  const nameSize = nameSizeFor(content.name, 60, 40, textWidth);
  const entries: Entry[] = [];
  entries.push({ text: content.eyebrow, size: 24, fill: p.accent, weight: 700, spacing: 0.5, gap: 0 });
  wrapLines(content.name, nameSize, textWidth / 1.1, 2).forEach((text, index) => entries.push({ text, size: nameSize, fill: p.ink, weight: 700, gap: index ? nameSize * 1.12 : 26 + nameSize * 0.97 }));
  wrapLines(content.condition, 26, textWidth, 2).forEach((text, index) => entries.push({ text, size: 26, fill: p.soft, weight: 400, gap: index ? 37 : 48 }));
  const day = dayLine(content);
  if (day) entries.push({ text: day, size: 26, fill: p.ink, weight: 500, gap: 58 });
  if (content.rarity) {
    entries.push({ text: content.rarity.figure, size: 80, fill: content.rarity.notable ? p.gold : p.ink, weight: 700, spacing: -1, gap: 98 });
    entries.push({ text: content.rarity.caption, size: 23, fill: p.soft, weight: 400, gap: 38 });
  }
  const height = entries.reduce((sum, entry) => sum + entry.gap, 0);
  let y = medalCy - height / 2 + 6;
  const top = y - entries[0]!.size * 0.9;
  const text: string[] = [];
  entries.forEach((entry, index) => {
    if (index) y += entry.gap;
    text.push(textAt(entry, x, y, "start"));
  });
  const card = panel
    ? (() => {
      const py = top - 50;
      const ph = y + 24 - py + 46;
      return '<rect x="' + (panelBox.x + 6) + '" y="' + (py + 18) + '" width="' + panelBox.w + '" height="' + ph + '" rx="36" fill="#2a2a22" opacity="' + (p.dark ? 0.5 : 0.16) + '" filter="url(#lift)"/>'
        + '<rect x="' + panelBox.x + '" y="' + py + '" width="' + panelBox.w + '" height="' + ph + '" rx="36" fill="' + p.card + '"/>';
    })()
    : "";
  return wrap(content, p, medal(content, p, medalCx, medalCy, medalSize) + card + text.join("") + lockup(p, 72, H - 62, 28), { cx: 0.26, cy: 0.46 });
}

/**
 * The new-achievement share image, square or 4:3. The medal stands in a pool
 * of its own enamel colour on a ground tinted the same way, so it belongs to
 * the card; the name, rule, day and share of users read around it; Drifty's
 * hourglass and address sit together in the bottom-left corner.
 */
export function renderAchievementShareSvg(content: AchievementShareContent): string {
  return content.format === "landscape" ? renderLandscape(content) : renderSquare(content);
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

