import { useCallback, useEffect, useState } from "react";
import type { ActivityImportBatch } from "@drifty/domain";

import { ModalPresence } from "../../components/ModalPresence";
import { requestActivityImport } from "../../lib/api/activityImportClient";
import { formatLocalizedDuration, localeForDisplayLanguage } from "../../lib/formatting";
import { useLocalization } from "../localization/LocalizationContext";
import type { TranslationKey } from "../localization/translations";
import { activityImportDateRange, activityImportErrorMessage, activityImportSource } from "./activityImportSources";
import { ImportRecordsModal } from "./ImportRecordsModal";

type ImportRecordsSettingsRowsProps = {
  readonly onChanged?: () => void;
  readonly onOpenDate?: (timestamp: string) => void;
};

/** Settings › Privacy & Data: the import entry, then one row per import that can still be undone. */
export function ImportRecordsSettingsRows({ onChanged, onOpenDate }: ImportRecordsSettingsRowsProps) {
  const { t, effectiveLanguage } = useLocalization();
  const locale = localeForDisplayLanguage(effectiveLanguage);
  const [open, setOpen] = useState(false);
  const [batches, setBatches] = useState<readonly ActivityImportBatch[]>([]);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [summary, setSummary] = useState<{ readonly id: string; readonly apps: readonly { readonly app: string; readonly seconds: number }[] } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ readonly key: TranslationKey; readonly error: boolean } | null>(null);

  const refresh = useCallback(async () => {
    const result = await requestActivityImport({ action: "list" });
    if ("batches" in result) setBatches(result.batches);
  }, []);

  useEffect(() => {
    void refresh().catch(() => undefined);
  }, [refresh]);

  async function act(batchId: string, work: () => Promise<void>) {
    if (busy) return;
    setBusy(batchId);
    setMessage(null);
    try {
      await work();
    } catch (cause) {
      setMessage({ key: activityImportErrorMessage(cause), error: true });
      await refresh().catch(() => undefined);
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <div data-setting-id="settings.importRecords.title" className="settings-row">
        <div>
          <div className="lbl">{t("settings.importRecords.rowTitle")}</div>
          <div className="desc">{t("settings.importRecords.rowDescription")}</div>
          {message ? (
            <div className={message.error ? "desc imported-records__message is-error" : "desc imported-records__message"} role={message.error ? "alert" : "status"}>
              {t(message.key)}
            </div>
          ) : null}
        </div>
        <div className="ctrl">
          <button className="settings-btn" type="button" onClick={() => setOpen(true)}>
            {t("settings.importRecords.open")}
          </button>
        </div>
      </div>
      {batches.map((batch) => {
        const source = activityImportSource(batch.provider);
        const rowBusy = busy === batch.id;
        return (
          <div key={batch.id} className="settings-row imported-record">
            <div>
              <div className="lbl">{t("settings.importRecords.batchTitle", { source: source.name })}</div>
              <div className="desc">
                {activityImportDateRange(batch.start, batch.end, effectiveLanguage)} · {t("settings.importRecords.amount", {
                  count: batch.count.toLocaleString(locale),
                  time: formatLocalizedDuration(batch.seconds, effectiveLanguage),
                })}
              </div>
            </div>
            <div className="ctrl settings-row__actions imported-record__actions">
              {confirming === batch.id ? (
                <>
                  <button type="button" className="settings-btn" disabled={rowBusy} onClick={() => setConfirming(null)}>
                    {t("settings.deleteHistory.cancel")}
                  </button>
                  <button
                    type="button"
                    className="settings-btn danger"
                    disabled={rowBusy}
                    onClick={() => void act(batch.id, async () => {
                      await requestActivityImport({ action: "remove", batchId: batch.id });
                      setConfirming(null);
                      if (summary?.id === batch.id) setSummary(null);
                      setMessage({ key: "settings.importRecords.removed", error: false });
                      onChanged?.();
                      await refresh();
                    })}
                  >
                    {t("settings.importRecords.confirmRemove", { count: batch.count.toLocaleString(locale) })}
                  </button>
                </>
              ) : (
                <>
                  {source.timeline ? (
                    onOpenDate ? (
                      <button type="button" className="settings-btn" disabled={busy !== null} onClick={() => onOpenDate(batch.start)}>
                        {t("settings.importRecords.openDate")}
                      </button>
                    ) : null
                  ) : (
                    <button
                      type="button"
                      className="settings-btn"
                      aria-expanded={summary?.id === batch.id}
                      disabled={busy !== null}
                      onClick={() => summary?.id === batch.id
                        ? setSummary(null)
                        : void act(batch.id, async () => {
                          const result = await requestActivityImport({ action: "report", batchId: batch.id });
                          if ("apps" in result) setSummary({ id: batch.id, apps: result.apps });
                        })}
                    >
                      {t(summary?.id === batch.id ? "settings.importRecords.hideSummary" : "settings.importRecords.summary")}
                    </button>
                  )}
                  <button type="button" className="settings-btn danger settings-btn--danger-entry" disabled={busy !== null} onClick={() => setConfirming(batch.id)}>
                    {t("settings.importRecords.remove")}
                  </button>
                </>
              )}
            </div>
            {summary?.id === batch.id ? (
              <ul className="imported-record__summary">
                {summary.apps.map((app) => (
                  <li key={app.app}>
                    <span>{app.app}</span>
                    <span>{formatLocalizedDuration(app.seconds, effectiveLanguage)}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        );
      })}
      <ModalPresence>
        {open ? (
          <ImportRecordsModal
            onClose={() => setOpen(false)}
            onChanged={() => {
              void refresh().catch(() => undefined);
              onChanged?.();
            }}
            onOpenDate={onOpenDate}
          />
        ) : null}
      </ModalPresence>
    </>
  );
}
