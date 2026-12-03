import { useId, useMemo, useState } from "react";
import { ModalPresence } from "../../../../components/ModalPresence";
import { useLocalization } from "../../../localization/LocalizationContext";
import type { Translate } from "../../../localization/translate";
import type { AchievementId } from "../../achievementCatalog";
import { reportAchievementDetailOpened } from "../../achievementAnalytics";
import type { AlmostThereEntry } from "../../achievementCollection";
import { achievementName } from "../../achievementCopy";
import { progressNote } from "../../achievementProgress";
import { achievementRowParts, earnedTiles } from "../../achievementRows";
import type { AchievementItem } from "../../useAchievements";
import type { AppMilestoneItem } from "../../appMilestones";
import type { AchievementLayoutTabProps } from "../types";
import { C15Medal } from "./C15Medal";
import { C15Popup } from "./C15Popup";
import { AppAchievementTile, AppGoal, AppMilestonePopup } from "./C15Apps";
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

/** A goal under way: the medal it leads to, in colour, beside its name, the bar under it with how far along and what is left. */
function Goal({ entry, onOpen }: { readonly entry: AlmostThereEntry; readonly onOpen: OpenProps["onOpen"] }) {
  const { effectiveLanguage, t } = useLocalization();
  const { item } = entry;
  const id = item.definition.id;
  const left = progressNote(item, t, effectiveLanguage);
  return (
    <li className="c15-goal" data-state="locked" data-almost-there-id={id}>
      <button type="button" className="c15-goal__button" aria-haspopup="dialog" aria-label={openLabel(item, t)} onClick={() => onOpen(id)}>
        <C15Medal item={item} className="c15-medal c15-goal__medal" stage="silver" />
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

/** One achievement in the grid: the medal, its name under it and one quiet fact; opens its popup. */
function Tile({ item, isNew, onOpen }: OpenProps & { readonly isNew: boolean }) {
  const { effectiveLanguage, t } = useLocalization();
  const newId = useId();
  const { definition, earned } = item;
  const fact = rowFact(item, t, effectiveLanguage);
  // A repeat's count sits on the medal, so the line under the name keeps one fact.
  const times = earned && definition.repeatable && earned.count > 1 ? "×" + earned.count : null;
  const line = fact?.kind === "count" ? fact.word : fact?.kind === "rarity" ? fact.figure + " " + fact.word : fact?.figure ?? null;
  return (
    <li className="c15-tile" data-state={earned ? "earned" : "locked"} data-new={isNew ? "true" : undefined}>
      <button type="button" className="c15-tile__button" aria-haspopup="dialog" aria-label={openLabel(item, t)} aria-describedby={isNew ? newId : undefined} onClick={() => onOpen(definition.id)}>
        <span className="c15-tile__medal-box">
          <C15Medal item={item} className="c15-medal c15-tile__medal" />
          {times ? <span className="c15-tile__times" aria-hidden="true">{times}</span> : null}
          {isNew ? <span id={newId} className="c15-tile__new">{t("achievements.c15.newTag")}</span> : null}
        </span>
        <span className="c15-tile__name">{achievementName(item, t)}</span>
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
 * The hidden achievements not earned yet, as one medal: identical question
 * marks side by side say nothing more than how many are left, so the count
 * goes in the name. It opens the hidden achievement's popup.
 */
function HiddenTile({ items, onOpen }: { readonly items: readonly AchievementItem[]; readonly onOpen: OpenProps["onOpen"] }) {
  const { t } = useLocalization();
  const first = items[0]!;
  const name = t("achievements.c15.hiddenMany", { count: items.length });
  return (
    <li className="c15-tile" data-state="locked" data-hidden-count={items.length}>
      <button type="button" className="c15-tile__button" aria-haspopup="dialog" aria-label={t("achievements.tileLocked", { name })} onClick={() => onOpen(first.definition.id)}>
        <span className="c15-tile__medal-box">
          <C15Medal item={first} className="c15-medal c15-tile__medal" />
        </span>
        <span className="c15-tile__name">{name}</span>
      </button>
    </li>
  );
}

/**
 * Insights › Achievements: up to three goals under way lead with their bars,
 * then the medals as a grid in two parts, earned (new since the last visit
 * first, then rarest first, app medals placed by their step, a drifting day
 * and very long hours last) and not yet (furthest along first, then the hidden
 * ones, as one medal when several are left). Each opens its popup.
 */
export function C15Tab({ model }: AchievementLayoutTabProps) {
  const { t } = useLocalization();
  const { status, items, failedEmpty, choose, isNew, onOpenDay, onRetry, apps, appIcons } = model;
  // Focus with apps joins the achievements: one app's next step among the goals under way, each app's highest step among the earned medals.
  const appGoal = closestAppGoal(apps);
  const parts = useMemo(
    () => achievementRowParts(items, { almost: C15_GOALS_SHOWN - (appGoal ? 1 : 0), earned: "rarest" }),
    [appGoal, items],
  );
  const earned = useMemo(() => earnedTiles(parts.earned, apps), [parts.earned, apps]);
  const [popupId, setPopupId] = useState<AchievementId | null>(null);
  const [appPopupKey, setAppPopupKey] = useState<string | null>(null);
  const appPopup = appPopupKey ? apps.find((item) => item.source.key === appPopupKey) ?? null : null;

  if (model.loading) return <C15Loading label={t("achievements.loading")} />;

  const open = (id: AchievementId) => {
    setPopupId(id);
    choose(id);
    reportAchievementDetailOpened();
  };
  const popupItem = popupId ? items.find((item) => item.definition.id === popupId) ?? null : null;
  const tile = (item: AchievementItem) => <Tile key={item.definition.id} item={item} isNew={isNew(item)} onOpen={open} />;
  // What the card announced, or what arrived quietly, leads the earned medals so the visit starts with it.
  const isNewEntry = (entry: (typeof earned)[number]) => entry.kind === "achievement" && isNew(entry.item);
  const earnedShown = [...earned.filter(isNewEntry), ...earned.filter((entry) => !isNewEntry(entry))];
  const hiddenTogether = parts.hidden.length > 1;
  const later = hiddenTogether ? parts.notYet : [...parts.notYet, ...parts.hidden];

  return (
    <div className="c15">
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

      {parts.almost.length > 0 || appGoal ? (
        <section className="c15-part" aria-labelledby="c15-part-under-way">
          <h2 id="c15-part-under-way" className="c15-part__label">{t("achievements.c15.part.underWay")}</h2>
          <ol className="c15-goals">
            {parts.almost.map((entry) => <Goal key={entry.item.definition.id} entry={entry} onOpen={open} />)}
            {appGoal ? <AppGoal item={appGoal} onOpen={setAppPopupKey} /> : null}
          </ol>
        </section>
      ) : null}

      {earnedShown.length > 0 ? (
        <section className="c15-part" aria-labelledby="c15-part-earned">
          <h2 id="c15-part-earned" className="c15-part__label">{t("achievements.c15.part.earned")}</h2>
          <ol className="c15-grid">
            {earnedShown.map((entry) => entry.kind === "achievement"
              ? tile(entry.item)
              : <AppAchievementTile key={entry.item.source.key} item={entry.item} appIcons={appIcons} onOpen={setAppPopupKey} />)}
          </ol>
        </section>
      ) : null}


      {later.length > 0 || hiddenTogether ? (
        <section className="c15-part" aria-labelledby="c15-part-later">
          <h2 id="c15-part-later" className="c15-part__label">{t("achievements.c15.part.notYet")}</h2>
          <ol className="c15-grid">
            {later.map(tile)}
            {hiddenTogether ? <HiddenTile items={parts.hidden} onOpen={open} /> : null}
          </ol>
        </section>
      ) : null}

      {/* Only while the latest days are still being worked out; otherwise the tab ends with its last medal. */}
      {status === "loading" ? <p className="c15-footnote" role="status">{t("achievements.loading")}</p> : null}
      <ModalPresence>
        {popupItem ? <C15Popup item={popupItem} onClose={() => setPopupId(null)} onOpenDay={onOpenDay} /> : null}
        {appPopup ? <AppMilestonePopup item={appPopup} appIcons={appIcons} onClose={() => setAppPopupKey(null)} /> : null}
      </ModalPresence>
    </div>
  );
}

/** Of the five apps with the most focus, the one closest to its next step. */
function closestAppGoal(apps: readonly AppMilestoneItem[]): AppMilestoneItem | null {
  return apps.slice(0, 5).filter((item) => item.next !== null).sort((left, right) => right.share - left.share)[0] ?? null;
}
