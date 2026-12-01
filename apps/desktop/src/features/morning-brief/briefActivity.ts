import type { ActivitySegment } from "@drifty/domain";

/** One activity context the model may cite as cN. */
export type BriefContext = {
  readonly app: string;
  readonly site: string;
  readonly title: string;
  readonly seconds: number;
};

export type BriefActivity = {
  /** The context lines for the prompt, or an empty string when nothing qualifies. */
  readonly text: string;
  readonly contexts: Readonly<Record<string, BriefContext>>;
  readonly trackedSeconds: number;
};

const MAX_CONTEXTS = 60;
const MIN_CONTEXT_SECONDS = 60;
const TITLE_CHARS = 100;
const NOISE_APPS = new Set(["loginwindow", "Finder", "System Settings", "ScreenSaverEngine", "UserNotificationCenter", "Drifty"]);
const NOISE_TITLES = new Set(["new tab", "새 탭", "untitled"]);
const BROWSER_SUFFIX = /\s+[-—–]\s+(Google Chrome|Aside|Safari|Arc|Mozilla Firefox|Microsoft Edge|Brave)$/;

function duration(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  return minutes >= 60 ? Math.floor(minutes / 60) + "h " + String(minutes % 60).padStart(2, "0") + "m" : minutes + "m";
}

function clock(iso: string): string {
  const date = new Date(iso);
  return String(date.getHours()).padStart(2, "0") + ":" + String(date.getMinutes()).padStart(2, "0");
}

function cleanTitle(app: string, title: string | null | undefined): string {
  const trimmed = (title ?? "").replace(BROWSER_SUFFIX, "").replace(/\s+/g, " ").trim();
  if (!trimmed || trimmed.toLowerCase() === app.toLowerCase() || NOISE_TITLES.has(trimmed.toLowerCase())) return "";
  return trimmed.length > TITLE_CHARS ? trimmed.slice(0, TITLE_CHARS - 1) + "…" : trimmed;
}

/**
 * Yesterday's work as context lines: app, site and window or page title with time.
 * Drift, excluded activity and untitled windows are left out, URLs and contents are
 * never read, so this sends no more than classification already does.
 */
export function summarizeBriefActivity(segments: readonly ActivitySegment[]): BriefActivity {
  type Group = { app: string; site: string; title: string; seconds: number; first: string; last: string; order: number };
  const groups = new Map<string, Group>();
  let trackedSeconds = 0;
  for (const segment of segments) {
    if (segment.durationSeconds <= 0 || segment.exclusionSource) continue;
    trackedSeconds += segment.durationSeconds;
    if (segment.classification?.productivity === "drift") continue;
    const app = segment.appName.trim();
    if (!app || NOISE_APPS.has(app)) continue;
    const title = cleanTitle(app, segment.siteTitle || segment.windowTitle);
    if (!title) continue;
    const site = segment.siteDomain ?? "";
    const key = app + "\u0000" + site + "\u0000" + title;
    const group = groups.get(key);
    if (group) {
      group.seconds += segment.durationSeconds;
      if (segment.endedAt > group.last) group.last = segment.endedAt;
    } else {
      groups.set(key, { app, site, title, seconds: segment.durationSeconds, first: segment.startedAt, last: segment.endedAt, order: groups.size });
    }
  }
  const kept = [...groups.values()]
    .filter((group) => group.seconds >= MIN_CONTEXT_SECONDS)
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, MAX_CONTEXTS)
    .sort((a, b) => a.order - b.order);
  const contexts: Record<string, BriefContext> = {};
  const lines = kept.map((group, index) => {
    const id = "c" + (index + 1);
    contexts[id] = { app: group.app, site: group.site, title: group.title, seconds: group.seconds };
    return id + " | " + clock(group.first) + "–" + clock(group.last) + " | " + duration(group.seconds) + " | " + group.app + (group.site ? " · " + group.site : "") + " | " + group.title;
  });
  return { text: lines.join("\n"), contexts, trackedSeconds };
}

