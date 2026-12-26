import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const styles = readFileSync("src/components/pencil-plate.css", "utf8");

describe("pencil plate", () => {
  it("draws the light-theme pencil in the muted text colour, not the plate's own surface", () => {
    const base = styles.match(/\n\.pencil-plate\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(base).toMatch(/--pencil-plate-ink:\s*var\(--text-muted\);/);
  });
});
