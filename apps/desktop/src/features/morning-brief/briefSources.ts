import type { BriefScreen } from "./briefTypes";

/** A browser extension's own page (Aside's chat, for one): its id is the domain Drifty records. */
const EXTENSION_ID = /^[a-p]{32}$/;
/** Pages on this computer or a private network: no site to name or show an icon for. */
const PRIVATE_HOST = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)|\.(ts\.net|local)$/;
/** Sites better known by their product's name than by their domain. */
const SITE_NAMES: Readonly<Record<string, string>> = {
  "mail.google.com": "Gmail",
  "meet.google.com": "Google Meet",
  "docs.google.com": "Google Docs",
  "calendar.google.com": "Google Calendar",
  "drive.google.com": "Google Drive",
};

/**
 * Where a cited record was on screen. A browser is where a page was open, not what it was, so a
 * browser record names its site (with the site's icon) and the browser only stands in for pages
 * with no public site: local pages and the browser's own extension pages.
 */
export function screenPlace(screen: BriefScreen, localLabel: string): { readonly label: string; readonly domain: string | null } {
  if (!screen.site || EXTENSION_ID.test(screen.site)) return { label: screen.app, domain: null };
  if (PRIVATE_HOST.test(screen.site)) return { label: localLabel, domain: null };
  return { label: SITE_NAMES[screen.site] ?? screen.site.replace(/^www\./, ""), domain: screen.site };
}

/** When an entry's cited activity was last on screen. */
export function lastOnScreen(screens: readonly BriefScreen[] | undefined): string | undefined {
  return (screens ?? []).map((screen) => screen.lastAt).filter((at): at is string => Boolean(at)).sort().pop();
}
