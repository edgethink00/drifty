import { useEffect, useMemo, useRef, useState } from "react";
import { ActionLabel } from "../../../../components/ActionLabel";
import { ModalCloseButton } from "../../../../components/ModalCloseButton";
import { detectHostPlatform } from "../../../../lib/api/accessibilityClient";
import { describeActionError } from "../../../../lib/actionErrors";
import { useLocalization } from "../../../localization/LocalizationContext";
import { ChevronIcon, CopyIcon, DownloadIcon, LinkedInIcon, ShareCardToast, XIcon, type ExportState } from "../../../share/ShareCardModal";
import { copyShareCardPng, openShareComposer, saveShareCardWithDialog, shareCardSvgDataUrl } from "../../../share/shareCardExport";
import { buildShareComposerUrl, type ShareCardDestination } from "../../../share/shareCardSocial";
import { achievementBadgeStage, achievementBadgeUrl } from "../../achievementBadge";
import { achievementCondition, achievementName, shownRarity } from "../../achievementCopy";
import { formatRarityPercent } from "../../achievementRarity";
import { ACHIEVEMENT_SHARE_FORMAT, ACHIEVEMENT_SHARE_SIZES, imageDataUrl, renderAchievementShareSvg, type AchievementShareTheme } from "../../achievementShareCard";
import { mutedBadgeHex } from "../../render3d/palette";
import type { AchievementItem } from "../../useAchievements";
import { RARE_BELOW_PERCENT } from "./c15Copy";

/** The image takes the app's theme, so it looks like the card it came from. */
function appTheme(): AchievementShareTheme {
  return typeof document !== "undefined" && document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

/**
 * Sharing a new achievement, in the same dialog as sharing a day or a week
 * (ShareCardModal): the image on its stage, then Copy image with Save, X and
 * LinkedIn beside it, and the same confirmation toast. When several arrived
 * together, the chevrons and dots move between them as the day share moves
 * between its stories. The image carries the achievement and the share of
 * users; never an app's name or any other record.
 */
export function C15Share({ items, initial = 0, onClose, onShared }: { readonly items: readonly AchievementItem[]; readonly initial?: number; readonly onClose: () => void; readonly onShared?: () => void }) {
  const { effectiveLanguage, t } = useLocalization();
  const hostPlatform = useMemo(() => detectHostPlatform(), []);
  const [index, setIndex] = useState(initial);
  const item = items[index] ?? items[0]!;
  const { id } = item.definition;
  const theme = useMemo(appTheme, []);
  const format = ACHIEVEMENT_SHARE_FORMAT;
  // The medal's image, tagged with the achievement it belongs to: paging keeps showing the last
  // image until the next one is read, so the stage never empties between pages.
  const [medal, setMedal] = useState<{ readonly id: string; readonly url: string | null } | null>(null);
  const [exportState, setExportState] = useState<ExportState>({ kind: "idle" });
  const stage = achievementBadgeStage(item);
  useEffect(() => {
    let alive = true;
    const url = achievementBadgeUrl(id, stage);
    (url ? imageDataUrl(url) : Promise.resolve(null)).then(
      (value) => { if (alive) setMedal({ id, url: value }); },
      () => { if (alive) setMedal({ id, url: null }); },
    );
    return () => { alive = false; };
  }, [id, stage]);
  useEffect(() => {
    if (exportState.kind === "idle" || exportState.kind === "working" || exportState.kind === "error") return undefined;
    const timeout = window.setTimeout(() => setExportState({ kind: "idle" }), 3_400);
    return () => window.clearTimeout(timeout);
  }, [exportState]);

  const name = achievementName(item, t);
  const ready = medal !== null && medal.id === id;
  const nextSvg = useMemo(() => {
    if (!ready) return null;
    const rarity = shownRarity(item);
    return renderAchievementShareSvg({
      name,
      condition: achievementCondition(item, t),
      rarity: rarity ? { figure: formatRarityPercent(rarity.percent, effectiveLanguage) + "%", caption: t("achievements.c15.share.rarity"), notable: rarity.percent < RARE_BELOW_PERCENT } : null,
      medalDataUrl: medal?.url ?? null,
      tint: mutedBadgeHex(id),
      theme,
      format,
      language: effectiveLanguage,
    });
  }, [effectiveLanguage, format, id, item, medal, name, ready, t, theme]);
  // The last image drawn stays on the stage while the next is prepared.
  const lastSvg = useRef<string | null>(null);
  if (nextSvg) lastSvg.current = nextSvg;
  const svg = nextSvg;
  const previewSvg = nextSvg ?? lastSvg.current;

  const { width, height } = ACHIEVEMENT_SHARE_SIZES[format];
  const working = exportState.kind === "working";
  const disabled = !svg || working;
  const several = items.length > 1;
  const select = (next: number) => {
    if (working || !several) return;
    setIndex((next + items.length) % items.length);
    setExportState({ kind: "idle" });
  };
  const settle = (state: ExportState) => {
    setExportState(state);
    if (state.kind === "copied" || state.kind === "saved" || state.kind === "shared") onShared?.();
  };
  // The copy starts inside the click: WebKit takes the image only as a promise made in the gesture.
  const copy = () => {
    if (disabled) return;
    setExportState({ kind: "working", action: "copy" });
    copyShareCardPng(svg, width, height)
      .then(() => settle({ kind: "copied" }))
      .catch((error: unknown) => settle({ kind: "error", ...describeActionError(error, t("share.copyError")) }));
  };
  const save = () => {
    if (disabled) return;
    setExportState({ kind: "working", action: "save" });
    saveShareCardWithDialog(svg, width, height, "drifty-" + id + ".png")
      .then((result) => settle(result.cancelled ? { kind: "idle" } : { kind: "saved" }))
      .catch((error: unknown) => settle({ kind: "error", ...describeActionError(error, t("share.saveError")) }));
  };
  const post = (destination: ShareCardDestination) => {
    if (disabled) return;
    setExportState({ kind: "working", action: destination });
    copyShareCardPng(svg, width, height)
      .then(() => openShareComposer(buildShareComposerUrl(destination, t("achievements.c15.share.caption", { name }), hostPlatform)))
      .then(() => settle({ kind: "shared", destination }))
      .catch((error: unknown) => settle({ kind: "error", ...describeActionError(error, t("share.postError")) }));
  };
  const busy = (action: string) => exportState.kind === "working" && exportState.action === action;

  return (
    <>
      <section
        className="auth-modal share-card-modal c15-share"
        role="dialog"
        aria-modal="true"
        aria-label={t("achievements.c15.share.title")}
        lang={effectiveLanguage}
        onClick={(event) => event.stopPropagation()}
      >
        <ModalCloseButton label={t("share.close")} onClick={onClose} />
        <div className="share-card-modal__body">
          <div className={"share-card-stage share-card-stage--" + theme + " c15-share__stage"} data-format={format}>
            {several ? (
              <button type="button" className="share-card-stage__arrow share-card-stage__arrow--previous" aria-label={t("share.previous")} disabled={working} onClick={() => select(index - 1)}>
                <ChevronIcon direction="previous" />
              </button>
            ) : null}
            {previewSvg ? <img className="share-card-stage__preview c15-share__preview" src={shareCardSvgDataUrl(previewSvg)} alt={t("achievements.c15.share.alt", { name })} draggable={false} /> : null}
            {several ? (
              <button type="button" className="share-card-stage__arrow share-card-stage__arrow--next" aria-label={t("share.next")} disabled={working} onClick={() => select(index + 1)}>
                <ChevronIcon direction="next" />
              </button>
            ) : null}
          </div>
          {several ? (
            <div className="share-card-gallery-meta">
              <div className="share-card-gallery-dots" role="radiogroup" aria-label={t("achievements.c15.share.which")}>
                {items.map((entry, position) => (
                  <button key={entry.definition.id} type="button" role="radio" aria-checked={position === index} className={position === index ? "is-active" : ""} aria-label={achievementName(entry, t)} disabled={working} onClick={() => select(position)} />
                ))}
              </div>
            </div>
          ) : null}
          <div className="share-card-options" aria-label={t("share.optionsAria")}>
            <div className="share-card-destinations">
              <div className="share-card-destinations__grid">
                <button type="button" className="share-card-destination share-card-destination--copy" disabled={disabled} aria-busy={working} onClick={copy}>
                  <ActionLabel busy={busy("copy")} busyLabel={t("share.copying")}>{t("share.copyImage")}</ActionLabel>
                  <CopyIcon />
                </button>
                <button type="button" className="share-card-destination share-card-destination--icon share-card-destination--save" disabled={disabled} aria-busy={working} aria-label={t("share.savePng")} title={t("share.savePng")} onClick={save}>
                  <ActionLabel busy={busy("save")}><DownloadIcon /></ActionLabel>
                </button>
                <button type="button" className="share-card-destination share-card-destination--icon share-card-destination--x" disabled={disabled} aria-busy={working} aria-label={busy("x") ? t("share.preparingFor", { destination: "X" }) : "X"} title={t("share.openDestination", { destination: "X" })} onClick={() => post("x")}>
                  <ActionLabel busy={busy("x")}><XIcon /></ActionLabel>
                </button>
                <button type="button" className="share-card-destination share-card-destination--icon share-card-destination--linkedin" disabled={disabled} aria-busy={working} aria-label={busy("linkedin") ? t("share.preparingFor", { destination: "LinkedIn" }) : "LinkedIn"} title={t("share.openDestination", { destination: "LinkedIn" })} onClick={() => post("linkedin")}>
                  <ActionLabel busy={busy("linkedin")}><LinkedInIcon /></ActionLabel>
                </button>
              </div>
            </div>
            {exportState.kind === "error" ? <p className="share-card-outcome" role="alert" title={exportState.detail ?? undefined}>{exportState.message}</p> : null}
          </div>
        </div>
      </section>
      <ShareCardToast state={exportState} hostPlatform={hostPlatform} />
    </>
  );
}

