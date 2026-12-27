import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const styles = readFileSync("src/styles/tokens-base.css", "utf8");

describe("keyboard focus ring", () => {
  it("gives controls without a ring of their own the shared colour at zero specificity", () => {
    const rule = styles.match(/\n:where\(\.app-shell :is\(([^{]*)\):focus-visible\)\s*\{([^}]*)\}/);
    expect(rule?.[1]).toContain("button");
    expect(rule?.[2]).toMatch(/outline:\s*2px solid var\(--focus-ring\);/);
  });
});
