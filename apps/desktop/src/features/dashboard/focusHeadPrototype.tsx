import { useLocalization } from "../localization/LocalizationContext";
import { formatLocalizedCompactDurationFromSeconds } from "../../lib/formatting";
import "./focus-head-prototype.css";

/** Review prototype (2026-12-02): where the Day/Week "Focused for N" headline
 *  lives. Chosen with ?focusHead=date|hero|toolbar; anything else is today's
 *  layout. Not for merge as is. */
export type FocusHeadVariant = "current" | "date" | "hero" | "toolbar";

export function readFocusHeadVariant(): FocusHeadVariant {
  if (typeof window === "undefined") return "current";
  const value = new URLSearchParams(window.location.search).get("focusHead");
  return value === "date" || value === "hero" || value === "toolbar" ? value : "current";
}

export function focusHeadShowsHero(variant: FocusHeadVariant) {
  return variant === "hero" || variant === "toolbar";
}

export function useFocusRailLabel(variant: FocusHeadVariant, focusSeconds: number, hasActivity: boolean) {
  const { effectiveLanguage, t } = useLocalization();
  if (variant === "current" || !hasActivity) return undefined;
  return `${t("activity.productivity.focus")} ${formatLocalizedCompactDurationFromSeconds(focusSeconds, effectiveLanguage)}`;
}

export function FocusHeroSummary({ focusSeconds, trackedSeconds }: { readonly focusSeconds: number; readonly trackedSeconds: number }) {
  const { effectiveLanguage, t } = useLocalization();
  const focus = formatLocalizedCompactDurationFromSeconds(focusSeconds, effectiveLanguage);
  const tracked = formatLocalizedCompactDurationFromSeconds(trackedSeconds, effectiveLanguage);
  const ko = effectiveLanguage === "ko";
  return (
    <div className="focus-hero" aria-label={ko ? `기록 ${tracked} 중 ${focus} 집중` : `Focused for ${focus} of ${tracked} tracked`}>
      <span className="focus-hero__label">{t("activity.productivity.focus")}</span>
      <strong className="focus-hero__value">{focus}</strong>
      <span className="focus-hero__detail">{ko ? `기록 ${tracked} 중` : `of ${tracked} tracked`}</span>
    </div>
  );
}
