import { describe, expect, it } from "vitest";
import { renderAchievementShareSvg } from "./achievementShareCard";

const base = {
  eyebrow: "New achievement",
  name: "Not a moment adrift",
  condition: "A day with 4+ tracked hours and 2+ hours of focus, without a minute of drift",
  day: "November 20 · 6h 12m tracked, no drift",
  rarity: "Earned by 0.7% of Drifty users",
  medalDataUrl: "data:image/webp;base64,AAAA",
  language: "en",
};

describe("renderAchievementShareSvg", () => {
  it("draws the medal, name, rule, day and share at the share cards' size", () => {
    const svg = renderAchievementShareSvg(base);
    expect(svg).toMatch(/^<svg [^>]*width="1200" height="900"/);
    for (const part of ["New achievement", "Not a moment adrift", "November 20 · 6h 12m tracked, no drift", "Earned by 0.7% of Drifty users", "drifty.so"]) {
      expect(svg).toContain(part);
    }
    expect(svg).toContain('href="data:image/webp;base64,AAAA"');
  });

  it("leaves out what is not known and escapes what it prints", () => {
    const svg = renderAchievementShareSvg({ ...base, name: "Fish & <chips>", day: null, rarity: null, medalDataUrl: null });
    expect(svg).toContain("Fish &amp; &lt;chips&gt;");
    expect(svg).not.toContain("Drifty users");
    expect(svg).not.toContain("data:image/webp");
  });
});
