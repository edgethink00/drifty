// @vitest-environment jsdom

import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { EMPTY_ACHIEVEMENT_STORE, mergeAchievementFacts } from "./achievementStore";
import { buildAchievementItems, type AchievementsSnapshot } from "./useAchievements";
import { AchievementsPanel } from "./AchievementsPanel";
import { AchievementUnlockDialog } from "./AchievementUnlockDialog";
import { REVIEW_APP_MILESTONES } from "./appMilestoneReview";
import { appMilestoneItem } from "./appMilestones";

// These describe the production layout (c15): goals under way with their bars, then a medal grid, each opening its own popup.

const HOUR = 3600;

function snapshot(withRarity = false): AchievementsSnapshot {
  const store = mergeAchievementFacts(EMPTY_ACHIEVEMENT_STORE, [
    { day: "2026-11-02", trackedSeconds: 5 * HOUR, focusSeconds: 2 * HOUR, driftSeconds: HOUR, longestFocusRunSeconds: 2 * HOUR, earlyFocusSeconds: 0, lateFocusSeconds: 0 },
    { day: "2026-11-03", trackedSeconds: 5 * HOUR, focusSeconds: 60, driftSeconds: 4 * HOUR, longestFocusRunSeconds: 60, earlyFocusSeconds: 0, lateFocusSeconds: 0 },
  ], { startDay: "2026-11-02", endDay: "2026-11-03" });
  const rarity = withRarity ? { driftDay: { percent: 2.3, basisCount: 1240 }, noDriftDay: { percent: 0.7, basisCount: 1240 } } : {};
  return { status: "ready", items: buildAchievementItems(store, rarity), unannounced: ["driftDay"], firstLookPending: false };
}

/** Opens a row and returns the popup dialog it opened. */
function open(name: string, heading: string): HTMLElement {
  const row = screen.getByRole("button", { name });
  expect(row.getAttribute("aria-haspopup")).toBe("dialog");
  fireEvent.click(row);
  const shell = screen.getByRole("dialog");
  expect(within(shell).getByRole("heading", { name: heading }).id).toBe(shell.getAttribute("aria-labelledby"));
  return shell;
}

describe("AchievementsPanel", () => {
  it("lists every achievement once, hides hidden goals and marks the newest arrival", () => {
    const onSeen = vi.fn();
    render(<AchievementsPanel snapshot={snapshot()} onRetry={vi.fn()} onOpenDay={vi.fn()} onSeen={onSeen} />);
    const tabpanel = screen.getByRole("tabpanel");
    expect(tabpanel.closest("[data-layout]")?.getAttribute("data-layout")).toBe("c15");
    // The list starts straight away: no summary line, no medal-metal or tier counts.
    expect(tabpanel.querySelector("[data-tier-summary]")).toBeNull();
    expect(tabpanel.textContent).not.toMatch(/achievements ·|Gold \d|Silver \d/);
    expect(tabpanel.textContent).not.toMatch(/of 13/);
    expect(within(tabpanel).queryByRole("heading", { name: "Unexpected" })).toBeNull();
    expect(screen.getAllByRole("button", { name: "4 hidden achievements, not earned yet" })).toHaveLength(1);
    const adrift = screen.getByRole("button", { name: "Adrift, earned", description: "New" });
    expect(adrift.getAttribute("aria-haspopup")).toBe("dialog");
    expect(adrift.closest("li")?.getAttribute("data-new")).toBe("true");
    expect(onSeen).toHaveBeenCalledWith(["driftDay"]);
  });

  it("leads the earned medals with what is new and tags it", () => {
    render(<AchievementsPanel snapshot={snapshot()} onRetry={vi.fn()} onOpenDay={vi.fn()} onSeen={vi.fn()} />);
    const earned = screen.getByRole("heading", { name: "Earned" }).closest("section")!;
    const tiles = within(earned).getAllByRole("listitem");
    expect(tiles[0]!.getAttribute("data-new")).toBe("true");
    expect(within(tiles[0]!).getByText("New")).toBeTruthy();
    expect(tiles.slice(1).every((tile) => tile.getAttribute("data-new") === null)).toBe(true);
  });

  it("shows the best day for a locked achievement and opens an earned one's latest day, naming no medal metal", () => {
    const onOpenDay = vi.fn();
    render(<AchievementsPanel snapshot={snapshot()} onRetry={vi.fn()} onOpenDay={onOpenDay} onSeen={vi.fn()} />);
    const locked = open("Three-hour flow, not earned yet", "Three-hour flow");
    // The best so far sits over the bar; the link under it names that day.
    expect(within(locked).getByText(/^Best so far .+ \/ /)).toBeTruthy();
    expect(within(locked).getByRole("button", { name: /^Best day: / })).toBeTruthy();
    fireEvent.click(within(locked).getByRole("button", { name: "Close" }));

    const earned = open("90-minute flow, earned", "90-minute flow");
    // The metal shows in the medal itself; nothing names it or counts down to the next one.
    expect(earned.textContent).not.toMatch(/Silver|Gold|more for gold|rim/i);
    fireEvent.click(earned.querySelector<HTMLElement>('[data-history-day="2026-11-02"]')!);
    expect(onOpenDay).toHaveBeenCalledWith("2026-11-02");
  });

  it("offers a retry when achievements could not be worked out", () => {
    const onRetry = vi.fn();
    const failed: AchievementsSnapshot = { status: "error", items: buildAchievementItems(EMPTY_ACHIEVEMENT_STORE, {}), unannounced: [], firstLookPending: false };
    render(<AchievementsPanel snapshot={failed} onRetry={onRetry} onOpenDay={vi.fn()} onSeen={vi.fn()} />);
    expect(within(screen.getByRole("alert")).getByText("Achievements could not be updated.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalled();
  });

  it("shows no rarity without a share of users, and keeps a hidden achievement's rarity hidden", () => {
    const { unmount } = render(<AchievementsPanel snapshot={snapshot()} onRetry={vi.fn()} onOpenDay={vi.fn()} onSeen={vi.fn()} />);
    expect(screen.getByRole("tabpanel").textContent).not.toMatch(/Common|Uncommon|Rare|Legendary|of Drifty users|people have earned/);
    unmount();
    render(<AchievementsPanel snapshot={snapshot(true)} onRetry={vi.fn()} onOpenDay={vi.fn()} onSeen={vi.fn()} />);
    expect(screen.getByRole("button", { name: "4 hidden achievements, not earned yet" }).textContent).not.toMatch(/%|rare|Common|Legendary/i);
    const detail = open("Adrift, earned", "Adrift");
    // Rarity reads as a plain share, never as tier names or head counts (counts come later).
    expect(within(detail).getByText("2.3% of Drifty users have earned this")).toBeTruthy();
    expect(detail.textContent).not.toMatch(/of 1,240 people/);
    expect(screen.getByRole("tabpanel").textContent).not.toMatch(/Very rare|Legendary|Uncommon|Common/);
  });
});

describe("AchievementUnlockDialog", () => {
  it("leads with the most notable new achievement and lists the rest", () => {
    const items = snapshot().items.filter((item) => item.earned);
    const onView = vi.fn();
    render(<AchievementUnlockDialog items={items} firstLook={false} onClose={vi.fn()} onView={onView} />);
    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("data-layout")).toBe("c15");
    expect(within(dialog).getByRole("heading", { name: "Adrift" })).toBeTruthy();
    expect(within(dialog).getByRole("heading", { name: "Also earned" })).toBeTruthy();
    expect(within(dialog).getAllByRole("listitem")).toHaveLength(2);
    fireEvent.click(within(dialog).getByRole("button", { name: "View achievements" }));
    expect(onView).toHaveBeenCalled();
  });

  it("gathers what the first look found into one card", () => {
    const items = snapshot().items.filter((item) => item.earned);
    render(<AchievementUnlockDialog items={items} firstLook onClose={vi.fn()} onView={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "3 achievements in your records" })).toBeTruthy();
  });

  it("says what share of people have a new achievement when the share is known", () => {
    const items = snapshot(true).items.filter((item) => item.definition.id === "driftDay");
    render(<AchievementUnlockDialog items={items} firstLook={false} onClose={vi.fn()} onView={vi.fn()} />);
    // The share is the card's large figure, its words set small under it.
    expect(screen.getByText("2.3%")).toBeTruthy();
    expect(screen.getByText("of Drifty users have earned this")).toBeTruthy();
  });

  it("says which day earned it and opens that day, leaving what the day reached to the day", () => {
    const items = snapshot().items.filter((item) => item.definition.id === "driftDay");
    const onOpenDay = vi.fn();
    render(<AchievementUnlockDialog items={items} firstLook={false} today="2026-11-04" onOpenDay={onOpenDay} onClose={vi.fn()} onView={vi.fn()} />);
    const day = screen.getByRole("button", { name: /^Open November 3/ });
    expect(day.textContent).toMatch(/^Yesterday · November 3/);
    // The day's figures (Adrift's 80% drift) stay on the day and the achievement's page.
    expect(screen.queryByText("80% drift")).toBeNull();
    fireEvent.click(day);
    expect(onOpenDay).toHaveBeenCalledWith("2026-11-03");
  });

  it("names an older day by its date alone", () => {
    const items = snapshot().items.filter((item) => item.definition.id === "driftDay");
    render(<AchievementUnlockDialog items={items} firstLook={false} today="2026-11-10" onClose={vi.fn()} onView={vi.fn()} />);
    const dialog = screen.getByRole("dialog");
    expect(dialog.querySelector('[data-history-day="2026-11-03"]')?.textContent).toMatch(/^November 3/);
    expect(dialog.textContent).not.toMatch(/Yesterday/);
  });

  it("opens sharing from a button beside View achievements into the day share's dialog, whose × closes the card", () => {
    const items = snapshot().items.filter((item) => item.definition.id === "driftDay");
    const onClose = vi.fn();
    render(<AchievementUnlockDialog items={items} firstLook={false} onClose={onClose} onView={vi.fn()} />);
    const dialog = screen.getByRole("dialog");
    // The corner × closes the card; the footer carries no second Close.
    expect(within(dialog).getAllByRole("button", { name: "Close" })).toHaveLength(1);
    // Share sits in the footer, before the main action.
    const footer = within(dialog).getByRole("button", { name: "View achievements" }).parentElement!;
    const shareButton = within(footer).getByRole("button", { name: "Share" });
    expect(shareButton.compareDocumentPosition(within(footer).getByRole("button", { name: "View achievements" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(shareButton);
    const share = screen.getByRole("dialog", { name: "Share this achievement" });
    expect(share.classList.contains("share-card-modal")).toBe(true);
    // The same actions as sharing a day: Copy image, then Save, X and LinkedIn as icons; no back or title row.
    for (const name of ["Copy image", "Save PNG", "X", "LinkedIn"]) expect(within(share).getByRole("button", { name })).toBeTruthy();
    expect(within(share).queryByRole("button", { name: /Back/ })).toBeNull();
    expect(within(share).queryByRole("heading")).toBeNull();
    fireEvent.click(within(share).getByRole("button", { name: "Close share card" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("offers no sharing for an app's step, whose name stays on this computer", () => {
    const app = REVIEW_APP_MILESTONES.find((item) => item.tier !== null)!;
    render(<AchievementUnlockDialog items={[]} apps={[{ item: app, hours: app.tier! }]} firstLook={false} onClose={vi.fn()} onView={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Share" })).toBeNull();
    expect(screen.getByRole("button", { name: "View achievements" })).toBeTruthy();
  });

  it("points an app's new step at its next one, with the focus so far and what is left, and at none past the last", () => {
    const xcode = appMilestoneItem({ key: "xcode", label: "Xcode", appName: "Xcode", bundleId: "com.apple.dt.Xcode", domain: null }, 612 * 3600);
    const { unmount } = render(<AchievementUnlockDialog items={[]} apps={[{ item: xcode, hours: 500 }]} firstLook={false} onClose={vi.fn()} onView={vi.fn()} />);
    const next = screen.getByRole("region", { name: "Next" });
    expect(next.getAttribute("data-next-app-step")).toBe("1000");
    expect(next.textContent).toContain("1000h focused in Xcode");
    expect(next.textContent).toContain("612h / 1000h");
    expect(next.textContent).toContain("388h to go");
    unmount();
    const done = appMilestoneItem(xcode.source, 1003 * 3600);
    render(<AchievementUnlockDialog items={[]} apps={[{ item: done, hours: 1000 }]} firstLook={false} onClose={vi.fn()} onView={vi.fn()} />);
    expect(screen.queryByRole("region", { name: "Next" })).toBeNull();
  });
});
