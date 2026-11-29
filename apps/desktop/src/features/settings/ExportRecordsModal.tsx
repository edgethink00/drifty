import { useRef, useState } from "react";
import { shiftIsoDate, type ActivityCategory } from "@drifty/domain";

import { ActionLabel } from "../../components/ActionLabel";
import { KeyHint } from "../../components/KeyHint";
import { ModalCloseButton } from "../../components/ModalCloseButton";
import { trackerClient } from "../../lib/api/trackerClient";
import { revealSavedExport, saveRecordsExport } from "../../lib/api/recordsExportClient";
import { localDateKey } from "../../lib/formatting";
import { useAnchoredDialog } from "../../lib/useAnchoredDialog";
import { useModalDismiss } from "../../lib/useModalDismiss";
import { useModalSubmitShortcut } from "../../lib/useModalSubmitShortcut";
import { useOverlayDismiss } from "../../lib/useOverlayDismiss";
import { localizedCategoryLabel } from "../localization/activityTranslations";
import { useLocalization } from "../localization/LocalizationContext";
import { isWindowsHost } from "../onboarding/cliInstall";
import { buildRemoteDeviceLabels } from "../device-sync/deviceTimelineLabels";
import { SettingsSelect } from "./SettingsSelect";
import type { SettingsSelectOption } from "./SettingsSelect";
import {
  collectExportSegments,
  exportRows,
  recordsExportFileName,
  recordsToCsv,
  recordsToJson,
  type RecordsExportFormat,
  type RecordsExportRange,
} from "./recordsExport";
import "./DeleteHistoryModal.css";
import "./ExportRecordsModal.css";

type RangePreset = "today" | "last7" | "last30" | "all" | "custom";

type ExportResult = { readonly count: number; readonly fileName: string; readonly savedPath: string | null };

function exportRange(preset: RangePreset, customStart: string, customEnd: string, today: string): RecordsExportRange | null {
  switch (preset) {
    case "today": return { start: today, end: today };
    case "last7": return { start: shiftIsoDate(today, -6), end: today };
    case "last30": return { start: shiftIsoDate(today, -29), end: today };
    case "all": return {};
    case "custom": return customStart && customEnd && customStart <= customEnd ? { start: customStart, end: customEnd } : null;
  }
}

/** Settings › Privacy & Data › Export your records: a period of activity as a CSV or JSON file in Downloads. */
type ExportRecordsModalProps = {
  readonly onClose: () => void;
  /** Names of the user's other synced computers, keyed by device id. */
  readonly deviceLabelById?: ReadonlyMap<string, string>;
};

const NO_DEVICE_LABELS: ReadonlyMap<string, string> = new Map();

export function ExportRecordsModal({ onClose, deviceLabelById = NO_DEVICE_LABELS }: ExportRecordsModalProps) {
  const { t } = useLocalization();
  const rangeOptions: readonly SettingsSelectOption<RangePreset>[] = [
    { value: "today", label: t("settings.deleteHistory.today") },
    { value: "last7", label: t("settings.deleteHistory.last7") },
    { value: "last30", label: t("settings.deleteHistory.last30") },
    { value: "all", label: t("settings.deleteHistory.all") },
    { value: "custom", label: t("settings.deleteHistory.custom") },
  ];
  const [preset, setPreset] = useState<RangePreset>("last30");
  const [format, setFormat] = useState<RecordsExportFormat>("csv");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [exporting, setExporting] = useState(false);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLElement | null>(null);
  const today = localDateKey(new Date());
  const range = exportRange(preset, customStart, customEnd, today);
  const dateOrderInvalid = Boolean(customStart && customEnd && customStart > customEnd);
  const canExport = Boolean(range) && !exporting;

  useModalDismiss(onClose, { disabled: exporting });
  const overlayDismiss = useOverlayDismiss(onClose, { disabled: exporting });
  useAnchoredDialog(dialogRef);

  const handleExport = async () => {
    if (!range || !canExport) return;
    setExporting(true);
    setError(null);
    setResult(null);
    try {
      const segments = await collectExportSegments(range, today, (query) => trackerClient.getTimelinePage(query));
      if (segments.length === 0) {
        setError(t("settings.exportRecords.empty"));
        return;
      }
      const remoteLabels = buildRemoteDeviceLabels(deviceLabelById, null, [segments], (number) => t("dashboard.syncedDevice", { number }));
      const rows = exportRows(
        segments,
        (category) => localizedCategoryLabel(category as ActivityCategory, t),
        (deviceId) => (deviceId ? remoteLabels.get(deviceId) ?? deviceId : t("dashboard.thisMac")),
      );
      const fileName = recordsExportFileName(range, today, format);
      const contents = format === "csv"
        // A byte-order mark lets spreadsheet apps read Korean and other non-Latin titles.
        ? "\uFEFF" + recordsToCsv(rows)
        : recordsToJson(rows, { start: range.start ?? localDateKey(new Date(segments[0].startedAt)), end: range.end ?? today }, new Date().toISOString());
      const savedPath = await saveRecordsExport(fileName, contents);
      const savedName = savedPath ? savedPath.split(/[\\/]/).pop() ?? fileName : fileName;
      setResult({ count: rows.length, fileName: savedName, savedPath });
    } catch (exportError) {
      console.warn("records export failed", exportError);
      setError(t("settings.exportRecords.failed"));
    } finally {
      setExporting(false);
    }
  };

  useModalSubmitShortcut(dialogRef, "modEnter", () => void handleExport(), { disabled: !canExport || Boolean(result) });

  return (
    <div className="auth-modal__overlay" {...overlayDismiss}>
      <section
        ref={dialogRef}
        aria-labelledby="export-records-modal-title"
        aria-modal="true"
        aria-busy={exporting}
        className="auth-modal modal-shell delete-history-modal export-records-modal"
        data-modal-variant="compact"
        role="dialog"
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <ModalCloseButton disabled={exporting} label={t("settings.deleteHistory.cancel")} onClick={onClose} />
        <div className="modal-head">
          <div className="modal-head__copy">
            <h2 id="export-records-modal-title">{t("settings.exportRecords.title")}</h2>
            <p>{t("settings.exportRecords.description")}</p>
          </div>
        </div>

        {result ? (
          <>
            <p className="auth-modal__success" role="status">
              {t("settings.exportRecords.saved", { count: result.count.toLocaleString(), file: result.fileName })}
            </p>
            <div className="modal-foot">
              <span className="modal-foot__note" />
              {result.savedPath ? (
                <button className="modal-btn modal-btn--ghost" type="button" onClick={() => void revealSavedExport(result.savedPath as string).catch(() => undefined)}>
                  {isWindowsHost() ? t("settings.privacy.dataFolderRevealWindows") : t("settings.privacy.dataFolderReveal")}
                </button>
              ) : null}
              <button className="modal-btn modal-btn--primary" type="button" onClick={onClose}>
                {t("settings.deleteHistory.close")}
                <KeyHint shortcut="escape" />
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="modal-range-row">
              <span className="modal-range-row__label">{t("settings.deleteHistory.range")}</span>
              <SettingsSelect
                ariaLabel={t("settings.exportRecords.rangeAria")}
                className="modal-range-row__select"
                options={rangeOptions}
                value={preset}
                onChange={setPreset}
                disabled={exporting}
              />
            </div>
            {preset === "custom" ? (
              <div className="delete-history-modal__custom-range">
                <label>
                  <span>{t("settings.deleteHistory.from")}</span>
                  <input disabled={exporting} aria-invalid={dateOrderInvalid} max={today} type="date" value={customStart} onChange={(event) => setCustomStart(event.target.value)} />
                </label>
                <label>
                  <span>{t("settings.deleteHistory.to")}</span>
                  <input disabled={exporting} aria-invalid={dateOrderInvalid} max={today} type="date" value={customEnd} onChange={(event) => setCustomEnd(event.target.value)} />
                </label>
                <p className={`delete-history-modal__date-hint${dateOrderInvalid ? " is-invalid" : ""}`} role={dateOrderInvalid ? "alert" : undefined}>
                  {dateOrderInvalid ? t("settings.deleteHistory.dateOrderError") : !range ? t("settings.deleteHistory.chooseDates") : "\u00a0"}
                </p>
              </div>
            ) : null}
            <div className="modal-range-row export-records-modal__format">
              <span className="modal-range-row__label" id="export-records-format-label">{t("settings.exportRecords.format")}</span>
              <div className="seg export-records-modal__formats" role="group" aria-labelledby="export-records-format-label">
                {(["csv", "json"] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={format === value}
                    className={format === value ? "on" : undefined}
                    disabled={exporting}
                    onClick={() => setFormat(value)}
                  >
                    {t(value === "csv" ? "settings.exportRecords.csv" : "settings.exportRecords.json")}
                  </button>
                ))}
              </div>
            </div>
            <div className="modal-foot">
              {error ? (
                <p className="modal-foot__note modal-foot__note--error" role="alert">{error}</p>
              ) : (
                <span className="modal-foot__note">{t("settings.exportRecords.note")}</span>
              )}
              <button className="modal-btn modal-btn--ghost" disabled={exporting} type="button" onClick={onClose}>
                {t("settings.deleteHistory.cancel")}
                <KeyHint shortcut="escape" />
              </button>
              <button aria-busy={exporting} className="modal-btn modal-btn--primary" disabled={!canExport} type="button" onClick={() => void handleExport()}>
                <ActionLabel busy={exporting} busyLabel={t("settings.exportRecords.exporting")}>
                  {t("settings.exportRecords.export")}
                </ActionLabel>
                <KeyHint shortcut="modEnter" />
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

