// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { historyShortcutDirection, windowsHistoryShortcutDirection, isEditableShortcutTarget } from "./historyShortcut";

const key = (overrides: Partial<KeyboardEvent>) => ({
  key: "", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, isComposing: false, ...overrides,
});

describe("historyShortcutDirection", () => {
  it("reads ⌘[ as back and ⌘] as forward", () => {
    expect(historyShortcutDirection(key({ key: "[", metaKey: true }))).toBe("back");
    expect(historyShortcutDirection(key({ key: "]", metaKey: true }))).toBe("forward");
  });

  it("ignores the brackets without ⌘, with other modifiers, or while composing", () => {
    expect(historyShortcutDirection(key({ key: "[" }))).toBeNull();
    expect(historyShortcutDirection(key({ key: "[", metaKey: true, shiftKey: true }))).toBeNull();
    expect(historyShortcutDirection(key({ key: "]", metaKey: true, altKey: true }))).toBeNull();
    expect(historyShortcutDirection(key({ key: "[", ctrlKey: true }))).toBeNull();
    expect(historyShortcutDirection(key({ key: "[", metaKey: true, isComposing: true }))).toBeNull();
  });
});

describe("isEditableShortcutTarget", () => {
  it("leaves the keys to text fields", () => {
    expect(isEditableShortcutTarget(document.createElement("input"))).toBe(true);
    expect(isEditableShortcutTarget(document.createElement("textarea"))).toBe(true);
    expect(isEditableShortcutTarget(document.createElement("button"))).toBe(false);
    expect(isEditableShortcutTarget(null)).toBe(false);
  });
});


describe("windowsHistoryShortcutDirection", () => {
  it("reads Alt with the arrow keys and leaves other combinations alone", () => {
    expect(windowsHistoryShortcutDirection(key({ key: "ArrowLeft", altKey: true }))).toBe("back");
    expect(windowsHistoryShortcutDirection(key({ key: "ArrowRight", altKey: true }))).toBe("forward");
    expect(windowsHistoryShortcutDirection(key({ key: "ArrowLeft" }))).toBeNull();
    expect(windowsHistoryShortcutDirection(key({ key: "ArrowLeft", altKey: true, ctrlKey: true }))).toBeNull();
  });
});
