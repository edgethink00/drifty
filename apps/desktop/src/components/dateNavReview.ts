/*
 * Review-only date navigator spacing switch (branch codex/date-nav-spacing).
 * Not for merge: the chosen variant replaces this file with plain CSS values.
 *
 *   ?dateNav=a|b|b6|c|d|e   pick a variant (a = current main)
 *   ?dateNavHit=1           outline every hit area
 *   ?dateNavReview=1        show a small switcher in the window
 *   ?dateNavPeriod=week     open Your Week instead of the saved period
 */
const VARIANTS: ReadonlyArray<readonly [string, string]> = [
  ["a", "A Current"],
  ["b", "B Tight 4px"],
  ["b6", "B2 Tight 6px"],
  ["c", "C Narrow arrows"],
  ["d", "D Grouped"],
  ["e", "E Arrows around date"],
];

function writeParam(key: string, value: string | null): void {
  const url = new URL(window.location.href);
  if (value === null) url.searchParams.delete(key);
  else url.searchParams.set(key, value);
  window.history.replaceState(window.history.state, "", url);
}

function mountSwitcher(root: HTMLElement): void {
  const panel = document.createElement("div");
  panel.setAttribute("data-date-nav-switcher", "");
  const render = () => {
    const current = root.dataset.dateNav ?? "a";
    panel.replaceChildren();
    for (const [id, label] of VARIANTS) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.setAttribute("aria-pressed", String(current === id));
      button.addEventListener("click", () => {
        root.dataset.dateNav = id;
        writeParam("dateNav", id);
        render();
      });
      panel.append(button);
    }
    const hit = document.createElement("label");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = root.dataset.dateNavHit === "1";
    box.addEventListener("change", () => {
      if (box.checked) root.dataset.dateNavHit = "1";
      else delete root.dataset.dateNavHit;
      writeParam("dateNavHit", box.checked ? "1" : null);
    });
    hit.append(box, " Hit areas");
    panel.append(hit);
  };
  render();
  const attach = () => document.body.append(panel);
  if (document.body) attach();
  else window.addEventListener("DOMContentLoaded", attach, { once: true });
}

if (import.meta.env.DEV && typeof window !== "undefined") {
  const params = new URLSearchParams(window.location.search);
  const root = document.documentElement;
  const variant = params.get("dateNav");
  if (variant && VARIANTS.some(([id]) => id === variant)) root.dataset.dateNav = variant;
  if (params.get("dateNavHit") === "1") root.dataset.dateNavHit = "1";
  const period = params.get("dateNavPeriod");
  if (period === "week" || period === "day") {
    try {
      window.localStorage.setItem("drifty.dashboard.period.v1", period === "week" ? "Week" : "Today");
    } catch {
      // Review convenience only.
    }
  }
  if (params.get("dateNavReview") === "1") mountSwitcher(root);
}

export {};

