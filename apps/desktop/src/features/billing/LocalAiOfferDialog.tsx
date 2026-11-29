import { useEffect, useId, useRef, type Dispatch, type SetStateAction } from "react";
import { createPortal } from "react-dom";
import { KeyHint } from "../../components/KeyHint";
import { ModalCloseButton } from "../../components/ModalCloseButton";
import { ModalPresence } from "../../components/ModalPresence";
import { capturePostHogEvent } from "../../lib/analytics/posthogClient";
import { formatLocalizedDuration } from "../../lib/formatting";
import { useAnchoredDialog } from "../../lib/useAnchoredDialog";
import { useModalDismiss } from "../../lib/useModalDismiss";
import { useModalFocusTrap } from "../../lib/useModalFocusTrap";
import { useOverlayDismiss } from "../../lib/useOverlayDismiss";
import { useLocalization } from "../localization/LocalizationContext";
import type { TranslationKey } from "../localization/translations";
import { anyModelInstallable, modelTier, recommendedModelFit } from "../onboarding/localModelSetupAnalytics";
import type { LocalAiSetupState } from "../settings/localAiSetup";
import type { ManagedLocalAiModel, ManagedLocalAiStatus } from "../settings/managedLocalAiClient";
import { managedModelRuntimeMemoryLabel } from "../settings/managedLocalAiMemory";
import { managedModelChoiceTitle } from "../settings/managedModelPresentation";
import { useManagedLocalAiSetup } from "../settings/useManagedLocalAiSetup";
import "./LocalAiOfferDialog.css";

type LocalAiOfferDialogProps = {
  readonly open: boolean;
  /** Today's unclassified time, named in the header when there is some. */
  readonly unclassifiedSeconds: number | null;
  readonly onLocalAiSetupChange: Dispatch<SetStateAction<LocalAiSetupState>>;
  /** Opens AI settings with the full model list. */
  readonly onSeeAllModels: () => void;
  readonly onDismiss: () => void;
};

const POINTS: readonly TranslationKey[] = [
  "localAiOffer.point.onDevice",
  "localAiOffer.point.free",
  "localAiOffer.point.resources",
];

/**
 * After a Pro trial ends, the free way to keep classifying: the one model that
 * suits this computer, what it costs to get, and a single download action.
 * Starting the download switches classification to Local AI right away, so the
 * trial-end follow-up stops and the sidebar shows the progress.
 */
export function LocalAiOfferDialog({ open, ...props }: LocalAiOfferDialogProps) {
  return createPortal(
    <ModalPresence explicitTabNavigation>
      {open ? <OfferDialog {...props} /> : null}
    </ModalPresence>,
    document.body,
  );
}

/** An installed model that runs here comes first; otherwise the catalog's pick for this computer. */
function chooseModel(catalog: readonly ManagedLocalAiModel[], status: ManagedLocalAiStatus | null) {
  const installed = catalog.find((model) => model.fit !== "insufficient"
    && status?.installedModels.some((item) => item.id === model.id));
  if (installed) return { model: installed, installed: true };
  const recommended = catalog.find((model) => model.recommended && model.fit !== "insufficient");
  return recommended ? { model: recommended, installed: false } : null;
}

function OfferDialog({ unclassifiedSeconds, onLocalAiSetupChange, onSeeAllModels, onDismiss }: Omit<LocalAiOfferDialogProps, "open">) {
  const { t, effectiveLanguage } = useLocalization();
  const id = useId();
  const dialogRef = useRef<HTMLElement>(null);
  const managedLocalAi = useManagedLocalAiSetup(true, onLocalAiSetupChange, true);
  const { catalog, status } = managedLocalAi;
  // The catalog only knows this computer's memory once the first status read returns.
  const checking = status === null;
  const choice = checking ? null : chooseModel(catalog, status);
  const busy = status?.state === "installing" || status?.state === "starting";
  useModalDismiss(onDismiss);
  useModalFocusTrap(dialogRef, { initialFocusSelector: ".modal-x" });
  useAnchoredDialog(dialogRef);
  const overlayDismiss = useOverlayDismiss(onDismiss);

  const viewedRef = useRef(false);
  useEffect(() => {
    if (checking || viewedRef.current) return;
    viewedRef.current = true;
    capturePostHogEvent("local_model_setup", {
      phase: "viewed",
      entry: "trial_end",
      any_installable: anyModelInstallable(catalog),
      recommended_fit: recommendedModelFit(catalog),
    });
  }, [catalog, checking]);

  const start = () => {
    if (!choice) return;
    if (choice.installed) {
      void managedLocalAi.startModel(choice.model.id);
    } else {
      capturePostHogEvent("local_model_setup", {
        phase: "download_started",
        entry: "trial_end",
        any_installable: anyModelInstallable(catalog),
        recommended_fit: recommendedModelFit(catalog),
        model_tier: modelTier(catalog, choice.model.id),
      });
      void managedLocalAi.installModel(choice.model.id);
    }
    onDismiss();
  };

  const fact = unclassifiedSeconds !== null && unclassifiedSeconds > 0
    ? t("localAiOffer.factToday", { duration: formatLocalizedDuration(unclassifiedSeconds, effectiveLanguage) })
    : t("localAiOffer.fact");
  const unavailable = !checking && choice === null;
  const memory = choice ? managedModelRuntimeMemoryLabel(choice.model, null) : null;

  return (
    <div className="local-ai-offer" {...overlayDismiss}>
      <section
        ref={dialogRef}
        className="local-ai-offer__panel modal-shell"
        data-modal-variant="workspace"
        role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} aria-describedby={`${id}-fact`}
        tabIndex={-1}
      >
        <ModalCloseButton label={t("localAiOffer.dismiss")} onClick={onDismiss} />
        <header className="modal-head">
          <div className="modal-head__copy">
            <h2 id={`${id}-title`}>{t("localAiOffer.title")}</h2>
            <p id={`${id}-fact`}>{unavailable ? t("localAiOffer.unavailable") : fact}</p>
          </div>
        </header>
        {unavailable ? null : (
          <div className="local-ai-offer__model" aria-busy={checking}>
            {choice ? (
              <>
                <div className="local-ai-offer__model-head">
                  <strong>{choice.model.label}</strong>
                  <span className="local-ai-offer__tier">{managedModelChoiceTitle(choice.model, t)}</span>
                  {choice.model.recommended && choice.model.fit === "good" ? (
                    <span className="local-ai-offer__badge">{t("localAiOffer.recommended")}</span>
                  ) : null}
                </div>
                <p className="local-ai-offer__model-facts">
                  {[
                    choice.installed ? t("localAiOffer.installed") : t("ai.resources.downloadSize", { size: choice.model.downloadSize }),
                    memory ? t("ai.resources.estimatedMemory", { memory }) : null,
                  ].filter(Boolean).join(" · ")}
                </p>
              </>
            ) : (
              <p className="local-ai-offer__checking" role="status">{t("localAiOffer.checking")}</p>
            )}
            <button type="button" className="local-ai-offer__more" onClick={onSeeAllModels}>
              {t("localAiOffer.otherModels")}
            </button>
          </div>
        )}
        {unavailable ? null : (
          <ul className="local-ai-offer__points" aria-label={t("localAiOffer.pointsAria")}>
            {POINTS.map((key) => (
              <li key={key}>
                <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M3.2 8.4 6.4 11.4 12.8 4.6" /></svg>
                <span>{t(key)}</span>
              </li>
            ))}
          </ul>
        )}
        <footer className="modal-foot local-ai-offer__foot">
          <p className="modal-foot__note">{unavailable ? "" : t("localAiOffer.footNote")}</p>
          <button type="button" className="modal-btn modal-btn--ghost" onClick={onDismiss}>
            {t("billing.proSheet.later")}<KeyHint shortcut="escape" />
          </button>
          {unavailable ? (
            <button type="button" className="modal-btn modal-btn--primary" onClick={onSeeAllModels}>
              {t("sidebar.cta.ai.action")}
            </button>
          ) : (
            <button type="button" className="modal-btn modal-btn--primary" disabled={!choice || busy} onClick={start}>
              {busy ? t("settings.ai.downloading") : choice?.installed ? t("localAiOffer.useInstalled") : t("localAiOffer.download")}
            </button>
          )}
        </footer>
      </section>
    </div>
  );
}
