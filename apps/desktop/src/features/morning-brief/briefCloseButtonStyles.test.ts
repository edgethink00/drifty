// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const styles = readFileSync(new URL("./morningBrief.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//gu, "");

function layer(selector: string): number {
  const layers = [...styles.matchAll(/([^{}]+)\{([^{}]*)\}/gu)]
    .filter(([, selectors]) => selectors.trim() === selector)
    .flatMap(([, , body]) => /z-index:\s*(\d+)/u.exec(body)?.[1] ?? []);
  expect(layers, `${selector} sets one layer`).toHaveLength(1);
  return Number(layers[0]);
}

describe("daily briefing close button", () => {
  it("stays above the header, which reaches under it in a narrow window", () => {
    expect(layer('.morning-brief[data-frame="cover"] > .modal-x')).toBeGreaterThan(layer(".sb-head"));
  });
});
