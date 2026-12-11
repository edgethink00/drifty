import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ActionLabel } from "../../components/ActionLabel";
import { KeyHint } from "../../components/KeyHint";
import type { DescribedActionError } from "../../lib/actionErrors";
import { trackerClient } from "../../lib/api/trackerClient";
import { useAnchoredDialog } from "../../lib/useAnchoredDialog";
import { useModalDismiss } from "../../lib/useModalDismiss";
import { useOverlayDismiss } from "../../lib/useOverlayDismiss";
import { useLocalization } from "../localization/LocalizationContext";
import { useScreenRecordingUsed } from "../screen-context/screenRecordingSignals";
import type { ClassificationSourceExclusion } from "./classificationSourceActions";

export type ClassificationSourceDeleteChoice = {
  /** Delete every record of the site or app, not only the ones on screen. */
  readonly allTime: boolean;
  /** Also keep the site or app out of history from now on. */
  readonly exclude: boolean;
};

type ClassificationSourceDeleteDialogProps = {
  readonly sourceLabel: string;
  readonly icon: ReactNode;
  /** The day or week on screen, as the date navigator names it. */
  readonly rangeLabel: string;
  readonly recordCount: number;
  /** Records on screen synced from another device, which only that device deletes. */
  readonly syncedCount: number;
  readonly durationLabel: string;
  /** Null for a source that cannot be kept out of history (a browser without a site). */
  readonly exclusion: ClassificationSourceExclusion | null;
  readonly deleting: boolean;
  readonly error: DescribedActionError | null;
  readonly onCancel: () => void;
  readonly onConfirm: (choice: ClassificationSourceDeleteChoice) => void;
};

/**
 * Deleting a source from Classification removes the records on screen: this
 * day's or week's, in this category. Reaching further is opt-in: every record
 * of the site or app when it has more than those, and "don't record" from now
 * on, the same rule History and Settings save.
 */
export function ClassificationSourceDeleteDialog({
  sourceLabel,
  icon,
  rangeLabel,
  recordCount,
  syncedCount,
  durationLabel,
  exclusion,
  deleting,
  error,
  onCancel,
  onConfirm,
}: ClassificationSourceDeleteDialogProps) {
  const { t } = useLocalization();
  const screenRecordingUsed = useScreenRecordingUsed();
  const panelRef = useRef<HTMLElement>(null);
  const titleId = useId();
  const detailId = useId();
  const [allTime, setAllTime] = useState(false);
  const [exclude, setExclude] = useState(false);
  // Every record of the site or app, on any day; null until the tracker answers.
  const [allCount, setAllCount] = useState<number | null>(null);
  useModalDismiss(onCancel, { disabled: deleting });
  const overlayDismiss = useOverlayDismiss(onCancel, { disabled: deleting });
  useAnchoredDialog(panelRef);

  useEffect(() => {
    if (!exclusion) return undefined;
    let current = true;
    Promise.resolve().then(() => trackerClient.getExcludedAppHistoryCount(exclusion.historyQuery)).then(
      ({ count }) => {
        if (current) setAllCount(count);
      },
      () => {
        // Without a count the wider deletion is not offered; the records on screen still are.
      },
    );
    return () => {
      current = false;
    };
  }, [exclusion]);

  const offersAllTime = exclusion !== null && allCount !== null && allCount > recordCount;
  const deletingAll = offersAllTime && allTime;
  const count = deletingAll ? allCount ?? recordCount : recordCount;
  const name = exclusion?.target.name ?? sourceLabel;
  const nothingToDelete = count === 0;
  const confirmLabel = nothingToDelete
    ? t("common.delete")
    : t(count === 1 ? "classification.sourceDelete.confirmOne" : "classification.sourceDelete.confirm", { count });
  const allConfirmLabel = t("classification.sourceDelete.confirm", { count: allCount ?? recordCount });

  return (
    <div className="auth-modal__overlay" {...overlayDismiss}>
      <section
        ref={panelRef}
        className="auth-modal modal-shell classification-source-delete"
        data-modal-variant="compact"
        role="dialog"
        aria-modal="true"
        aria-busy={deleting}
        aria-labelledby={titleId}
        aria-describedby={detailId}
        data-modal-initial-selector="[data-source-delete-cancel]"
      >
        <div className="auth-modal__header">
          <h2 id={titleId}>{t("classification.sourceDelete.title", { name: sourceLabel })}</h2>
          <div className="classification-source-delete__target">
            <span className="classification-source-delete__icon" aria-hidden="true">{icon}</span>
            <span className="classification-source-delete__name">
              <strong>{sourceLabel}</strong>
              <span>{t("classification.sourceDelete.summary", {
                range: rangeLabel,
                records: t(recordCount === 1 ? "classification.sourceDelete.recordsOne" : "classification.sourceDelete.records", { count: recordCount }),
                duration: durationLabel,
              })}</span>
            </span>
          </div>
          {/* A failure takes the explanation's place in one grid cell, so the
              buttons below stay where they are. */}
          <div className={`classification-source-delete__detail${error ? " has-error" : ""}`}>
            <p id={detailId}>{t("classification.sourceDelete.detail")}{screenRecordingUsed ? ` ${t("screenContext.activityDeleteHint")}` : ""}</p>
            {error ? (
              <p className="classification-source-delete__error" role="alert" title={error.detail ?? undefined}>
                {error.message}
                {error.detail ? <span className="sr-only"> {error.detail}</span> : null}
              </p>
            ) : null}
          </div>
          {syncedCount > 0 ? (
            <p className="classification-source-delete__synced" role="note">
              {t(syncedCount === 1 ? "classification.sourceDelete.syncedOne" : "classification.sourceDelete.synced", { count: syncedCount })}
            </p>
          ) : null}
        </div>
        {offersAllTime || exclusion ? (
          <div className="classification-source-delete__choices">
            {offersAllTime ? (
              <label className="classification-source-delete__choice">
                <input type="checkbox" checked={allTime} disabled={deleting} onChange={(event) => setAllTime(event.currentTarget.checked)} />
                <span>
                  {t("classification.sourceDelete.allTime", { name, count: allCount ?? 0 })}
                  <span className="classification-source-delete__hint">{t("classification.sourceDelete.allTimeHint")}</span>
                </span>
              </label>
            ) : null}
            {exclusion ? (
              <label className="classification-source-delete__choice" data-tone="neutral">
                <input type="checkbox" checked={exclude} disabled={deleting} onChange={(event) => setExclude(event.currentTarget.checked)} />
                <span>
                  {t("classification.sourceDelete.exclude", { name })}
                  <span className="classification-source-delete__hint">{t("classification.sourceDelete.excludeHint")}</span>
                </span>
              </label>
            ) : null}
          </div>
        ) : null}
        {deleting ? <span className="action-status" role="status">{t("common.deleting")}</span> : null}
        <div className="classification-source-delete__actions">
          <button type="button" className="modal-btn modal-btn--ghost" data-source-delete-cancel disabled={deleting} onClick={onCancel}>
            {t("common.cancel")}
            <KeyHint shortcut="escape" />
          </button>
          <button
            type="button"
            className="modal-btn modal-btn--danger"
            disabled={deleting || nothingToDelete}
            aria-busy={deleting}
            onClick={() => onConfirm({ allTime: deletingAll, exclude: exclusion !== null && exclude })}
          >
            <ActionLabel busy={deleting} busyLabel={t("common.deleting")} reserve={offersAllTime ? [allConfirmLabel] : []}>{confirmLabel}</ActionLabel>
          </button>
        </div>
      </section>
    </div>
  );
}
