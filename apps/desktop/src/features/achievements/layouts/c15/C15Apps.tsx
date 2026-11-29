import { useId, type CSSProperties } from "react";
import type { AppIconMap } from "@drifty/domain";
import { AppGlyph } from "../../../../components/AppGlyph";
import { ModalCloseButton } from "../../../../components/ModalCloseButton";
import { SiteFavicon } from "../../../../components/SiteFavicon";
import { formatLocalizedCompactDurationFromSeconds } from "../../../../lib/formatting";
import { useModalDismiss } from "../../../../lib/useModalDismiss";
import { useOverlayDismiss } from "../../../../lib/useOverlayDismiss";
import { useLocalization } from "../../../localization/LocalizationContext";
import type { DisplayLanguage } from "../../../localization/languagePreference";
import type { Translate } from "../../../localization/translate";
import { appMedalUrl } from "../../achievementBadge";
import { formatAchievementDay } from "../../achievementCopy";
import { useAchievementMedalStyle } from "../../achievementDesignReview";
import type { AppMilestoneHours, AppMilestoneItem, AppSourceRef } from "../../appMilestones";

const HOUR = 3600;

export function tierLabel(hours: number, language: DisplayLanguage): string {
  return formatLocalizedCompactDurationFromSeconds(hours * HOUR, language);
}

/** "Xcode 집중 500시간" / "500h focused in Xcode": one step of focus with an app, named as an achievement. */
export function appMilestoneName(item: AppMilestoneItem, hours: AppMilestoneHours, t: Translate, language: DisplayLanguage): string {
  return t("achievements.c15.apps.name", { name: item.source.label, tier: tierLabel(hours, language) });
}

/** What is left to the next step, or that every step is reached. */
export function appNextNote(item: AppMilestoneItem, t: Translate, language: DisplayLanguage): string {
  if (!item.next) return t("achievements.c15.apps.max");
  return t("achievements.c15.apps.next", {
    tier: tierLabel(item.next, language),
    left: formatLocalizedCompactDurationFromSeconds(Math.max(0, item.next * HOUR - item.totalSeconds), language),
  });
}

function tileLabel(item: AppMilestoneItem, t: Translate, language: DisplayLanguage): string {
  return t("achievements.c15.apps.tile", { name: item.source.label, duration: formatLocalizedCompactDurationFromSeconds(item.totalSeconds, language) });
}

/** The app's own icon, or the site's from the local icon cache, small beside its name. */
export function AppIcon({ source, appIcons, size }: { readonly source: AppSourceRef; readonly appIcons: AppIconMap; readonly size: number }) {
  const appIcon = appIcons[source.bundleId ?? source.appName] ?? appIcons[source.appName] ?? null;
  return (
    <span className="c15-appicon" data-kind={source.domain ? "site" : "app"} style={{ width: size, height: size } as CSSProperties} aria-hidden="true">
      {source.domain
        ? <SiteFavicon domain={source.domain} size={size} iconSrc={appIcons[source.domain] ?? undefined} fallbackIconSrc={appIcon} />
        : <AppGlyph appName={source.appName} iconSrc={appIcon} size="sm" />}
    </span>
  );
}

/** An app's initials for a monogram: two words give two capitals (VS), one word its first two letters (Xc). */
export function appMonogram(label: string): string {
  const words = label.split(/[\s._-]+/u).filter(Boolean);
  const first = [...(words[0] ?? "")];
  if (!/^[A-Za-z0-9]/u.test(first[0] ?? "")) return first[0] ?? "";
  if (words.length >= 2) return (first[0] + ([...words[1]][0] ?? "")).toUpperCase();
  return (first[0] ?? "").toUpperCase() + (first[1] ?? "").toLowerCase();
}

/** Which metal a step is struck in, for the monogram laid over a blank medal. */
function stepMetal(hours: AppMilestoneHours, earned: boolean): "locked" | "silver" | "rose" {
  if (!earned) return "locked";
  return hours >= 250 ? "rose" : "silver";
}

/** The medal for a step: the achievements' coin struck for focus with an app, in the style under review. */
export function AppMedal({ hours, label, earned = true, small = false, className = "c15-medal" }: {
  readonly hours: AppMilestoneHours;
  /** The app's name, for the monogram style. */
  readonly label: string;
  readonly earned?: boolean;
  readonly small?: boolean;
  readonly className?: string;
}) {
  const style = useAchievementMedalStyle();
  const src = appMedalUrl(hours, earned, small, style === "mono" ? "blank" : style);
  return (
    <span className={className + " c15-appmedal"} data-metal={stepMetal(hours, earned)} aria-hidden="true">
      {src ? <img src={src} alt="" draggable={false} /> : null}
      {style === "mono" ? <span className="c15-appmono">{appMonogram(label)}</span> : null}
    </span>
  );
}

type OpenApp = (key: string) => void;

/** An app's highest step as an earned medal: the medal, the app's icon and name, and its focus so far. */
export function AppAchievementTile({ item, appIcons, onOpen }: { readonly item: AppMilestoneItem; readonly appIcons: AppIconMap; readonly onOpen: OpenApp }) {
  const { effectiveLanguage, t } = useLocalization();
  if (!item.tier) return null;
  return (
    <li className="c15-tile" data-state="earned" data-app={item.source.key}>
      <button type="button" className="c15-tile__button" aria-haspopup="dialog" aria-label={tileLabel(item, t, effectiveLanguage)} onClick={() => onOpen(item.source.key)}>
        <span className="c15-tile__medal-box"><AppMedal hours={item.tier} label={item.source.label} className="c15-medal c15-tile__medal" /></span>
        <span className="c15-tile__name c15-tile__name--app">
          <AppIcon source={item.source} appIcons={appIcons} size={14} />
          <span>{item.source.label}</span>
        </span>
        <span className="c15-tile__fact">{t("achievements.c15.apps.focusTotal", { duration: formatLocalizedCompactDurationFromSeconds(item.totalSeconds, effectiveLanguage) })}</span>
      </button>
    </li>
  );
}

/** The next step of an app as a goal under way, beside the achievements' own. */
export function AppGoal({ item, onOpen }: { readonly item: AppMilestoneItem; readonly onOpen: OpenApp }) {
  const { effectiveLanguage, t } = useLocalization();
  if (!item.next) return null;
  return (
    <li className="c15-goal" data-state="locked" data-app-goal={item.source.key}>
      <button type="button" className="c15-goal__button" aria-haspopup="dialog" aria-label={tileLabel(item, t, effectiveLanguage)} onClick={() => onOpen(item.source.key)}>
        <AppMedal hours={item.next} label={item.source.label} small className="c15-medal c15-goal__medal" />
        <span className="c15-goal__text">
          <span className="c15-goal__name">{appMilestoneName(item, item.next, t, effectiveLanguage)}</span>
          <span className="c15-bar c15-bar--app" aria-hidden="true"><span style={{ width: Math.round(item.share * 100) + "%" }} /></span>
          <span className="c15-goal__ends">
            <span className="c15-goal__share">{t("achievements.c15.percent", { percent: Math.round(item.share * 100) })}</span>
            <span className="c15-goal__left">{appNextNote(item, t, effectiveLanguage)}</span>
          </span>
        </span>
      </button>
    </li>
  );
}

/** The other placement under review: the apps' medals in a row of their own after the earned achievements. */
export function AppsRow({ items, appIcons, onOpen }: { readonly items: readonly AppMilestoneItem[]; readonly appIcons: AppIconMap; readonly onOpen: OpenApp }) {
  const { t } = useLocalization();
  const reached = items.filter((item) => item.tier !== null);
  if (reached.length === 0) return null;
  return (
    <section className="c15-part" aria-labelledby="c15-part-apps">
      <h2 id="c15-part-apps" className="c15-part__label">{t("achievements.c15.apps.title")}</h2>
      <ol className="c15-grid">{reached.map((item) => <AppAchievementTile key={item.source.key} item={item} appIcons={appIcons} onOpen={onOpen} />)}</ol>
    </section>
  );
}

/** An app's own page: its medal, what earns it, the focus so far, each step with its day and the bar to the next. */
export function AppMilestonePopup({ item, appIcons, onClose }: { readonly item: AppMilestoneItem; readonly appIcons: AppIconMap; readonly onClose: () => void }) {
  const { effectiveLanguage, t } = useLocalization();
  const titleId = useId();
  useModalDismiss(onClose);
  const overlayDismiss = useOverlayDismiss(onClose);
  const shown = item.tier ?? item.next;
  return (
    <div className="auth-modal__overlay" {...overlayDismiss}>
      <section
        className="auth-modal modal-shell c15-pop c15-apppop"
        data-modal-variant="standard"
        data-state={item.tier ? "earned" : "locked"}
        data-look="stage"
        lang={effectiveLanguage}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <ModalCloseButton label={t("achievements.dialog.close")} onClick={onClose} />
        <header className="c15-pop__head">
          {shown ? <AppMedal hours={shown} label={item.source.label} earned={item.tier !== null} className="c15-medal c15-pop__medal" /> : null}
          <div className="c15-pop__title">
            <h2 id={titleId} className="c15-pop__name c15-apppop__name">
              <AppIcon source={item.source} appIcons={appIcons} size={22} />
              <span>{item.source.label}</span>
            </h2>
            <p className="c15-pop__condition">{t("achievements.c15.apps.condition")}</p>
            <p className="c15-pop__share">{t("achievements.c15.apps.focusTotal", { duration: formatLocalizedCompactDurationFromSeconds(item.totalSeconds, effectiveLanguage) })}</p>
          </div>
        </header>
        {item.next ? (
          <div className="c15-pop__progress c15-apppop__progress">
            <span className="c15-pop__progress-text">{appNextNote(item, t, effectiveLanguage)}</span>
            <span className="c15-pop__track" aria-hidden="true"><span className="c15-bar c15-bar--app"><span style={{ width: Math.round(item.share * 100) + "%" }} /></span></span>
          </div>
        ) : null}
        {item.reached.length > 0 ? (
          <section className="c15-pop__part" aria-labelledby={titleId + "-steps"}>
            <h3 id={titleId + "-steps"} className="c15-pop__label">{t("achievements.c15.apps.steps")}</h3>
            <dl className="c15-apppop__steps">
              {[...item.reached].reverse().map((step) => (
                <div key={step.hours} className="c15-apppop__step">
                  <dt><AppMedal hours={step.hours} label={item.source.label} small className="c15-apppop__mini" />{tierLabel(step.hours, effectiveLanguage)}</dt>
                  <dd>{step.day ? formatAchievementDay(step.day, effectiveLanguage) : "—"}</dd>
                </div>
              ))}
            </dl>
          </section>
        ) : null}
        <p className="c15-apppop__privacy">{t("achievements.c15.apps.privacy")}</p>
      </section>
    </div>
  );
}
