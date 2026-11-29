import { useRef } from "react";
import { KeyHint } from "../../components/KeyHint";

import { useModalDismiss } from "../../lib/useModalDismiss";
import { useModalFocusTrap } from "../../lib/useModalFocusTrap";
import { useLocalization } from "../localization/LocalizationContext";

type DeviceSyncPurgeConfirmationProps = {
  readonly onCancel: () => void;
  readonly onConfirm: () => void | Promise<void>;
};

const TITLE_ID = "device-sync-purge-title";
const DESCRIPTION_ID = "device-sync-purge-description";

export function DeviceSyncPurgeConfirmation({
  onCancel,
  onConfirm,
}: DeviceSyncPurgeConfirmationProps): JSX.Element {
  const { t } = useLocalization();
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalDismiss(onCancel);
  useModalFocusTrap(dialogRef, { initialFocusSelector: "[data-device-sync-purge-cancel]" });

  return (
    <div
      ref={dialogRef}
      className="history-confirm"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={TITLE_ID}
      aria-describedby={DESCRIPTION_ID}
      tabIndex={-1}
    >
      <div className="history-confirm__panel modal-shell" data-modal-variant="compact">
        <h2 id={TITLE_ID}>{t("settings.account.purgeConfirmTitle")}</h2>
        <p id={DESCRIPTION_ID}>{t("settings.account.purgeConfirmBody")}</p>
        <div className="history-confirm__actions">
          <button
            type="button"
            className="modal-btn modal-btn--ghost"
            data-device-sync-purge-cancel
            onClick={onCancel}
          >
            {t("common.cancel")}
            <KeyHint shortcut="escape" />
          </button>
          <button
            type="button"
            className="modal-btn modal-btn--danger"
            onClick={() => void onConfirm()}
          >
            {t("settings.account.purgeConfirmAction")}
          </button>
        </div>
      </div>
    </div>
  );
}
