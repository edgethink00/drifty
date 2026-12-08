import type { CSSProperties } from "react";
import { shiftIsoDate } from "@drifty/domain";
import { useLocalization } from "../../../localization/LocalizationContext";
import { achievementCondition, achievementDay, achievementName, formatAchievementDay, shownRarity } from "../../achievementCopy";
import { formatRarityPercent } from "../../achievementRarity";
import { nextAchievementStep } from "../../achievementNextStep";
import { carriesOn, progressShare, progressText, remainingText } from "../../achievementProgress";
import type { AchievementItem } from "../../useAchievements";
import type { AchievementLayoutCardProps } from "../types";
import { C15Medal, C15SpinMedal } from "./C15Medal";
import { ShareIcon } from "../../../share/ShareIcon";
import { medalEngraving, medalGlow, medalTint, RARE_BELOW_PERCENT, rowFact } from "./c15Copy";
import { appStepHex, mutedBadgeHex } from "../../render3d/palette";
import { formatLocalizedCompactDurationFromSeconds } from "../../../../lib/formatting";
import type { AppStepArrival } from "../../appMilestones";
import { AppMedal, appMilestoneName, tierLabel } from "./C15Apps";

/** Rows past this many arrive together, so a long first look still settles quickly. */
const STAGGERED_ROWS = 6;

type DayProps = { readonly today?: string; readonly onOpenDay?: (day: string) => void };

/** The next step up and how far along it is, the way a milestone card shows "5/10 · 5 more until your next milestone". */
function NextStep({ item }: { readonly item: AchievementItem }) {
  const { effectiveLanguage, t } = useLocalization();
  const figure = progressText(item, t, effectiveLanguage);
  const left = carriesOn(item) ? remainingText(item, t, effectiveLanguage) : null;
  return (
    <section className="c15-card__next" aria-label={t("achievements.c15.card.next")} data-next-id={item.definition.id}>
      <C15Medal item={item} small stage="silver" className="c15-medal c15-card__next-medal" />
      <span className="c15-card__next-text">
        <span className="c15-card__next-head">
          <span className="c15-card__next-label">{t("achievements.c15.card.next")}</span>
          <span className="c15-card__next-name">{achievementName(item, t)}</span>
        </span>
        <span className="c15-card__next-bar" style={medalTint(item.definition.id)} aria-hidden="true"><span style={{ width: Math.round(progressShare(item) * 100) + "%" }} /></span>
        <span className="c15-card__next-ends">
          {figure ? <span className="c15-card__next-figure">{figure}</span> : null}
          {left ? <span className="c15-card__next-left">{left}</span> : null}
        </span>
      </span>
    </section>
  );
}

/**
 * The day it came from: achievements are judged once a day has ended, so the
 * card arrives the morning after and says which day earned it ("Yesterday ·
 * December 1"). The date opens that day; what the day reached is shown there
 * and on the achievement's own page, so the card keeps to one quiet line.
 */
function CardDay({ item, today, onOpenDay }: { readonly item: AchievementItem } & DayProps) {
  const { effectiveLanguage, t } = useLocalization();
  const day = achievementDay(item);
  if (!day) return null;
  const date = formatAchievementDay(day, effectiveLanguage);
  const label = today && day === shiftIsoDate(today, -1) ? t("achievements.c15.card.yesterday", { date }) : date;
  return (
    <p className="c15-card__day" data-history-day={day}>
      {onOpenDay ? (
        <button type="button" className="c15-card__day-link" aria-label={t("achievements.c15.card.openDay", { date })} onClick={() => onOpenDay(day)}>{label}</button>
      ) : <span className="c15-card__day-date">{label}</span>}
    </p>
  );
}

function Story({ item, titleId, level, today, onOpenDay }: { readonly item: AchievementItem; readonly titleId?: string; readonly level: "single" | "lead" } & DayProps) {
  const { effectiveLanguage, t } = useLocalization();
  const rarity = shownRarity(item);
  return (
    <div className={"c15-card__story c15-card__story--" + level}>
      <h2 id={titleId} className="c15-card__title">{achievementName(item, t)}</h2>
      <p className="c15-card__condition">{achievementCondition(item, t)}</p>
      <CardDay item={item} today={today} onOpenDay={onOpenDay} />
      {/* The share as the card's figure: large, gold when rare as in the list, its words small under it. */}
      {rarity && level === "single" ? (
        <p className="c15-card__rarity" data-notable={rarity.percent < RARE_BELOW_PERCENT ? "true" : undefined}>
          <span className="c15-card__share">{formatRarityPercent(rarity.percent, effectiveLanguage)}%</span>
          <span className="c15-card__share-caption">{t("achievements.c15.card.shareCaption")}</span>
        </p>
      ) : null}
    </div>
  );
}

/** A found achievement as a row: medal, name over condition, the one strong fact on the right. */
function CardRow({ item, index }: { readonly item: AchievementItem; readonly index: number }) {
  const { t } = useLocalization();
  return (
    <li className="c15-cardrow" style={{ "--c15-i": Math.min(index, STAGGERED_ROWS) } as CSSProperties}>
      <C15Medal item={item} className="c15-medal c15-cardrow__medal" />
      <span className="c15-cardrow__text">
        <span className="c15-cardrow__name">{achievementName(item, t)}</span>
        <span className="c15-cardrow__condition">{achievementCondition(item, t)}</span>
      </span>
      <CardFact item={item} />
    </li>
  );
}

function CardFact({ item }: { readonly item: AchievementItem }) {
  const { effectiveLanguage, t } = useLocalization();
  const fact = rowFact(item, t, effectiveLanguage);
  return (
    <span className="c15-cardrow__fact" data-kind={fact?.kind} data-notable={fact?.notable ? "true" : undefined}>
        {fact ? (
          <>
            <span className="c15-cardrow__figure">{fact.figure}</span>
            <span className="c15-cardrow__word">{fact.word}</span>
          </>
        ) : null}
      </span>
  );
}

/** An app's new step: its name and what it took; no share of users, since the app's name never leaves the computer. */
function AppStory({ arrival, titleId, level }: { readonly arrival: AppStepArrival; readonly titleId?: string; readonly level: "single" | "lead" }) {
  const { effectiveLanguage, t } = useLocalization();
  return (
    <div className={"c15-card__story c15-card__story--" + level}>
      <h2 id={titleId} className="c15-card__title">{appMilestoneName(arrival.item, arrival.hours, t, effectiveLanguage)}</h2>
      <p className="c15-card__condition">{t("achievements.c15.apps.cardBody", { name: arrival.item.source.label, tier: tierLabel(arrival.hours, effectiveLanguage) })}</p>
    </div>
  );
}

/** An app's new step as a row: its medal, name over its focus so far. */
function AppCardRow({ arrival, index }: { readonly arrival: AppStepArrival; readonly index: number }) {
  const { effectiveLanguage, t } = useLocalization();
  return (
    <li className="c15-cardrow" style={{ "--c15-i": Math.min(index, STAGGERED_ROWS) } as CSSProperties}>
      <AppMedal hours={arrival.hours} small className="c15-medal c15-cardrow__medal" />
      <span className="c15-cardrow__text">
        <span className="c15-cardrow__name">{appMilestoneName(arrival.item, arrival.hours, t, effectiveLanguage)}</span>
        <span className="c15-cardrow__condition">{t("achievements.c15.apps.focusTotal", { duration: formatLocalizedCompactDurationFromSeconds(arrival.item.totalSeconds, effectiveLanguage) })}</span>
      </span>
      <span className="c15-cardrow__fact" />
    </li>
  );
}

function AppSingle({ arrival, titleId }: { readonly arrival: AppStepArrival; readonly titleId: string }) {
  const { t } = useLocalization();
  return (
    <>
      <p className="c15-sr">{t("achievements.dialog.eyebrow")}</p>
      <div className="c15-card__stage" style={medalGlow(appStepHex(arrival.hours))}>
        <AppMedal hours={arrival.hours} className="c15-medal c15-card__hero" />
      </div>
      <AppStory arrival={arrival} titleId={titleId} level="single" />
      <AppNextStep arrival={arrival} />
    </>
  );
}

/**
 * The app's next step of focus, as an achievement's card points at its next
 * step: the step's medal and name, focus so far over it and what is left.
 * Focus with an app only adds up, so what is left really is left. None past
 * the last step.
 */
function AppNextStep({ arrival }: { readonly arrival: AppStepArrival }) {
  const { effectiveLanguage, t } = useLocalization();
  const { item } = arrival;
  const next = item.next;
  if (!next) return null;
  const target = next * 3600;
  const left = Math.max(0, target - item.totalSeconds);
  return (
    <section className="c15-card__next" aria-label={t("achievements.c15.card.next")} data-next-app-step={next}>
      <AppMedal hours={next} small className="c15-medal c15-card__next-medal" />
      <span className="c15-card__next-text">
        <span className="c15-card__next-head">
          <span className="c15-card__next-label">{t("achievements.c15.card.next")}</span>
          <span className="c15-card__next-name">{appMilestoneName(item, next, t, effectiveLanguage)}</span>
        </span>
        <span className="c15-card__next-bar" style={{ "--c15-bar-fill": appStepHex(next) } as CSSProperties} aria-hidden="true"><span style={{ width: Math.round(Math.min(1, item.totalSeconds / target) * 100) + "%" }} /></span>
        <span className="c15-card__next-ends">
          <span className="c15-card__next-figure">{formatLocalizedCompactDurationFromSeconds(item.totalSeconds, effectiveLanguage)} / {tierLabel(next, effectiveLanguage)}</span>
          <span className="c15-card__next-left">{t("achievements.left", { amount: formatLocalizedCompactDurationFromSeconds(left, effectiveLanguage) })}</span>
        </span>
      </span>
    </section>
  );
}

function Single({ lead, titleId, allItems, today, onOpenDay }: { readonly lead: AchievementItem; readonly titleId: string; readonly allItems?: readonly AchievementItem[] } & DayProps) {
  const { effectiveLanguage, t } = useLocalization();
  const next = allItems ? nextAchievementStep(lead, allItems) : null;
  return (
    <>
      {/* The medal arriving in its own light says what this is; the words stay for screen readers. */}
      <p className="c15-sr">{t("achievements.dialog.eyebrow")}</p>
      <div className="c15-card__stage" style={medalGlow(mutedBadgeHex(lead.definition.id))}>
        <C15SpinMedal item={lead} engraving={medalEngraving(lead, t, effectiveLanguage)} className="c15-medal c15-card__hero" />
      </div>
      <Story item={lead} titleId={titleId} level="single" today={today} onOpenDay={onOpenDay} />
      {next ? <NextStep item={next} /> : null}
    </>
  );
}

function Several({ lead, others, apps, titleId, today, onOpenDay }: { readonly lead: AchievementItem | undefined; readonly others: readonly AchievementItem[]; readonly apps: readonly AppStepArrival[]; readonly titleId: string } & DayProps) {
  const { t } = useLocalization();
  // An achievement leads when there is one; otherwise the app with the most focus does.
  const appLead = lead ? null : apps[0] ?? null;
  const rowApps = lead ? apps : apps.slice(1);
  return (
    <>
      {/* The rows under "Also earned" show there are several; the count stays for screen readers. */}
      <p className="c15-sr">{t("achievements.dialog.eyebrowMany", { count: others.length + apps.length + (lead ? 1 : 0) })}</p>
      <div className="c15-card__lead" style={lead ? medalGlow(mutedBadgeHex(lead.definition.id)) : appLead ? medalGlow(appStepHex(appLead.hours)) : undefined}>
        {lead ? (
          <>
            <C15Medal item={lead} className="c15-medal c15-card__hero c15-card__hero--lead" />
            <Story item={lead} titleId={titleId} level="lead" today={today} onOpenDay={onOpenDay} />
            <CardFact item={lead} />
          </>
        ) : appLead ? (
          <>
            <AppMedal hours={appLead.hours} className="c15-medal c15-card__hero c15-card__hero--lead" />
            <AppStory arrival={appLead} titleId={titleId} level="lead" />
            <span className="c15-cardrow__fact" />
          </>
        ) : null}
      </div>
      <section className="c15-card__rows" aria-labelledby={titleId + "-also"}>
        <h3 id={titleId + "-also"} className="c15-card__rows-label">{t("achievements.dialog.alsoEarned")}</h3>
        <ol className="c15-cardrows">
          {others.map((item, index) => <CardRow key={item.definition.id} item={item} index={index} />)}
          {rowApps.map((arrival, index) => <AppCardRow key={arrival.item.source.key} arrival={arrival} index={others.length + index} />)}
        </ol>
      </section>
    </>
  );
}

function FirstLook({ ordered, apps, titleId }: { readonly ordered: readonly AchievementItem[]; readonly apps: readonly AppStepArrival[]; readonly titleId: string }) {
  const { t } = useLocalization();
  return (
    <>
      <div className="c15-card__look">
        {/* The title already says what this is; the word over it stays for screen readers. */}
        <p className="c15-sr">{t("achievements.dialog.firstLookEyebrow")}</p>
        <h2 id={titleId} className="c15-card__title c15-card__title--look">{t("achievements.dialog.firstLookTitle", { count: ordered.length + apps.length })}</h2>
        <p className="c15-card__condition">{t("achievements.dialog.firstLookBody")}</p>
      </div>
      <ol className="c15-cardrows c15-cardrows--look">
        {ordered.map((item, index) => <CardRow key={item.definition.id} item={item} index={index} />)}
        {apps.map((arrival, index) => <AppCardRow key={arrival.item.source.key} arrival={arrival} index={ordered.length + index} />)}
      </ol>
    </>
  );
}

export function C15Card({ ordered, lead, others, apps, showFirstLook, titleId, allItems, today, onOpenDay, onShare, onView }: AchievementLayoutCardProps) {
  const { t } = useLocalization();
  const total = ordered.length + apps.length;
  // The leading achievement can be shared; the first look's list and an app's step (whose name stays on this computer) cannot.
  const shareable = !showFirstLook && lead && onShare ? lead : null;
  return (
    <>
      {showFirstLook ? <FirstLook ordered={ordered} apps={apps} titleId={titleId} />
        : total > 1 ? <Several lead={lead} others={others} apps={apps} titleId={titleId} today={today} onOpenDay={onOpenDay} />
          : lead ? <Single lead={lead} titleId={titleId} allItems={allItems} today={today} onOpenDay={onOpenDay} />
            : apps[0] ? <AppSingle arrival={apps[0]} titleId={titleId} /> : null}
      {/* The corner ×, Escape and a click outside close the card, so it carries no second Close.
          Sharing is a labelled secondary button beside View achievements: found at a glance, as
          the Insights share is, kept apart from the close, and never the card's main ask. */}
      <div className="c15-card__actions" data-count={shareable ? 2 : 1}>
        {shareable ? (
          <button type="button" className="modal-btn modal-btn--secondary c15-card__share-open" onClick={() => onShare?.(shareable)}>
            <ShareIcon />
            {t("achievements.c15.share.open")}
          </button>
        ) : null}
        <button type="button" className="modal-btn modal-btn--primary" onClick={onView}>{t("achievements.dialog.view")}</button>
      </div>
    </>
  );
}
