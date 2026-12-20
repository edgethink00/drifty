import { describe, expect, it } from "vitest";

import { readCssWithImports } from "../test/readStyles";

const shellStyles = readCssWithImports("src/styles/app-shell.css").replace(/\/\*[\s\S]*?\*\//g, "");

function selectorsFor(declaration: RegExp): string[] {
  return [...shellStyles.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, , body]) => declaration.test(body ?? ""))
    .map(([, selectors]) => (selectors ?? "").trim());
}

describe("shell scrollbar gutter", () => {
  it("reserves width only on the affected Mac surfaces and keeps the Windows rule", () => {
    expect(selectorsFor(/\boverflow-y:\s*scroll\s*;/)).toEqual([
      ':root[data-platform="macos"] main:is(.content--settings, .content--projects, .content--trends)',
    ]);
    expect(selectorsFor(/\bscrollbar-gutter:\s*stable\s*;/)).toEqual([
      ':root[data-platform="windows"] .content',
    ]);
  });
});
