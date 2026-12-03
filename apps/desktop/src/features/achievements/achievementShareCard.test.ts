import { describe, expect, it } from "vitest";
import { renderAchievementShareSvg, type AchievementShareContent } from "./achievementShareCard";

const base: AchievementShareContent = {
  eyebrow: "New achievement",
  name: "Not a moment adrift",
  condition: "A day of 4+ recorded hours, 2+ of them focused, with no drift at all",
  day: "November 20",
  figure: "6h 12m tracked, no drift",
  rarity: { figure: "0.7%", caption: "of Drifty users have earned this", notable: true },
  medalDataUrl: "data:image/webp;base64,AAAA",
  tint: "#8fd3e6",
  theme: "dark",
  format: "square",
  language: "en",
};

describe("renderAchievementShareSvg", () => {
  it("comes square or at the day card's 1200×900", () => {
    expect(renderAchievementShareSvg(base)).toMatch(/^<svg [^>]*width="1080" height="1080"/);
    expect(renderAchievementShareSvg({ ...base, format: "landscape" })).toMatch(/^<svg [^>]*width="1200" height="900"/);
  });

  it("draws the medal, name, rule, the day with its figure and the share, in both shapes", () => {
    for (const format of ["square", "landscape"] as const) {
      const svg = renderAchievementShareSvg({ ...base, format });
      for (const part of ["New achievement", "Not a moment adrift", "November 20 · 6h 12m tracked, no drift", "0.7%", "of Drifty users have earned this"]) {
        expect(svg).toContain(part);
      }
      expect(svg).toContain('href="data:image/webp;base64,AAAA"');
    }
  });

  it("signs with the hourglass beside drifty.so in the bottom-left corner", () => {
    const svg = renderAchievementShareSvg(base);
    // The mark is cut tight and stands on the address's baseline.
    expect(svg).toContain('viewBox="48 252 317 350"');
    const mark = /<svg x="[\d.]+" y="([\d.]+)" width="[\d.]+" height="([\d.]+)" viewBox="48 252 317 350"/.exec(svg)!;
    const address = /<text x="([\d.]+)" y="([\d.]+)"[^>]*>drifty\.so<\/text>/.exec(svg)!;
    expect(Number(mark[1]) + Number(mark[2])).toBeCloseTo(Number(address[2]), 1);
    expect(Number(address[1])).toBeLessThan(200);
    expect(Number(address[2])).toBeGreaterThan(1000);
  });

  it("tints the ground with the medal's colour so it stands off the share stage, light or dark", () => {
    const ground = (svg: string) => /id="ground"[^>]*><stop offset="0" stop-color="rgb\((\d+),(\d+),(\d+)\)"/.exec(svg)!.slice(1).map(Number);
    const [dr, , db] = ground(renderAchievementShareSvg(base));
    const [lr, lg, lb] = ground(renderAchievementShareSvg({ ...base, theme: "light" }));
    // Dark stays dark under light text; light stays light under dark text.
    expect(Math.max(dr!, db!)).toBeLessThan(100);
    expect(Math.min(lr!, lg!, lb!)).toBeGreaterThan(180);
    expect(db!).toBeGreaterThan(dr!);
    // The share dialog's stage is a neutral grey (#e9e8e2); the ice-blue medal pulls the light ground clearly off it.
    expect(lb! - lr!).toBeGreaterThan(12);
  });

  it("leaves out what is not known and escapes what it prints", () => {
    const svg = renderAchievementShareSvg({ ...base, name: "Fish & <chips>", day: null, figure: null, rarity: null, medalDataUrl: null });
    expect(svg).toContain("Fish &amp; &lt;chips&gt;");
    expect(svg).not.toContain("Drifty users");
    expect(svg).not.toContain("data:image/webp");
  });
});

