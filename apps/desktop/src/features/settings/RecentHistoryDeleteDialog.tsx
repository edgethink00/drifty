import { useEffect, useRef, useState } from "react";
import { ActionLabel } from "../../components/ActionLabel";
import { KeyHint } from "../../components/KeyHint";
import { ModalCloseButton } from "../../components/ModalCloseButton";
import { useAnchoredDialog } from "../../lib/useAnchoredDialog";
import { useModalDismiss } from "../../lib/useModalDismiss";
import { useOverlayDismiss } from "../../lib/useOverlayDismiss";
import { useLocalization } from "../localization/LocalizationContext";
import { supplementalText } from "../localization/supplementalCopy";
import { formatRecentHistoryWindow, type RecentHistoryWindow } from "./recentHistoryWindow";
import "./DeleteHistoryModal.css";

type Props = {
  window: RecentHistoryWindow;
  scope: "local" | "synced" | "unavailable";
  onConfirm: () => Promise<void>;
  onRefresh: () => Promise<void>;
  onClose: () => void;
};

export function RecentHistoryDeleteDialog({ window, scope, onConfirm, onRefresh, onClose }: Props) {
  const { effectiveLanguage: language, t } = useLocalization();
  const copy = (en: string, ko: string, es: string) => language === "ko" ? ko : language === "es" ? es : supplementalText(language, en);
  const [phase, setPhase] = useState<"confirm" | "deleting" | "refreshing" | "deleteUnconfirmed" | "refreshFailed">("confirm");
  const pending = useRef(false);
  const dialog = useRef<HTMLElement>(null);
  const safeAction = useRef<HTMLButtonElement>(null);
  const busy = phase === "deleting" || phase === "refreshing";
  const refreshFailed = phase === "refreshFailed";
  const deleteUnconfirmed = phase === "deleteUnconfirmed";
  useModalDismiss(onClose, { disabled: busy });
  const overlay = useOverlayDismiss(onClose, { disabled: busy });
  useAnchoredDialog(dialog);
  useEffect(() => { if (!busy) safeAction.current?.focus(); }, [busy]);

  async function run(write: boolean) {
    if (pending.current || (write ? phase !== "confirm" || scope === "unavailable" : !refreshFailed)) return;
    pending.current = true;
    try {
      if (write) {
        setPhase("deleting");
        try {
          await onConfirm();
        } catch {
          // The write may have committed before losing its reply. Do not
          // present a second Delete action as automatic failure recovery.
          setPhase("deleteUnconfirmed");
          return;
        }
      }
      setPhase("refreshing");
      try {
        await onRefresh();
      } catch {
        setPhase("refreshFailed");
        return;
      }
      onClose();
    } finally {
      pending.current = false;
    }
  }

  return (
    <div className="auth-modal__overlay" {...overlay}>
      <section ref={dialog} aria-labelledby="recent-history-title" aria-describedby="recent-history-range recent-history-effect"
        aria-modal="true" aria-busy={busy} className="auth-modal modal-shell delete-history-modal" data-modal-variant="compact"
        role="dialog" tabIndex={-1} onClick={(event) => event.stopPropagation()}>
        <ModalCloseButton label={t("settings.deleteHistory.close")} disabled={busy} onClick={onClose} />
        <div className="modal-head">
          <div className="modal-head__copy">
            <h2 id="recent-history-title">{copy("Delete Recent History", "최근 기록 삭제", "Eliminar historial reciente")}</h2>
            <p id="recent-history-range">{formatRecentHistoryWindow(window, language)}</p>
            <p id="recent-history-effect">
              {scope === "synced" && `${copy(
                "This removes the selected time from this device and the cloud. Other devices apply it after syncing.",
                "이 기기와 클라우드에서 선택한 시간대가 삭제됩니다. 다른 기기는 동기화한 뒤 적용됩니다.",
                "Se elimina el intervalo de este dispositivo y de la nube. Los demás dispositivos lo aplicarán al sincronizarse.",
              )} `}
              {t("settings.deleteHistory.note")}
            </p>
          </div>
        </div>
        {scope === "unavailable" && phase === "confirm" && <p className="auth-modal__error" role="status">{copy(
          "Exact deletion is unavailable for this sync setup.",
          "현재 동기화 상태에서는 이 시간대만 삭제할 수 없습니다.",
          "La eliminación exacta no está disponible con esta configuración de sincronización.",
        )}</p>}
        {deleteUnconfirmed && <p className="auth-modal__error" role="alert">{copy(
          "Deletion could not be confirmed. Check your history before trying again.",
          "삭제 결과를 확인하지 못했습니다. 다시 시도하기 전에 기록을 확인하세요.",
          "No se pudo confirmar la eliminación. Revisa el historial antes de volver a intentarlo.",
        )}</p>}
        {refreshFailed && <p className="auth-modal__error" role="alert">{t("settings.deleteHistory.refreshFailed")}</p>}
        <div className="modal-foot">
          <button ref={safeAction} className="modal-btn modal-btn--ghost" type="button" disabled={busy} onClick={onClose}>
            {t(refreshFailed || deleteUnconfirmed ? "settings.deleteHistory.close" : "settings.deleteHistory.cancel")}
            <KeyHint shortcut="escape" />
          </button>
          {(refreshFailed || phase === "refreshing") ? (
            <button className="modal-btn modal-btn--primary" type="button" disabled={busy} onClick={() => void run(false)}>
              <ActionLabel busy={busy} busyLabel={t("settings.deleteHistory.refreshing")}>{t("history.refreshView")}</ActionLabel>
            </button>
          ) : !deleteUnconfirmed && scope !== "unavailable" && (
            <button className="modal-btn modal-btn--danger" type="button" disabled={busy} onClick={() => void run(true)}>
              <ActionLabel busy={busy} busyLabel={t("settings.deleteHistory.deleting")}>{t("settings.deleteHistory.deletePermanently")}</ActionLabel>
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
