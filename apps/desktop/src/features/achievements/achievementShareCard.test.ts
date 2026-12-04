import { describe, expect, it } from "vitest";
import { renderAchievementShareSvg, type AchievementShareContent } from "./achievementShareCard";

const base: AchievementShareContent = {
  name: "Not a moment adrift",
  condition: "A day of 4+ recorded hours, 2+ of them focused, with no drift at all",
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

  it("draws the medal, name, rule and the share of users, in both shapes", () => {
    for (const format of ["square", "landscape"] as const) {
      const svg = renderAchievementShareSvg({ ...base, format });
      for (const part of ["Not a moment adrift", "A day of 4+ recorded hours", "0.7%", "of Drifty users have earned this"]) {
        expect(svg).toContain(part);
      }
      // A feed has no "new"; the image leads with the achievement's name.
      expect(svg).not.toContain("New achievement");
      expect(svg).toContain('href="data:image/webp;base64,AAAA"');
    }
  });

  it("keeps the small words legible in a feed and the share of users the largest", () => {
    const svg = renderAchievementShareSvg({ ...base, format: "landscape" });
    const size = (text: string) => Number(new RegExp('font-size="([\\d.]+)"[^>]*>' + text).exec(svg)![1]);
    // A feed shows the 1200px image about 500px wide: the rule and caption stay at 12px or more there.
    expect(size("A day of 4\\+") * 500 / 1200).toBeGreaterThanOrEqual(12.5);
    expect(size("of Drifty users") * 500 / 1200).toBeGreaterThanOrEqual(12);
    expect(size("0\\.7%")).toBeGreaterThan(size("Not a moment adrift"));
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

  it("keeps the paper ground and lights the medal from behind with its own colour", () => {
    const ground = (svg: string) => /id="ground"[^>]*><stop offset="0" stop-color="rgb\((\d+),(\d+),(\d+)\)"/.exec(svg)!.slice(1).map(Number);
    const glow = (svg: string) => /id="pool"[^>]*><stop offset="0" stop-color="rgb\((\d+),(\d+),(\d+)\)"/.exec(svg)!.slice(1).map(Number);
    const [dr, , db] = ground(renderAchievementShareSvg(base));
    const [lr, lg, lb] = ground(renderAchievementShareSvg({ ...base, theme: "light" }));
    expect(Math.max(dr!, db!)).toBeLessThan(60);
    expect(Math.min(lr!, lg!, lb!)).toBeGreaterThan(225);
    expect(db!).toBeGreaterThan(dr!);
    // The ice-blue medal's glow is clearly blue, where the ground is only touched by it.
    const [gr, , gb] = glow(renderAchievementShareSvg({ ...base, theme: "light" }));
    expect(gb! - gr!).toBeGreaterThan(40);
  });

  it("leaves out what is not known and escapes what it prints", () => {
    const svg = renderAchievementShareSvg({ ...base, name: "Fish & <chips>", rarity: null, medalDataUrl: null });
    expect(svg).toContain("Fish &amp; &lt;chips&gt;");
    expect(svg).not.toContain("Drifty users");
    expect(svg).not.toContain("data:image/webp");
  });
});

