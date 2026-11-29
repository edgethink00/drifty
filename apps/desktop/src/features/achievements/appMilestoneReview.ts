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
  [{ key: "visual studio code", label: "Visual Studio Code", appName: "Visual Studio Code", bundleId: "com.microsoft.VSCode", domain: null }, 612],
  [{ key: "slack", label: "Slack", appName: "Slack", bundleId: "com.tinyspeck.slackmacgap", domain: null }, 263],
  [{ key: "terminal", label: "Terminal", appName: "Terminal", bundleId: "com.apple.Terminal", domain: null }, 188],
  [{ key: "youtube", label: "YouTube", appName: "Google Chrome", bundleId: "com.google.Chrome", domain: "youtube.com" }, 128],
  [{ key: "chatgpt", label: "ChatGPT", appName: "Google Chrome", bundleId: "com.google.Chrome", domain: "chatgpt.com" }, 96],
  [{ key: "figma", label: "Figma", appName: "Figma", bundleId: "com.figma.Desktop", domain: null }, 74],
  [{ key: "github", label: "GitHub", appName: "Google Chrome", bundleId: "com.google.Chrome", domain: "github.com" }, 57],
  [{ key: "notion", label: "Notion", appName: "Notion", bundleId: "notion.id", domain: null }, 41],
  [{ key: "netflix", label: "Netflix", appName: "Google Chrome", bundleId: "com.google.Chrome", domain: "netflix.com" }, 23],
  [{ key: "instagram", label: "Instagram", appName: "Google Chrome", bundleId: "com.google.Chrome", domain: "instagram.com" }, 12],
  [{ key: "spotify", label: "Spotify", appName: "Spotify", bundleId: "com.spotify.client", domain: null }, 8],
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

function glyph(background: string, mark: string): string {
  return "data:image/svg+xml;utf8," + encodeURIComponent(
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 48 48'><rect width='48' height='48' rx='11' fill='" + background + "'/>" + mark + "</svg>",
  );
}

/** Simple stand-in icons for the example apps and sites, keyed as the app's icon map and site icons are. */
export const REVIEW_APP_ICONS: Readonly<Record<string, string>> = {
  "com.microsoft.VSCode": glyph("#1f6fd1", "<path d='M33 10 19 23l-7-5-3 2 7 4-7 4 3 2 7-5 14 13 5-2V12z' fill='#fff'/>"),
  "com.tinyspeck.slackmacgap": glyph("#4a154b", "<g fill='#fff'><rect x='13' y='21' width='22' height='6' rx='3'/><rect x='21' y='13' width='6' height='22' rx='3'/></g>"),
  "com.apple.Terminal": glyph("#2b2f33", "<path d='m13 17 7 6-7 6' stroke='#fff' stroke-width='3' fill='none' stroke-linecap='round'/><rect x='22' y='29' width='12' height='3' rx='1.5' fill='#fff'/>"),
  "youtube.com": glyph("#ff0033", "<path d='M20 16v16l13-8z' fill='#fff'/>"),
  "chatgpt.com": glyph("#10a37f", "<circle cx='24' cy='24' r='10' stroke='#fff' stroke-width='3.5' fill='none'/>"),
  "com.figma.Desktop": glyph("#1e1e1e", "<g><circle cx='20' cy='15' r='5' fill='#f24e1e'/><circle cx='28' cy='15' r='5' fill='#ff7262'/><circle cx='20' cy='24' r='5' fill='#a259ff'/><circle cx='28' cy='24' r='5' fill='#1abcfe'/><circle cx='20' cy='33' r='5' fill='#0acf83'/></g>"),
  "github.com": glyph("#24292f", "<circle cx='24' cy='22' r='9' fill='#fff'/><rect x='21' y='28' width='6' height='9' rx='2' fill='#fff'/>"),
  "notion.id": glyph("#ffffff", "<rect x='12' y='11' width='24' height='26' rx='3' stroke='#111' stroke-width='3' fill='none'/><path d='M19 31V18l10 13V18' stroke='#111' stroke-width='3' fill='none'/>"),
  "netflix.com": glyph("#141414", "<path d='M17 12h5l9 24h-5z' fill='#e50914'/><rect x='17' y='12' width='5' height='24' fill='#b20710'/><rect x='26' y='12' width='5' height='24' fill='#b20710'/>"),
  "instagram.com": glyph("#d62976", "<rect x='13' y='13' width='22' height='22' rx='7' stroke='#fff' stroke-width='3' fill='none'/><circle cx='24' cy='24' r='5' stroke='#fff' stroke-width='3' fill='none'/>"),
  "com.spotify.client": glyph("#1db954", "<path d='M14 19c7-2 14-1 20 2M15 25c6-1 11-1 16 2M16 30c5-1 9 0 12 1' stroke='#111' stroke-width='3' fill='none' stroke-linecap='round'/>"),
};
