export type Tile = { readonly index: number; readonly x: number; readonly y: number; readonly width: number; readonly height: number };

/**
 * Splits a box between people so each tile's area is their share. Halving by
 * weight keeps tiles close to square and in list order, and always fills the
 * box, whether two people are on the page or twenty.
 */
export function shareTiles(weights: readonly number[], width: number, height: number, gap: number): Tile[] {
  const tiles: Tile[] = [];
  const sum = (from: number, to: number) => weights.slice(from, to).reduce((total, value) => total + value, 0);
  const place = (from: number, to: number, x: number, y: number, w: number, h: number) => {
    if (to - from <= 1) {
      if (to > from) tiles.push({ index: from, x, y, width: w, height: h });
      return;
    }
    const total = sum(from, to);
    let cut = from + 1;
    for (let next = from + 2; next < to; next += 1) {
      if (Math.abs(sum(from, next) - total / 2) < Math.abs(sum(from, cut) - total / 2)) cut = next;
    }
    const share = total > 0 ? sum(from, cut) / total : 0.5;
    if (w >= h * 1.05) {
      const first = (w - gap) * share;
      place(from, cut, x, y, first, h);
      place(cut, to, x + first + gap, y, w - gap - first, h);
    } else {
      const first = (h - gap) * share;
      place(from, cut, x, y, w, first);
      place(cut, to, x, y + first + gap, w, h - gap - first);
    }
  };
  place(0, weights.length, 0, 0, width, height);
  return tiles;
}

type Rgb = readonly [number, number, number];
const rgb = (hex: string): Rgb => [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16)) as unknown as Rgb;
const ramp = (...stops: readonly string[]) => stops.map(rgb);

/** The viewer's field is the app's green; friends take one of ten others, dark at the foot so words read on it. */
export const SELF_FIELD = ramp("0e2015", "2f5a2c", "86ac4a", "e9efb6");
export const FRIEND_FIELDS: readonly (readonly Rgb[])[] = [
  ramp("210f1b", "80292b", "de6f3e", "f6cb93"),
  ramp("0b1230", "27448e", "7ea5dc", "e6e4dc"),
  ramp("1d1413", "6b4530", "c89860", "f2e0be"),
  ramp("1b1026", "5a2f6e", "bd78a7", "f3cfc6"),
  ramp("071d22", "1a5862", "6bb3a6", "e4ebcb"),
  ramp("260e12", "8f2f3b", "e6848a", "f8dccf"),
  ramp("12161c", "394857", "93a5af", "e9e8e0"),
  ramp("1a1210", "7a3520", "c9723c", "ecc98f"),
  ramp("0a1a2c", "215a80", "6fb3cf", "e8e6d2"),
  ramp("17170c", "5c5522", "b9a951", "f1ebc0"),
];

/** Fills `data` (RGBA, width × height) with one slow, folded field of the ramp's colours. */
export function paintField(data: Uint8ClampedArray, width: number, height: number, stops: readonly Rgb[], seed: number, phase: number): void {
  const last = stops.length - 1;
  for (let y = 0; y < height; y += 1) {
    const v = (y / height) * 1.15;
    for (let x = 0; x < width; x += 1) {
      const u = (x / height) * 1.15 + seed;
      const fold = Math.sin(u * 2.1 + phase + Math.sin(v * 2.7 + seed) * 1.1);
      const drift = Math.sin(v * 2.9 + fold * 1.3 + u * 0.9 - phase * 0.6);
      const cross = Math.sin((u + v) * 1.7 + drift * 1.5 + seed);
      const level = (0.5 + 0.27 * drift + 0.23 * cross) * 0.8 + 0.34 * (1 - y / height) - 0.15;
      const at = Math.max(0, Math.min(0.999, level)) * last;
      const step = Math.floor(at);
      const mix = (at - step) ** 2 * (3 - 2 * (at - step));
      const from = stops[step]!;
      const to = stops[step + 1]!;
      const offset = (y * width + x) * 4;
      for (let channel = 0; channel < 3; channel += 1) data[offset + channel] = from[channel]! + (to[channel]! - from[channel]!) * mix;
      data[offset + 3] = 255;
    }
  }
}

/** A stable number for a person, so their field keeps its shape. */
export function fieldSeed(id: string): number {
  let hash = 7;
  for (const letter of id) hash = (hash * 31 + (letter.codePointAt(0) ?? 0)) % 9973;
  return (hash / 9973) * 40;
}
