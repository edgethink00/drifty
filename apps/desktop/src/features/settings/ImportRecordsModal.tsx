import { useEffect, useRef, useState } from "react";
import type { ActivityImportBatch, ActivityImportPreview, ActivityImportProvider } from "@drifty/domain";

import { ActionLabel } from "../../components/ActionLabel";
import { ModalCloseButton } from "../../components/ModalCloseButton";
import { requestActivityImport } from "../../lib/api/activityImportClient";
import { formatLocalizedDuration, localeForDisplayLanguage } from "../../lib/formatting";
import { useAnchoredDialog } from "../../lib/useAnchoredDialog";
import { useModalDismiss } from "../../lib/useModalDismiss";
import { useOverlayDismiss } from "../../lib/useOverlayDismiss";
import { useLocalization } from "../localization/LocalizationContext";
import type { TranslationKey } from "../localization/translations";
import { SettingsSelect } from "./SettingsSelect";
import "./DeleteHistoryModal.css";
import "./ImportRecordsModal.css";

const PROVIDERS = [
  { value: "rize", label: "Rize" },
  { value: "activitywatch", label: "ActivityWatch" },
  { value: "timing", label: "Timing" },
  { value: "manictime", label: "ManicTime" },
  { value: "rescuetime", label: "RescueTime" },
  { value: "drifty", label: "Drifty" },
] as const;

const ERRORS = {
  activitywatch_missing_afk: "settings.importRecords.missingAfk",
  timezone_required: "settings.importRecords.timezoneRequired",
  invalid_timezone: "settings.importRecords.invalidTimezone",
  wrong_format: "settings.importRecords.wrongFormat",
  malformed_file: "settings.importRecords.malformed",
  empty_file: "settings.importRecords.empty",
  too_large: "settings.importRecords.tooLarge",
  preview_changed: "settings.importRecords.changed",
} as const satisfies Record<string, TranslationKey>;

function errorCode(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return (Object.keys(ERRORS) as (keyof typeof ERRORS)[]).find((code) => message.endsWith(code));
}

type RecordSource = {
  readonly provider: ActivityImportProvider;
  readonly contents: string;
  readonly timezone?: string;
};

type ImportRecordsModalProps = {
  readonly onClose: () => void;
  readonly onChanged?: () => void;
  readonly onOpenDate?: (timestamp: string) => void;
};

export function ImportRecordsModal({ onClose, onChanged, onOpenDate }: ImportRecordsModalProps) {
  const { t, effectiveLanguage } = useLocalization();
  const [provider, setProvider] = useState<ActivityImportProvider>("rize");
  const [file, setFile] = useState<File | null>(null);
  const [timezone, setTimezone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [needsTimezone, setNeedsTimezone] = useState(false);
  const [checkedFile, setCheckedFile] = useState<{ source: RecordSource; preview: ActivityImportPreview } | null>(null);
  const [imported, setImported] = useState<ActivityImportPreview | null>(null);
  const [batches, setBatches] = useState<readonly ActivityImportBatch[]>([]);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [report, setReport] = useState<{ id: string; apps: readonly { app: string; seconds: number }[] } | null>(null);
  const [busy, setBusy] = useState<"preview" | "apply" | "remove" | "report" | null>(null);
  const mutationRef = useRef(false);
  const [notice, setNotice] = useState<TranslationKey | null>(null);
  const [error, setError] = useState<TranslationKey | null>(null);
  const dialogRef = useRef<HTMLElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const locale = localeForDisplayLanguage(effectiveLanguage);
  const formatter = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });

  useAnchoredDialog(dialogRef);
  useModalDismiss(onClose, { disabled: busy !== null });
  const overlayDismiss = useOverlayDismiss(onClose, { disabled: busy !== null });

  useEffect(() => {
    let disposed = false;
    void requestActivityImport({ action: "list" }).then((result) => {
      if (!disposed && "batches" in result) setBatches(result.batches);
    }).catch(() => undefined);
    return () => { disposed = true; };
  }, []);

  async function refreshBatches() {
    const result = await requestActivityImport({ action: "list" });
    if ("batches" in result) setBatches(result.batches);
  }

  function showError(cause: unknown) {
    const code = errorCode(cause);
    if (code === "timezone_required") setNeedsTimezone(true);
    setError(code ? ERRORS[code] : "settings.importRecords.failed");
  }

  function resetFile(next: File | null) {
    setFile(next);
    setNeedsTimezone(false);
    setCheckedFile(null);
    setImported(null);
    setNotice(null);
    setError(null);
  }

  async function readPreview() {
    if (!file || mutationRef.current) return;
    mutationRef.current = true;
    setBusy("preview");
    setError(null);
    setNotice(null);
    try {
      if (file.size > 32 * 1024 * 1024) throw new Error("too_large");
      const bytes = new Uint8Array(await file.arrayBuffer());
      const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le"
        : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8";
      let contents: string;
      try {
        contents = new TextDecoder(encoding, { fatal: true }).decode(bytes);
      } catch {
        throw new Error("malformed_file");
      }
      const source = { provider, contents, timezone: needsTimezone ? timezone.trim() : undefined };
      const result = await requestActivityImport({ ...source, action: "preview" });
      if ("plan" in result) setCheckedFile({ source, preview: result });
    } catch (cause) {
      showError(cause);
    } finally {
      mutationRef.current = false;
      setBusy(null);
    }
  }

  async function applyPreview() {
    if (!checkedFile?.preview.count || mutationRef.current) return;
    const { source, preview } = checkedFile;
    mutationRef.current = true;
    setBusy("apply");
    setError(null);
    setNotice(null);
    try {
      const result = await requestActivityImport({ ...source, action: "apply", plan: preview.plan });
      if ("plan" in result && result.batchId) {
        setImported(result);
        setCheckedFile(null);
        setFile(null);
        onChanged?.();
        await refreshBatches();
      }
    } catch (cause) {
      if (errorCode(cause) === "preview_changed") setCheckedFile(null);
      showError(cause);
      // A response failure can follow a successful database commit.
      await refreshBatches().catch(() => undefined);
    } finally {
      mutationRef.current = false;
      setBusy(null);
    }
  }

  async function batchAction(action: "remove" | "report", id: string) {
    if (mutationRef.current) return;
    mutationRef.current = true;
    setBusy(action);
    setError(null);
    setNotice(null);
    try {
      const result = await requestActivityImport({ action, batchId: id });
      if ("removed" in result) {
        setConfirmRemove(null);
        if (imported?.batchId === id) setImported(null);
        if (report?.id === id) setReport(null);
        setNotice("settings.importRecords.removed");
        onChanged?.();
        await refreshBatches();
      } else if ("apps" in result) {
        setReport({ id, apps: result.apps });
      }
    } catch (cause) {
      showError(cause);
    } finally {
      mutationRef.current = false;
      setBusy(null);
    }
  }

  function dateRange(start: string, end: string) {
    const first = formatter.format(new Date(start));
    const last = formatter.format(new Date(end));
    return first === last ? first : `${first} – ${last}`;
  }

  function openDate(timestamp: string) {
    onClose();
    onOpenDate?.(timestamp);
  }

  const preview = checkedFile?.preview;
  const amount = (count: number, seconds: number) => t("settings.importRecords.amount", {
    count: count.toLocaleString(locale), time: formatLocalizedDuration(seconds, effectiveLanguage),
  });

  return (
    <div className="auth-modal__overlay" {...overlayDismiss}>
      <section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="import-records-title"
        aria-busy={busy !== null} tabIndex={-1}
        className="auth-modal modal-shell delete-history-modal import-records-modal" data-modal-variant="compact"
        onClick={(event) => event.stopPropagation()}>
        <ModalCloseButton label={t("settings.deleteHistory.close")} onClick={onClose} disabled={busy !== null} />
        <div className="modal-head">
          <div className="modal-head__copy">
            <h2 id="import-records-title">{t("settings.importRecords.title")}</h2>
            <p>{t("settings.importRecords.local")}</p>
          </div>
        </div>
        {!imported && (
          <>
            <div className="modal-range-row">
              <span className="modal-range-row__label">{t("settings.importRecords.source")}</span>
              <SettingsSelect ariaLabel={t("settings.importRecords.source")} options={PROVIDERS}
                value={provider} disabled={busy !== null} onChange={(value) => {
                  setProvider(value);
                  resetFile(null);
                }} />
            </div>
            <p className="import-records__hint">{t(`settings.importRecords.${provider}`)}</p>
          </>
        )}
        <div className="import-records__content">
          {imported ? (
            <div className="import-records__result" role="status">
              <strong>{t("settings.importRecords.complete")}</strong>
              <span>{amount(imported.count, imported.seconds)}{imported.start && imported.end && ` · ${dateRange(imported.start, imported.end)}`}</span>
            </div>
          ) : (
            <>
              <div className="import-records__file">
                <button className="modal-btn modal-btn--ghost" type="button" disabled={busy !== null}
                  onClick={() => inputRef.current?.click()}>{t("settings.importRecords.choose")}</button>
                {file && <span title={file.name}>{file.name}</span>}
                <input hidden ref={inputRef} aria-label={t("settings.importRecords.choose")} type="file"
                  accept={provider === "activitywatch" ? ".json" : provider === "drifty" || provider === "timing" ? ".csv,.json" : ".csv"}
                  onChange={(event) => {
                    const chosen = event.target.files?.[0];
                    if (chosen) resetFile(chosen);
                    event.target.value = "";
                  }} />
              </div>
              {needsTimezone && (
                <label className="import-records__timezone">
                  <span>{t("settings.importRecords.timezone")}</span>
                  <input type="text" spellCheck={false} placeholder="Asia/Seoul" value={timezone} disabled={busy !== null}
                    onChange={(event) => {
                      setTimezone(event.target.value);
                      setCheckedFile(null);
                    }} />
                </label>
              )}
              {preview && (
                <div className="import-records__result" role="status">
                  <strong>{preview.count ? amount(preview.count, preview.seconds) : t("settings.importRecords.nothing")}</strong>
                  {preview.start && preview.end && <span>{dateRange(preview.start, preview.end)}</span>}
                  {(preview.invalid > 0 || preview.overlap > 0 || preview.excluded > 0) && (
                    <ul>
                      {preview.overlap > 0 && <li>{t("settings.importRecords.overlap", { count: preview.overlap.toLocaleString(locale) })}</li>}
                      {preview.excluded > 0 && <li>{t("settings.importRecords.excluded", { count: preview.excluded.toLocaleString(locale) })}</li>}
                      {preview.invalid > 0 && <li>{t("settings.importRecords.invalid", { count: preview.invalid.toLocaleString(locale) })}</li>}
                    </ul>
                  )}
                </div>
              )}
            </>
          )}
          {batches.length > 0 && (
            <div className="import-records__batches">
              <h3>{t("settings.importRecords.past")}</h3>
              <ul>
                {batches.map((batch) => (
                  <li key={batch.id} className="import-records__batch">
                    <div className="import-records__batch-row">
                      <div className="import-records__batch-copy">
                        <strong>{PROVIDERS.find((entry) => entry.value === batch.provider)?.label}</strong>
                        <span>{dateRange(batch.start, batch.end)} · {amount(batch.count, batch.seconds)}</span>
                      </div>
                      {confirmRemove === batch.id ? (
                        <>
                          <button type="button" className="modal-btn modal-btn--ghost" disabled={busy !== null}
                            onClick={() => setConfirmRemove(null)}>{t("settings.deleteHistory.cancel")}</button>
                          <button type="button" className="modal-btn modal-btn--danger" disabled={busy !== null}
                            onClick={() => void batchAction("remove", batch.id)}>{t("settings.importRecords.confirmRemove")}</button>
                        </>
                      ) : (
                        <>
                          {batch.provider === "rescuetime" ? (
                            <button type="button" className="modal-btn modal-btn--ghost" disabled={busy !== null}
                              onClick={() => report?.id === batch.id ? setReport(null) : void batchAction("report", batch.id)}>
                              {t(report?.id === batch.id ? "settings.importRecords.hideSummary" : "settings.importRecords.summary")}
                            </button>
                          ) : onOpenDate && (
                            <button type="button" className="modal-btn modal-btn--ghost" disabled={busy !== null}
                              onClick={() => openDate(batch.start)}>{t("settings.importRecords.openDate")}</button>
                          )}
                          <button type="button" className="modal-btn modal-btn--ghost" disabled={busy !== null}
                            onClick={() => setConfirmRemove(batch.id)}>{t("settings.importRecords.remove")}</button>
                        </>
                      )}
                    </div>
                    {report?.id === batch.id && (
                      <ul className="import-records__report">
                        {report.apps.map((app) => (
                          <li key={app.app}><span>{app.app}</span><span>{formatLocalizedDuration(app.seconds, effectiveLanguage)}</span></li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {error && <p className="auth-modal__error" role="alert">{t(error)}</p>}
          {notice && <p className="auth-modal__success" role="status">{t(notice)}</p>}
        </div>
        <div className="modal-foot">
          <button type="button" className="modal-btn modal-btn--ghost" disabled={busy !== null} onClick={onClose}>
            {t("settings.deleteHistory.close")}
          </button>
          {imported ? (
            <button type="button" className="modal-btn modal-btn--primary" disabled={busy !== null} onClick={() => resetFile(null)}>
              {t("settings.importRecords.another")}
            </button>
          ) : preview ? (
            <button type="button" className="modal-btn modal-btn--primary" disabled={!preview.count || busy !== null}
              onClick={() => void applyPreview()}>
              <ActionLabel busy={busy === "apply"} busyLabel={t("settings.importRecords.applying")}>{t("settings.importRecords.import")}</ActionLabel>
            </button>
          ) : (
            <button type="button" className="modal-btn modal-btn--primary" disabled={!file || busy !== null || (needsTimezone && !timezone.trim())}
              onClick={() => void readPreview()}>
              <ActionLabel busy={busy === "preview"} busyLabel={t("settings.importRecords.reading")}>{t("settings.importRecords.preview")}</ActionLabel>
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
