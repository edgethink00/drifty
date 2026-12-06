import { formatLocalizedCompactDurationFromSeconds, formatLocalizedTimeLabel } from "../../lib/formatting";
import type { DisplayLanguage } from "../localization/languagePreference";
import { translateFor } from "../localization/translate";
import type { FirstDayRecap } from "../onboarding/firstDayStory";

/** The intro's sample Today screen: 5h 15m of focus in 8h 20m, longest run 1h 4m from 2:02 PM. */
const SAMPLE = { focusSeconds: 5 * 3600 + 15 * 60, classifiedSeconds: 8 * 3600 + 20 * 60, runSeconds: 64 * 60, runStartedAt: new Date(2026, 8, 30, 14, 2) };

/**
 * Option C's banner: the Day Review notification as it would read for the day the intro just told,
 * built with the review's own sentences (title, focus share, longest run). Without a story the intro
 * draws a sample day, and the banner reads the sample's numbers.
 */
export function introEveningBanner(recap: FirstDayRecap | null, language: DisplayLanguage): { readonly title: string; readonly body: string } {
  const t = translateFor(language);
  const duration = (seconds: number) => formatLocalizedCompactDurationFromSeconds(seconds, language);
  const focusSeconds = recap ? recap.focusSeconds : SAMPLE.focusSeconds;
  const classifiedSeconds = recap ? recap.classifiedSeconds : SAMPLE.classifiedSeconds;
  const run = recap ? recap.longestFocus : { seconds: SAMPLE.runSeconds, startedAt: SAMPLE.runStartedAt.toISOString() };
  const facts: string[] = [];
  if (classifiedSeconds > 0) {
    facts.push(t("companion.dayReview.notification.share", { percent: String(Math.round((focusSeconds / classifiedSeconds) * 100)), duration: duration(classifiedSeconds) }));
  }
  if (run && run.seconds >= 60) {
    facts.push(t("companion.dayReview.notification.bestRun", { duration: duration(run.seconds), time: formatLocalizedTimeLabel(new Date(run.startedAt), language) }));
  }
  const body = facts.join(" · ");
  return {
    title: t("companion.dayReview.notification.title", { duration: duration(focusSeconds) }),
    body: body.charAt(0).toLocaleUpperCase(language) + body.slice(1),
  };
}
