import { useEffect, useMemo, useState } from "react";
import { ActionLabel } from "../../../../components/ActionLabel";
import { detectHostPlatform } from "../../../../lib/api/accessibilityClient";
import { useLocalization } from "../../../localization/LocalizationContext";
import { copyShareCardPng, openShareComposer, saveShareCardWithDialog, shareCardSvgDataUrl } from "../../../share/shareCardExport";
import { buildShareComposerUrl } from "../../../share/shareCardSocial";
import { achievementBadgeStage, achievementBadgeUrl } from "../../achievementBadge";
import { achievementCondition, achievementDay, achievementName, formatAchievementDay, shownRarity } from "../../achievementCopy";
import { formatRarityPercent } from "../../achievementRarity";
import { ACHIEVEMENT_SHARE_SIZES, imageDataUrl, renderAchievementShareSvg, type AchievementShareFormat, type AchievementShareTheme } from "../../achievementShareCard";
import { mutedBadgeHex } from "../../render3d/palette";
import type { AchievementItem } from "../../useAchievements";
import { dayFigure, RARE_BELOW_PERCENT } from "./c15Copy";

type Action = "copy" | "save" | "x";

/** How long a finished action keeps its done label. */
const DONE_MS = 2200;

/** The image takes the app's theme, so it looks like the card it came from. */
function appTheme(): AchievementShareTheme {
  return typeof document !== "undefined" && document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

/**
 * The card turned over to share it: the image as it will post, then copy,
 * save or post on X. The image carries the achievement, the day that earned it
 * and the share of users; never an app's name or any other record.
 */
export function C15Share({ item, onBack, onShared }: { readonly item: AchievementItem; readonly onBack: () => void; readonly onShared?: () => void }) {
  const { effectiveLanguage, t } = useLocalization();
  const { id } = item.definition;
  const stage = achievementBadgeStage(item);
  const [medal, setMedal] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState<Action | null>(null);
  const [done, setDone] = useState<Action | null>(null);
  const [failed, setFailed] = useState(false);
  // Square by default, as desktop share cards mostly are; 16:9 for link-style posts. The tone starts from the app's theme.
  const [format, setFormat] = useState<AchievementShareFormat>("square");
  const [theme, setTheme] = useState<AchievementShareTheme>(appTheme);
  useEffect(() => {
    let alive = true;
    const url = achievementBadgeUrl(id, stage);
    (url ? imageDataUrl(url) : Promise.resolve(null)).then((value) => { if (alive) setMedal(value); }, () => { if (alive) setMedal(null); });
    return () => { alive = false; };
  }, [id, stage]);
  useEffect(() => {
    if (!done) return undefined;
    const timer = window.setTimeout(() => setDone(null), DONE_MS);
    return () => window.clearTimeout(timer);
  }, [done]);

  const name = achievementName(item, t);
  const svg = useMemo(() => {
    if (medal === undefined) return null;
    const day = achievementDay(item);
    const rarity = shownRarity(item);
    return renderAchievementShareSvg({
      eyebrow: t("achievements.dialog.eyebrow"),
      name,
      condition: achievementCondition(item, t),
      day: day ? formatAchievementDay(day, effectiveLanguage) : null,
      figure: day ? dayFigure(item, item.historyFacts?.[day], t, effectiveLanguage) : null,
      rarity: rarity ? { figure: formatRarityPercent(rarity.percent, effectiveLanguage) + "%", caption: t("achievements.c15.share.rarity"), notable: rarity.percent < RARE_BELOW_PERCENT } : null,
      medalDataUrl: medal,
      tint: mutedBadgeHex(id),
      theme,
      format,
      language: effectiveLanguage,
    });
  }, [effectiveLanguage, format, id, item, medal, name, t, theme]);

  const { width, height } = ACHIEVEMENT_SHARE_SIZES[format];
  // Each action keeps its button's footprint: busy, then a done label for a moment; a failure says so under the buttons.
  const run = (action: Action, work: Promise<boolean>) => {
    setBusy(action);
    setFailed(false);
    work.then((finished) => {
      setBusy(null);
      if (!finished) return;
      setDone(action);
      onShared?.();
    }, () => {
      setBusy(null);
      setFailed(true);
    });
  };
  // The copy must start inside the click: WebKit takes the image only as a promise made in the gesture.
  const copy = () => { if (svg) run("copy", copyShareCardPng(svg, width, height).then(() => true)); };
  const save = () => { if (svg) run("save", saveShareCardWithDialog(svg, width, height, "drifty-" + id + "-" + format + ".png").then((result) => !result.cancelled)); };
  const post = () => {
    if (!svg) return;
    const url = buildShareComposerUrl("x", t("achievements.c15.share.caption", { name }), detectHostPlatform());
    run("x", copyShareCardPng(svg, width, height).then(() => openShareComposer(url)).then(() => true));
  };
  const labels = {
    copy: [t("achievements.c15.share.copy"), t("achievements.c15.share.copied")],
    save: [t("achievements.c15.share.save"), t("achievements.c15.share.saved")],
    x: [t("achievements.c15.share.x"), t("achievements.c15.share.xDone")],
  } as const;
  const label = (action: Action) => (
    <ActionLabel busy={busy === action} reserve={[labels[action][1]]}>{done === action ? labels[action][1] : labels[action][0]}</ActionLabel>
  );

  return (
    <div className="c15-share">
      <button type="button" className="c15-share__back" onClick={onBack}><span aria-hidden="true">‹ </span>{t("achievements.c15.share.back")}</button>
      {/* A failure takes the title's place, a slot the sheet already has, so nothing below moves. */}
      <h2 className="c15-share__title" data-failed={failed ? "true" : undefined}>{failed ? t("achievements.c15.share.failed") : t("achievements.c15.share.title")}</h2>
      <p className="c15-sr" role="status">{failed ? t("achievements.c15.share.failed") : null}</p>
      <div className="c15-share__preview" data-theme={theme} data-format={format}>
        {svg ? <img src={shareCardSvgDataUrl(svg)} alt={t("achievements.c15.share.alt", { name })} draggable={false} /> : null}
      </div>
      <div className="c15-share__options">
        <div className="seg" role="group" aria-label={t("achievements.c15.share.format")}>
          {(["square", "wide"] as const).map((value) => (
            <button key={value} type="button" aria-pressed={format === value} className={format === value ? "on" : undefined} onClick={() => setFormat(value)}>
              {t(value === "square" ? "achievements.c15.share.square" : "achievements.c15.share.wide")}
            </button>
          ))}
        </div>
        <div className="seg" role="group" aria-label={t("achievements.c15.share.tone")}>
          {(["light", "dark"] as const).map((value) => (
            <button key={value} type="button" aria-pressed={theme === value} className={theme === value ? "on" : undefined} onClick={() => setTheme(value)}>
              {t(value === "light" ? "achievements.c15.share.light" : "achievements.c15.share.dark")}
            </button>
          ))}
        </div>
      </div>
      <div className="c15-card__actions c15-share__actions">
        <button type="button" className="modal-btn modal-btn--primary" disabled={!svg || busy !== null} onClick={copy}>{label("copy")}</button>
        <div className="c15-share__more">
          <button type="button" className="modal-btn modal-btn--secondary" disabled={!svg || busy !== null} onClick={save}>{label("save")}</button>
          <button type="button" className="modal-btn modal-btn--secondary" disabled={!svg || busy !== null} onClick={post}>{label("x")}</button>
        </div>
      </div>
    </div>
  );
}
