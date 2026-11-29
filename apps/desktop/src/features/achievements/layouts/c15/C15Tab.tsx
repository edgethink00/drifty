import { useMemo, useState } from "react";
import { ModalPresence } from "../../../../components/ModalPresence";
import { useLocalization } from "../../../localization/LocalizationContext";
import type { Translate } from "../../../localization/translate";
import type { AchievementId } from "../../achievementCatalog";
import { reportAchievementDetailOpened } from "../../achievementAnalytics";
import type { AlmostThereEntry } from "../../achievementCollection";
import { useAchievementGridVariant, type AchievementGridVariant } from "../../achievementDesignReview";
import { achievementName } from "../../achievementCopy";
import { progressNote } from "../../achievementProgress";
import { achievementRowParts } from "../../achievementRows";
import type { AchievementItem } from "../../useAchievements";
import type { AchievementLayoutTabProps } from "../types";
import { C15Medal } from "./C15Medal";
import { C15Popup } from "./C15Popup";
import { medalTint, rowFact } from "./c15Copy";

/** At most this many goals under way lead the tab with their bars; the rest wait in the grid. */
export const C15_GOALS_SHOWN = 3;
const SKELETON_TILES = 10;

type OpenProps = {
  readonly item: AchievementItem;
  readonly onOpen: (id: AchievementId) => void;
};

/** The label every achievement's button carries, wherever it sits. */
function openLabel(item: AchievementItem, t: Translate): string {
  return t(item.earned ? "achievements.tileEarned" : "achievements.tileLocked", { name: achievementName(item, t) });
}

/** A goal under way: a small medal beside its name, the bar under it with how far along and what is left. */
function Goal({ entry, colored, onOpen }: { readonly entry: AlmostThereEntry; readonly colored: boolean; readonly onOpen: OpenProps["onOpen"] }) {
  const { effectiveLanguage, t } = useLocalization();
  const { item } = entry;
  const id = item.definition.id;
  const left = progressNote(item, t, effectiveLanguage);
  return (
    <li className="c15-goal" data-state="locked" data-almost-there-id={id}>
      <button type="button" className="c15-goal__button" aria-haspopup="dialog" aria-label={openLabel(item, t)} onClick={() => onOpen(id)}>
        <C15Medal item={item} className="c15-medal c15-goal__medal" stage={colored ? "silver" : undefined} />
        <span className="c15-goal__text">
          <span className="c15-goal__name">{achievementName(item, t)}</span>
          <span className="c15-bar" aria-hidden="true" style={medalTint(id)}><span style={{ width: Math.round(entry.share * 100) + "%" }} /></span>
          <span className="c15-goal__ends">
            <span className="c15-goal__share">{t("achievements.c15.percent", { percent: Math.round(entry.share * 100) })}</span>
            {left ? <span className="c15-goal__left">{left}</span> : null}
          </span>
        </span>
      </button>
    </li>
  );
}

/** What the line under a medal's name says: every fact, only a rare share, or nothing. */
type TileFacts = "all" | "rare" | "none";

const TILE_FACTS: Readonly<Record<AchievementGridVariant, TileFacts>> = { a: "all", b: "rare", c: "rare", d: "none", e: "all" };

/** One achievement in the grid: the medal, its name under it and one quiet fact; opens its popup. */
function Tile({ item, isNew, facts, onOpen }: OpenProps & { readonly isNew: boolean; readonly facts: TileFacts }) {
  const { effectiveLanguage, t } = useLocalization();
  const { definition, earned } = item;
  const fact = rowFact(item, t, effectiveLanguage);
  // A repeat's count sits on the medal, so the line under the name keeps one fact.
  const times = earned && definition.repeatable && earned.count > 1 ? "×" + earned.count : null;
  const shown = facts === "all" || (facts === "rare" && fact?.kind === "rarity" && fact.notable) ? fact : null;
  const line = shown?.kind === "count" ? shown.word : shown?.kind === "rarity" ? shown.figure + " " + shown.word : shown?.figure ?? null;
  return (
    <li className="c15-tile" data-state={earned ? "earned" : "locked"} data-new={isNew ? "true" : undefined}>
      <button type="button" className="c15-tile__button" aria-haspopup="dialog" aria-label={openLabel(item, t)} onClick={() => onOpen(definition.id)}>
        <span className="c15-tile__medal-box">
          <C15Medal item={item} className="c15-medal c15-tile__medal" />
          {times ? <span className="c15-tile__times" aria-hidden="true">{times}</span> : null}
        </span>
        <span className="c15-tile__name">
          {isNew ? <span className="c15-dot" aria-hidden="true" /> : null}
          {achievementName(item, t)}
        </span>
        {line ? <span className="c15-tile__fact" data-kind={fact?.kind} data-notable={fact?.notable ? "true" : undefined}>{line}</span> : null}
      </button>
    </li>
  );
}

function C15Loading({ label }: { readonly label: string }) {
  return (
    <div className="c15 c15--loading">
      <div className="c15-summary">
        <p className="c15-summary__count" role="status">{label}</p>
      </div>
      <ol className="c15-grid" aria-hidden="true">
        {Array.from({ length: SKELETON_TILES }, (_, index) => (
          <li key={index} className="c15-tile">
            <span className="c15-tile__button c15-tile__button--skeleton">
              <span className="c15-medal c15-tile__medal"><span className="c15-skeleton c15-skeleton--medal" /></span>
              <span className="c15-skeleton c15-skeleton--name" />
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * Insights › Achievements: up to three goals under way lead with their bars,
 * then the medals as a grid in two parts, earned (most often first) and not
 * yet (furthest along first, hidden ones last). Each opens its popup.
 */
export function C15Tab({ model }: AchievementLayoutTabProps) {
  const { t } = useLocalization();
  const { status, items, failedEmpty, choose, isNew, onOpenDay, onRetry } = model;
  const variant = useAchievementGridVariant();
  const parts = useMemo(() => achievementRowParts(items, { almost: C15_GOALS_SHOWN, earned: "most" }), [items]);
  const [popupId, setPopupId] = useState<AchievementId | null>(null);

  if (model.loading) return <C15Loading label={t("achievements.loading")} />;

  const open = (id: AchievementId) => {
    setPopupId(id);
    choose(id);
    reportAchievementDetailOpened();
  };
  const popupItem = popupId ? items.find((item) => item.definition.id === popupId) ?? null : null;
  const tile = (item: AchievementItem) => <Tile key={item.definition.id} item={item} isNew={isNew(item)} facts={TILE_FACTS[variant]} onOpen={open} />;
  const later = [...parts.notYet, ...parts.hidden];
  // Variant c gathers every medal into one collection, earned first; the others keep earned and not yet apart.
  const oneCollection = variant === "c";

  return (
    <div className="c15" data-grid={variant}>
      {failedEmpty ? (
        <div className="c15-failed" role="alert">
          <p>{t("achievements.error")}</p>
          <button type="button" className="app-btn app-btn--secondary app-btn--compact" onClick={onRetry}>{t("achievements.retry")}</button>
        </div>
      ) : status === "error" ? (
        <div className="c15-head">
          <p className="c15-notice" role="alert">
            <span>{t("achievements.error")}</span>
            <button type="button" className="app-btn app-btn--secondary app-btn--compact" onClick={onRetry}>{t("achievements.retry")}</button>
          </p>
        </div>
      ) : null}

      {parts.almost.length > 0 ? (
        <section className="c15-part" aria-labelledby="c15-part-under-way">
          <h2 id="c15-part-under-way" className="c15-part__label">{t("achievements.c15.part.underWay")}</h2>
          <ol className="c15-goals">{parts.almost.map((entry) => <Goal key={entry.item.definition.id} entry={entry} colored={variant !== "a"} onOpen={open} />)}</ol>
        </section>
      ) : null}

      {oneCollection ? (
        <ol className="c15-grid c15-part">{[...parts.earned, ...later].map(tile)}</ol>
      ) : null}

      {!oneCollection && parts.earned.length > 0 ? (
        <section className="c15-part" aria-labelledby="c15-part-earned">
          <h2 id="c15-part-earned" className="c15-part__label">{t("achievements.c15.part.earned")}</h2>
          <ol className="c15-grid">{parts.earned.map(tile)}</ol>
        </section>
      ) : null}

      {!oneCollection && later.length > 0 ? (
        <section className="c15-part" aria-labelledby="c15-part-later">
          <h2 id="c15-part-later" className="c15-part__label">{t("achievements.c15.part.notYet")}</h2>
          <ol className="c15-grid">{later.map(tile)}</ol>
        </section>
      ) : null}

      {/* Only while the latest days are still being worked out; otherwise the tab ends with its last medal. */}
      {status === "loading" ? <p className="c15-footnote" role="status">{t("achievements.loading")}</p> : null}
      <ModalPresence>
        {popupItem ? <C15Popup item={popupItem} onClose={() => setPopupId(null)} onOpenDay={onOpenDay} /> : null}
      </ModalPresence>
    </div>
  );
}
