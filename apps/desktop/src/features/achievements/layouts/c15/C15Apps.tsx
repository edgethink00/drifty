import { useId, useState, type CSSProperties } from "react";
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
import { formatAchievementDay } from "../../achievementCopy";
import { appMedalUrl } from "../../achievementBadge";
import { APP_MILESTONE_HOURS, type AppMilestoneHours, type AppMilestoneItem, type AppSourceRef } from "../../appMilestones";

const HOUR = 3600;
/** Apps shown before "Show all". */
export const APPS_SHOWN = 12;

export function tierLabel(hours: number, language: DisplayLanguage): string {
  return formatLocalizedCompactDurationFromSeconds(hours * HOUR, language);
}

/** "YouTube 100h": an app's step named as one achievement. */
export function appMilestoneName(item: AppMilestoneItem, hours: AppMilestoneHours, language: DisplayLanguage): string {
  return item.source.label + " " + tierLabel(hours, language);
}

/** What is left to the next step, or that every step is reached. */
export function appNextNote(item: AppMilestoneItem, t: Translate, language: DisplayLanguage): string {
  if (!item.next) return t("achievements.c15.apps.max");
  return t("achievements.c15.apps.next", {
    tier: tierLabel(item.next, language),
    left: formatLocalizedCompactDurationFromSeconds(Math.max(0, item.next * HOUR - item.totalSeconds), language),
  });
}

/** The app's own icon, or the site's from the local icon cache. */
export function AppIcon({ source, appIcons, size }: { readonly source: AppSourceRef; readonly appIcons: AppIconMap; readonly size: number }) {
  const appIcon = appIcons[source.bundleId ?? source.appName] ?? appIcons[source.appName] ?? null;
  if (source.domain) {
    return <SiteFavicon domain={source.domain} size={size} iconSrc={appIcons[source.domain] ?? undefined} fallbackIconSrc={appIcon} />;
  }
  return (
    <span className="c15-appicon" style={{ width: size, height: size } as CSSProperties}>
      <AppGlyph appName={source.appName} iconSrc={appIcon} size="lg" />
    </span>
  );
}

/** Which metal a step is struck in: silver up to 50 hours, gold up to 250, gold with a second rim from 500. */
export function tierMetal(hours: AppMilestoneHours | null): "none" | "silver" | "gold" | "ring" {
  if (hours === null) return "none";
  if (hours >= 500) return "ring";
  return hours >= 100 ? "gold" : "silver";
}

/**
 * The app's medal: the same baked coin as the achievements' (silver to 50
 * hours, rose gold from 100, a second band from 500) with the app's own icon
 * inlaid in its field, and the step on a small chip in the coin's metal.
 */
export function AppCoin({ item, appIcons, hours = item.tier, chip = true, small = false }: {
  readonly item: AppMilestoneItem;
  readonly appIcons: AppIconMap;
  readonly hours?: AppMilestoneHours | null;
  readonly chip?: boolean;
  readonly small?: boolean;
}) {
  const { effectiveLanguage } = useLocalization();
  const metal = tierMetal(hours);
  const src = appMedalUrl(metal === "none" ? "silver" : metal, small);
  return (
    <span className="c15-appmedal" data-metal={metal} aria-hidden="true">
      {src ? <img className="c15-appmedal__coin" src={src} alt="" draggable={false} /> : null}
      <span className="c15-appmedal__icon" data-kind={item.source.domain ? "site" : "app"}><AppIcon source={item.source} appIcons={appIcons} size={64} /></span>
      {chip && hours ? <span className="c15-appmedal__chip">{tierLabel(hours, effectiveLanguage)}</span> : null}
    </span>
  );
}

type OpenApp = (key: string) => void;

function tileLabel(item: AppMilestoneItem, t: Translate, language: DisplayLanguage): string {
  return t("achievements.c15.apps.tile", { name: item.source.label, duration: formatLocalizedCompactDurationFromSeconds(item.totalSeconds, language) });
}

/** A: each app as a medal in the grid, the step on its chip and the time together under its name. */
function GridTile({ item, appIcons, onOpen }: { readonly item: AppMilestoneItem; readonly appIcons: AppIconMap; readonly onOpen: OpenApp }) {
  const { effectiveLanguage, t } = useLocalization();
  return (
    <li className="c15-tile" data-state="earned">
      <button type="button" className="c15-tile__button" aria-haspopup="dialog" aria-label={tileLabel(item, t, effectiveLanguage)} onClick={() => onOpen(item.source.key)}>
        <span className="c15-tile__medal-box"><AppCoin item={item} appIcons={appIcons} /></span>
        <span className="c15-tile__name">{item.source.label}</span>
        <span className="c15-tile__fact">{formatLocalizedCompactDurationFromSeconds(item.totalSeconds, effectiveLanguage)}</span>
      </button>
    </li>
  );
}

/** C: one step of an app as an earned achievement in the main grid ("YouTube 100h"). */
export function AppAchievementTile({ item, appIcons, onOpen }: { readonly item: AppMilestoneItem; readonly appIcons: AppIconMap; readonly onOpen: OpenApp }) {
  const { effectiveLanguage, t } = useLocalization();
  if (!item.tier) return null;
  const reachedDay = item.reached[item.reached.length - 1]?.day ?? null;
  return (
    <li className="c15-tile" data-state="earned" data-app={item.source.key}>
      <button type="button" className="c15-tile__button" aria-haspopup="dialog" aria-label={tileLabel(item, t, effectiveLanguage)} onClick={() => onOpen(item.source.key)}>
        <span className="c15-tile__medal-box"><AppCoin item={item} appIcons={appIcons} chip={false} /></span>
        <span className="c15-tile__name">{appMilestoneName(item, item.tier, effectiveLanguage)}</span>
        {reachedDay ? <span className="c15-tile__fact">{formatAchievementDay(reachedDay, effectiveLanguage)}</span> : null}
      </button>
    </li>
  );
}

/** C: the next step of an app as a goal under way, beside the achievements' own. */
export function AppGoal({ item, appIcons, onOpen }: { readonly item: AppMilestoneItem; readonly appIcons: AppIconMap; readonly onOpen: OpenApp }) {
  const { effectiveLanguage, t } = useLocalization();
  if (!item.next) return null;
  return (
    <li className="c15-goal" data-state="locked" data-app-goal={item.source.key}>
      <button type="button" className="c15-goal__button" aria-haspopup="dialog" aria-label={tileLabel(item, t, effectiveLanguage)} onClick={() => onOpen(item.source.key)}>
        <span className="c15-goal__medal c15-goal__medal--app"><AppCoin item={item} appIcons={appIcons} hours={item.next} chip={false} small /></span>
        <span className="c15-goal__text">
          <span className="c15-goal__name">{appMilestoneName(item, item.next, effectiveLanguage)}</span>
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

/** B: an app as a row: icon and name, the time together, its steps as a ladder and the bar to the next. */
function LadderRow({ item, appIcons, onOpen }: { readonly item: AppMilestoneItem; readonly appIcons: AppIconMap; readonly onOpen: OpenApp }) {
  const { effectiveLanguage, t } = useLocalization();
  return (
    <li className="c15-ladder__item">
      <button type="button" className="c15-ladder__row" aria-haspopup="dialog" aria-label={tileLabel(item, t, effectiveLanguage)} onClick={() => onOpen(item.source.key)}>
        <AppIcon source={item.source} appIcons={appIcons} size={28} />
        <span className="c15-ladder__body">
          <span className="c15-ladder__line">
            <span className="c15-ladder__name">{item.source.label}</span>
            <span className="c15-ladder__total">{formatLocalizedCompactDurationFromSeconds(item.totalSeconds, effectiveLanguage)}</span>
          </span>
          <span className="c15-ladder__steps" aria-hidden="true">
            {APP_MILESTONE_HOURS.map((hours) => {
              const state = item.tier !== null && hours <= item.tier ? "reached" : hours === item.next ? "next" : "later";
              return (
                <span key={hours} className="c15-ladder__step" data-state={state} data-metal={tierMetal(hours)}>
                  <span className="c15-ladder__pip" />
                  {state === "next" ? <span className="c15-ladder__fill" style={{ width: Math.round(item.share * 100) + "%" }} /> : null}
                </span>
              );
            })}
          </span>
          <span className="c15-ladder__note">
            {item.tier ? <span className="c15-ladder__tier" data-metal={tierMetal(item.tier)}>{tierLabel(item.tier, effectiveLanguage)}</span> : null}
            <span>{appNextNote(item, t, effectiveLanguage)}</span>
          </span>
        </span>
      </button>
    </li>
  );
}

/** D: an app's icon inside a ring that fills toward the next step, the step's metal on the ring. */
function RingTile({ item, appIcons, onOpen }: { readonly item: AppMilestoneItem; readonly appIcons: AppIconMap; readonly onOpen: OpenApp }) {
  const { effectiveLanguage, t } = useLocalization();
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  return (
    <li className="c15-tile" data-state="earned">
      <button type="button" className="c15-tile__button" aria-haspopup="dialog" aria-label={tileLabel(item, t, effectiveLanguage)} onClick={() => onOpen(item.source.key)}>
        <span className="c15-ring" data-metal={tierMetal(item.tier)} aria-hidden="true">
          <svg viewBox="0 0 80 80" className="c15-ring__svg">
            <circle className="c15-ring__track" cx="40" cy="40" r={radius} />
            <circle className="c15-ring__fill" cx="40" cy="40" r={radius} strokeDasharray={circumference} strokeDashoffset={circumference * (1 - item.share)} />
          </svg>
          <span className="c15-ring__face" data-kind={item.source.domain ? "site" : "app"}><AppIcon source={item.source} appIcons={appIcons} size={64} /></span>
        </span>
        <span className="c15-tile__name">{item.source.label}</span>
        <span className="c15-tile__fact c15-tile__fact--ring">
          {item.tier ? <span className="c15-ladder__tier" data-metal={tierMetal(item.tier)}>{tierLabel(item.tier, effectiveLanguage)}</span> : null}
          {formatLocalizedCompactDurationFromSeconds(item.totalSeconds, effectiveLanguage)}
        </span>
      </button>
    </li>
  );
}

/** A, B and D: the apps with a step reached, in their own part after the earned achievements. */
export function AppsPart({ variant, items, appIcons, onOpen }: {
  readonly variant: "a" | "b" | "d";
  readonly items: readonly AppMilestoneItem[];
  readonly appIcons: AppIconMap;
  readonly onOpen: OpenApp;
}) {
  const { t } = useLocalization();
  const [all, setAll] = useState(false);
  const reached = items.filter((item) => item.tier !== null);
  if (reached.length === 0) return null;
  const shown = all ? reached : reached.slice(0, APPS_SHOWN);
  return (
    <section className="c15-part c15-apps" data-apps={variant} aria-labelledby="c15-part-apps">
      <h2 id="c15-part-apps" className="c15-part__label">{t("achievements.c15.apps.title")}</h2>
      {variant === "b" ? (
        <ol className="c15-ladder">{shown.map((item) => <LadderRow key={item.source.key} item={item} appIcons={appIcons} onOpen={onOpen} />)}</ol>
      ) : (
        <ol className="c15-grid">
          {shown.map((item) => (variant === "d"
            ? <RingTile key={item.source.key} item={item} appIcons={appIcons} onOpen={onOpen} />
            : <GridTile key={item.source.key} item={item} appIcons={appIcons} onOpen={onOpen} />))}
        </ol>
      )}
      <p className="c15-apps__foot">
        <span>{t("achievements.c15.apps.privacy")}</span>
        {reached.length > APPS_SHOWN ? (
          <button type="button" className="c15-apps__more" onClick={() => setAll((value) => !value)}>
            {all ? t("achievements.c15.apps.less") : t("achievements.c15.apps.more", { count: reached.length })}
          </button>
        ) : null}
      </p>
    </section>
  );
}

/** An app's own page: its medal, the time together, each step with the day it was reached and the bar to the next. */
export function AppMilestonePopup({ item, appIcons, onClose }: { readonly item: AppMilestoneItem; readonly appIcons: AppIconMap; readonly onClose: () => void }) {
  const { effectiveLanguage, t } = useLocalization();
  const titleId = useId();
  useModalDismiss(onClose);
  const overlayDismiss = useOverlayDismiss(onClose);
  return (
    <div className="auth-modal__overlay" {...overlayDismiss}>
      <section
        className="auth-modal modal-shell c15-pop c15-apppop"
        data-modal-variant="standard"
        data-look="stage"
        lang={effectiveLanguage}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <ModalCloseButton label={t("achievements.dialog.close")} onClick={onClose} />
        <header className="c15-pop__head">
          <span className="c15-apppop__coin"><AppCoin item={item} appIcons={appIcons} /></span>
          <div className="c15-pop__title">
            <h2 id={titleId} className="c15-pop__name">{item.source.label}</h2>
            <p className="c15-pop__condition">{t("achievements.c15.apps.total", { duration: formatLocalizedCompactDurationFromSeconds(item.totalSeconds, effectiveLanguage) })}</p>
          </div>
        </header>
        {item.next ? (
          <div className="c15-pop__progress">
            <span className="c15-pop__progress-text">{appNextNote(item, t, effectiveLanguage)}</span>
            <span className="c15-pop__track" aria-hidden="true"><span className="c15-bar c15-bar--app"><span style={{ width: Math.round(item.share * 100) + "%" }} /></span></span>
          </div>
        ) : null}
        {item.reached.length > 0 ? (
          <section className="c15-pop__part" aria-labelledby={titleId + "-steps"}>
            <h3 id={titleId + "-steps"} className="c15-pop__label">{t("achievements.c15.apps.steps")}</h3>
            <dl className="c15-apppop__steps">
              {[...item.reached].reverse().map((step) => (
                <div key={step.hours} className="c15-apppop__step" data-metal={tierMetal(step.hours)}>
                  <dt>{tierLabel(step.hours, effectiveLanguage)}</dt>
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
