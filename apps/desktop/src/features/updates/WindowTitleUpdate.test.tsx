// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { WindowTitleUpdate } from "./WindowTitleUpdate";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// jsdom lays nothing out: give the title row its room and the word its width.
function layOut({ room, wordWidth }: { readonly room: number; readonly wordWidth: number }) {
  const getComputedStyle = window.getComputedStyle.bind(window);
  vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) => {
    const style = getComputedStyle(element, pseudo);
    if (!(element as HTMLElement).classList?.contains("window-title-update")) return style;
    return new Proxy(style, {
      get(target, property) {
        if (property === "maxWidth") return `${room}px`;
        if (property === "getPropertyValue") {
          return (name: string) => (name === "--window-title-update-padding-x" ? "9px" : target.getPropertyValue(name));
        }
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const width = this.classList.contains("topbar-update-button__label") ? wordWidth : 0;
    return { width, height: 0, x: 0, y: 0, top: 0, left: 0, right: width, bottom: 0, toJSON: () => ({}) } as DOMRect;
  });
}

function slot(): HTMLElement {
  return document.querySelector(".window-title-update") as HTMLElement;
}

describe("WindowTitleUpdate", () => {
  it("says its word when the word fits between the traffic lights and the toggle", () => {
    layOut({ room: 72.5, wordWidth: 47 });
    render(<WindowTitleUpdate collapsed={false} onInstall={vi.fn()} status="available" version="1.26.0" />);

    expect(slot().hasAttribute("data-icon-only")).toBe(false);
    expect(screen.getByRole("button", { name: "Install Drifty 1.26.0 update" })).toBeTruthy();
  });

  it("folds a word wider than the gap to the icon chip, keeping the version in its name", () => {
    layOut({ room: 72.5, wordWidth: 81 });
    render(<WindowTitleUpdate collapsed={false} onInstall={vi.fn()} status="available" version="1.26.0" />);

    expect(slot().hasAttribute("data-icon-only")).toBe(true);
    expect(screen.getByRole("button", { name: "Install Drifty 1.26.0 update" }).getAttribute("title")).toBe("Install Drifty 1.26.0 update");
  });

  it("is the icon chip on the collapsed rail whatever the word", () => {
    layOut({ room: 72.5, wordWidth: 47 });
    render(<WindowTitleUpdate collapsed onInstall={vi.fn()} status="available" version="1.26.0" />);

    expect(slot().hasAttribute("data-icon-only")).toBe(true);
  });
});
