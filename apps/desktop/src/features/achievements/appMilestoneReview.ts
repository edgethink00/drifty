import { shiftIsoDate } from "@drifty/domain";
import { APP_MILESTONE_HOURS, appMilestoneItem, type AppMilestoneHours, type AppMilestoneItem, type AppSourceRef } from "./appMilestones";

/*
 * Dev design review only: example apps and sites with their time together, so
 * the review can judge the layouts without a year of records. People always
 * see their own totals, worked out on their computer.
 */

const REVIEW_LAST_DAY = "2026-11-29";
const HOUR = 3600;

const EXAMPLES: readonly (readonly [AppSourceRef, number])[] = [
  [{ key: "xcode", label: "Xcode", appName: "Xcode", bundleId: "com.apple.dt.Xcode", domain: null }, 612],
  [{ key: "slack", label: "Slack", appName: "Google Chrome", bundleId: "com.google.Chrome", domain: "slack.com" }, 263],
  [{ key: "terminal", label: "Terminal", appName: "Terminal", bundleId: "com.apple.Terminal", domain: null }, 188],
  [{ key: "youtube", label: "YouTube", appName: "Google Chrome", bundleId: "com.google.Chrome", domain: "youtube.com" }, 128],
  [{ key: "chatgpt", label: "ChatGPT", appName: "Google Chrome", bundleId: "com.google.Chrome", domain: "chatgpt.com" }, 96],
  [{ key: "obsidian", label: "Obsidian", appName: "Obsidian", bundleId: "md.obsidian", domain: null }, 74],
  [{ key: "github", label: "GitHub", appName: "Google Chrome", bundleId: "com.google.Chrome", domain: "github.com" }, 57],
  [{ key: "figma", label: "Figma", appName: "Google Chrome", bundleId: "com.google.Chrome", domain: "figma.com" }, 41],
  [{ key: "claude", label: "Claude", appName: "Google Chrome", bundleId: "com.google.Chrome", domain: "claude.ai" }, 31],
  [{ key: "netflix", label: "Netflix", appName: "Google Chrome", bundleId: "com.google.Chrome", domain: "netflix.com" }, 23],
  [{ key: "instagram", label: "Instagram", appName: "Google Chrome", bundleId: "com.google.Chrome", domain: "instagram.com" }, 12],
  [{ key: "notion", label: "Notion", appName: "Google Chrome", bundleId: "com.google.Chrome", domain: "notion.so" }, 8],
];

/** Steps reached a few weeks apart, the highest a few days ago. */
function reviewReachedDays(hours: number, index: number): Partial<Record<AppMilestoneHours, string>> {
  const steps = APP_MILESTONE_HOURS.filter((step) => hours >= step);
  const days: Partial<Record<AppMilestoneHours, string>> = {};
  steps.forEach((step, position) => {
    days[step] = shiftIsoDate(REVIEW_LAST_DAY, -(index * 3 + (steps.length - 1 - position) * 41));
  });
  return days;
}

export const REVIEW_APP_MILESTONES: readonly AppMilestoneItem[] = EXAMPLES.map(([source, hours], index) =>
  appMilestoneItem(source, hours * HOUR, reviewReachedDays(hours, index)));

/** Where the review page leaves real app and site icons; never part of the app or the repository. */
const REVIEW_ICON_STORAGE = "drifty.achievements.reviewIcons.v1";

/** Real icons the review page supplied, keyed as the app's icon map and site icons are; empty without them. */
export function reviewAppIcons(): Readonly<Record<string, string>> {
  try {
    const raw = typeof window === "undefined" ? null : window.localStorage.getItem(REVIEW_ICON_STORAGE);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== "object") return {};
    return Object.fromEntries(Object.entries(parsed as Record<string, unknown>).filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1].startsWith("data:image/")));
  } catch {
    return {};
  }
}
