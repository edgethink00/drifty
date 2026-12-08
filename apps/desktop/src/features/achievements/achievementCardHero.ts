import { useEffect, useState } from "react";
import { achievementBadgeStage, achievementBadgeUrl, appMedalUrl } from "./achievementBadge";
import { orderNewAchievements, type AchievementAnnouncement } from "./achievementAnnouncement";
import type { AppStepArrival } from "./appMilestones";
import type { AchievementItem } from "./useAchievements";

/** Waiting longer than this for the medal opens the card anyway. */
export const CARD_HERO_WAIT_MS = 1200;

/**
 * The large medal a new-achievement card leads with, or null when it leads
 * with rows (the first look back). The card waits for it, so the medal arrives
 * first instead of landing after the words.
 */
export function achievementCardHeroUrl(
  items: readonly AchievementItem[],
  announcement: Pick<AchievementAnnouncement, "ids" | "firstLook" | "apps">,
  arrivals: readonly AppStepArrival[],
): string | null {
  const shown = items.filter((item) => item.earned && announcement.ids.includes(item.definition.id));
  const apps = arrivals.filter((arrival) => announcement.apps?.includes(arrival.item.source.key));
  if (announcement.firstLook && shown.length + apps.length > 1) return null;
  const lead = orderNewAchievements(shown)[0];
  if (lead) return achievementBadgeUrl(lead.definition.id, achievementBadgeStage(lead)) ?? null;
  return apps[0] ? appMedalUrl(apps[0].hours) ?? null : null;
}

/** True once the image has loaded and decoded, failed, or been waited for long enough; a null url is ready at once. */
export function useImageReady(url: string | null, waitMs = CARD_HERO_WAIT_MS): boolean {
  const [readyUrl, setReadyUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!url) return undefined;
    let alive = true;
    const done = () => { if (alive) setReadyUrl(url); };
    const timer = window.setTimeout(done, waitMs);
    const image = new Image();
    image.src = url;
    const decoded = typeof image.decode === "function" ? image.decode() : Promise.resolve();
    decoded.then(done, done);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [url, waitMs]);
  return url === null || readyUrl === url;
}
