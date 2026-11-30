import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import type { ActivityImportPreview, ActivityImportProvider } from "@drifty/domain";

import { ActionLabel } from "../../components/ActionLabel";
import { ModalCloseButton } from "../../components/ModalCloseButton";
import { requestActivityImport } from "../../lib/api/activityImportClient";
import { isTauriRuntime } from "../../lib/api/shareCardClient";
import { formatLocalizedDuration, localDateKey, localeForDisplayLanguage } from "../../lib/formatting";
import { useAnchoredDialog } from "../../lib/useAnchoredDialog";
import { useModalDismiss } from "../../lib/useModalDismiss";
import { useOverlayDismiss } from "../../lib/useOverlayDismiss";
import { useLocalization } from "../localization/LocalizationContext";
import type { TranslationKey } from "../localization/translations";
import {
  ACTIVITY_IMPORT_SOURCES,
  activityImportErrorCode,
  activityImportErrorMessage,
  activityImportSource,
  decodeActivityImportFile,
  detectActivityImportProvider,
} from "./activityImportSources";
import "./ImportRecordsModal.css";

const MAX_FILE_BYTES = 32 * 1024 * 1024;
const COMPUTER_TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

type Step = "source" | "file" | "preview" | "done";

type CheckedFile = {
  readonly provider: ActivityImportProvider;
  readonly contents: string;
  readonly timezone: string;
  readonly fileName: string;
  /** The file was recognized as another app than the one chosen. */
  readonly switched: boolean;
  readonly preview: ActivityImportPreview;
};

type ImportRecordsModalProps = {
  readonly onClose: () => void;
  readonly onChanged?: () => void;
  readonly onOpenDate?: (timestamp: string) => void;
};

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

function timeZones(current: string): readonly string[] {
  const supported = (Intl as { supportedValuesOf?: (key: "timeZone") => string[] }).supportedValuesOf?.("timeZone") ?? [];
  return supported.includes(current) ? supported : [current, ...supported];
}

/** Daily time for up to two months, monthly time beyond that, in this computer's days. */
function importBins(hours: readonly (readonly [string, number])[]) {
  const days = new Map<string, number>();
  for (const [hour, seconds] of hours) {
    const key = localDateKey(new Date(hour));
    days.set(key, (days.get(key) ?? 0) + seconds);
  }
  const keys = [...days.keys()].sort();
  if (keys.length === 0) return { monthly: false, bins: [] as { key: string; seconds: number }[] };
  const [firstYear, firstMonth, firstDay] = keys[0].split("-").map(Number);
  const cursor = new Date(firstYear, firstMonth - 1, firstDay);
  const span: string[] = [];
  while (localDateKey(cursor) <= keys[keys.length - 1]) {
    span.push(localDateKey(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  if (span.length <= 62) return { monthly: false, bins: span.map((key) => ({ key, seconds: days.get(key) ?? 0 })) };
  const months = new Map<string, number>();
  for (const key of span) months.set(key.slice(0, 7), (months.get(key.slice(0, 7)) ?? 0) + (days.get(key) ?? 0));
  return { monthly: true, bins: [...months].map(([key, seconds]) => ({ key, seconds })) };
}

export function ImportRecordsModal({ onClose, onChanged, onOpenDate }: ImportRecordsModalProps) {
  const { t, effectiveLanguage } = useLocalization();
  const locale = localeForDisplayLanguage(effectiveLanguage);
  const [step, setStep] = useState<Step>("source");
  const [provider, setProvider] = useState<ActivityImportProvider>("rize");
  const [checked, setChecked] = useState<CheckedFile | null>(null);
  const [imported, setImported] = useState<ActivityImportPreview | null>(null);
  const [busy, setBusy] = useState<"read" | "zone" | "apply" | "undo" | null>(null);
  const [error, setError] = useState<TranslationKey | null>(null);
  const [notice, setNotice] = useState<TranslationKey | null>(null);
  const [dragging, setDragging] = useState(false);
  const [zonePicker, setZonePicker] = useState(false);
  const busyRef = useRef(false);
  const dialogRef = useRef<HTMLElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const source = activityImportSource(provider);

  useAnchoredDialog(dialogRef);
  useModalDismiss(onClose, { disabled: busy !== null });
  const overlayDismiss = useOverlayDismiss(onClose, { disabled: busy !== null });

  // Each step replaces the dialog body, so focus moves to its new title.
  const firstStep = useRef(true);
  useEffect(() => {
    if (firstStep.current) {
      firstStep.current = false;
      return;
    }
    headingRef.current?.focus();
  }, [step]);

  async function run(kind: NonNullable<typeof busy>, work: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(kind);
    setError(null);
    setNotice(null);
    try {
      await work();
    } catch (cause) {
      setError(activityImportErrorMessage(cause));
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  }

  async function checkFile(file: Omit<CheckedFile, "preview">) {
    const preview = await requestActivityImport({ action: "preview", provider: file.provider, contents: file.contents, timezone: file.timezone });
    if (!("plan" in preview)) throw new Error("import_unavailable");
    setChecked({ ...file, preview });
    setProvider(file.provider);
    setStep("preview");
  }

  function readFile(fileName: string, read: () => Promise<Uint8Array>) {
    void run("read", async () => {
      const contents = decodeActivityImportFile(await read());
      const detected = detectActivityImportProvider(contents);
      setZonePicker(false);
      await checkFile({
        provider: detected ?? provider,
        contents,
        timezone: COMPUTER_TIME_ZONE,
        fileName,
        switched: detected !== null && detected !== provider,
      });
    });
  }
  const readFileRef = useRef(readFile);
  useLayoutEffect(() => {
    readFileRef.current = readFile;
  });

  // The desktop app receives file drops natively and reads only the paths of that drop.
  useEffect(() => {
    if (step !== "file" || !isTauriRuntime()) return;
    let stopped = false;
    let unlisten: (() => void) | null = null;
    getCurrentWebview().onDragDropEvent(({ payload }) => {
      if (payload.type === "enter") setDragging(payload.paths.length > 0);
      else if (payload.type === "leave") setDragging(false);
      else if (payload.type === "drop") {
        setDragging(false);
        const path = payload.paths[0];
        if (!path) return;
        readFileRef.current(baseName(path), () => invoke<ArrayBuffer>("chat_read_dropped_file", { path }).then(
          (bytes) => new Uint8Array(bytes),
          (cause: unknown) => { throw new Error(String(cause) === "tooLarge" ? "drop_too_large" : "malformed_file"); },
        ));
      }
    }).then((stop) => { if (stopped) stop(); else unlisten = stop; }, () => undefined);
    return () => {
      stopped = true;
      unlisten?.();
    };
  }, [step]);

  function chooseFile(file: File) {
    if (file.size > MAX_FILE_BYTES) {
      setError("settings.importRecords.tooLarge");
      return;
    }
    readFile(file.name, async () => new Uint8Array(await file.arrayBuffer()));
  }

  function changeZone(timezone: string) {
    if (!checked) return;
    void run("zone", () => checkFile({ ...checked, timezone }));
  }

  function applyImport() {
    if (!checked?.preview.count) return;
    void run("apply", async () => {
      try {
        const result = await requestActivityImport({
          action: "apply", provider: checked.provider, contents: checked.contents,
          timezone: checked.timezone, plan: checked.preview.plan,
        });
        if (!("plan" in result) || !result.batchId) throw new Error("import_unavailable");
        setImported(result);
        setStep("done");
        onChanged?.();
      } catch (cause) {
        // Records changed under the preview: show the current result instead.
        if (activityImportErrorCode(cause) !== "preview_changed") throw cause;
        await checkFile(checked);
        throw cause;
      }
    });
  }

  function undoImport() {
    const batchId = imported?.batchId;
    if (!batchId) return;
    void run("undo", async () => {
      await requestActivityImport({ action: "remove", batchId });
      onChanged?.();
      setImported(null);
      setChecked(null);
      setStep("source");
      setNotice("settings.importRecords.removed");
    });
  }

  const dateFormatter = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", year: "numeric" });
  function dateRange(start: string, end: string) {
    const first = dateFormatter.format(new Date(start));
    const last = dateFormatter.format(new Date(end));
    return first === last ? first : first + " – " + last;
  }
  const duration = (seconds: number) => formatLocalizedDuration(seconds, effectiveLanguage);

  const heading = {
    source: { title: t("settings.importRecords.title"), lead: t("settings.importRecords.chooseLead") },
    file: { title: t("settings.importRecords.fileTitle", { source: source.name }), lead: t("settings.importRecords.stepsLead", { source: source.name }) },
    preview: { title: t("settings.importRecords.previewTitle"), lead: checked?.fileName ?? "" },
    done: { title: t("settings.importRecords.complete"), lead: imported?.start && imported.end
      ? t("settings.importRecords.countRange", { count: imported.count.toLocaleString(locale), range: dateRange(imported.start, imported.end) })
      : "" },
  }[step];

  const preview = checked?.preview;
  const chart = preview ? importBins(preview.hours) : null;
  const chartMax = chart ? Math.max(1, ...chart.bins.map((bin) => bin.seconds)) : 1;
  const binLabel = (key: string, monthly: boolean) => monthly
    ? new Intl.DateTimeFormat(locale, { year: "numeric", month: "short" }).format(new Date(key + "-01T12:00:00"))
    : new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(new Date(key + "T12:00:00"));

  return (
    <div className="auth-modal__overlay" {...overlayDismiss}>
      <section
        ref={dialogRef}
        aria-labelledby="import-records-title"
        aria-modal="true"
        aria-busy={busy !== null}
        className="auth-modal modal-shell import-records-modal"
        data-modal-variant="standard"
        data-step={step}
        role="dialog"
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <ModalCloseButton disabled={busy !== null} label={t("settings.deleteHistory.close")} onClick={onClose} />
        <div className="modal-head">
          <div className="modal-head__copy">
            <h2 ref={headingRef} id="import-records-title" tabIndex={-1}>{heading.title}</h2>
            {heading.lead ? <p>{heading.lead}</p> : null}
          </div>
        </div>

        <div className="import-records__body">
          {step === "source" ? (
            <ul className="import-sources">
              {ACTIVITY_IMPORT_SOURCES.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className="import-source"
                    onClick={() => {
                      setProvider(item.id);
                      setError(null);
                      setNotice(null);
                      setStep("file");
                    }}
                  >
                    <span className="import-source__copy">
                      <span className="import-source__name">{item.name}</span>
                      <span className="import-source__detail">{t(`settings.importRecords.detail.${item.id}`)}</span>
                    </span>
                    <svg className="import-source__chevron" viewBox="0 0 16 16" width={14} height={14} aria-hidden="true">
                      <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}

          {step === "file" ? (
            <>
              <ol className="import-steps">
                {t(`settings.importRecords.steps.${provider}`).split("\n").map((line) => <li key={line}>{line}</li>)}
              </ol>
              <div
                className="import-drop"
                data-dragging={dragging ? "true" : undefined}
                data-busy={busy === "read" ? "true" : undefined}
                onDragOver={(event) => {
                  if (isTauriRuntime() || !event.dataTransfer.types.includes("Files")) return;
                  event.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
                }}
                onDrop={(event) => {
                  if (isTauriRuntime()) return;
                  event.preventDefault();
                  setDragging(false);
                  const file = event.dataTransfer.files[0];
                  if (file) chooseFile(file);
                }}
              >
                {busy === "read" ? (
                  <span className="import-drop__status" role="status">{t("settings.importRecords.reading")}</span>
                ) : (
                  <>
                    <svg className="import-drop__icon" viewBox="0 0 24 24" width={22} height={22} aria-hidden="true">
                      <path d="M12 15V4m0 0-4 4m4-4 4 4M5 14v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    <span className="import-drop__hint">{t("settings.importRecords.dropHint")}</span>
                    <button className="modal-btn modal-btn--ghost import-drop__choose" type="button" onClick={() => inputRef.current?.click()}>
                      {t("settings.importRecords.choose")}
                    </button>
                    <span className="import-drop__formats">{source.formats}</span>
                  </>
                )}
                <input
                  hidden
                  ref={inputRef}
                  type="file"
                  aria-label={t("settings.importRecords.choose")}
                  accept={source.accept}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) chooseFile(file);
                  }}
                />
              </div>
            </>
          ) : null}

          {step === "preview" && checked && preview && chart ? (
            <>
              {checked.switched ? (
                <p className="import-preview__switched">{t("settings.importRecords.detected", { source: source.name })}</p>
              ) : null}
              {preview.count === 0 ? (
                <p className="import-preview__empty">{t("settings.importRecords.nothing")}</p>
              ) : (
                <>
                  <div className="import-preview__summary">
                    <strong>{duration(preview.seconds)}</strong>
                    <span>
                      {t("settings.importRecords.countRange", {
                        count: preview.count.toLocaleString(locale),
                        range: preview.start && preview.end ? dateRange(preview.start, preview.end) : "",
                      })}
                    </span>
                  </div>
                  {chart.bins.length > 1 ? (
                    <figure className="import-chart" aria-hidden="true">
                      <div className="import-chart__bars">
                        {chart.bins.map((bin) => (
                          <span
                            key={bin.key}
                            className="import-chart__bar"
                            title={binLabel(bin.key, chart.monthly) + " · " + duration(bin.seconds)}
                            style={{ height: (bin.seconds > 0 ? Math.max(4, (bin.seconds / chartMax) * 100) : 0) + "%" }}
                          />
                        ))}
                      </div>
                      <figcaption className="import-chart__axis">
                        <span>{binLabel(chart.bins[0].key, chart.monthly)}</span>
                        <span>{binLabel(chart.bins[chart.bins.length - 1].key, chart.monthly)}</span>
                      </figcaption>
                    </figure>
                  ) : null}
                  {preview.apps.length > 0 ? (
                    <section className="import-apps" aria-labelledby="import-apps-title">
                      <h3 id="import-apps-title">{t("settings.importRecords.topApps")}</h3>
                      <ul>
                        {preview.apps.map((app) => (
                          <li key={app.app}>
                            <span className="import-apps__name" title={app.app}>{app.app}</span>
                            <span className="import-apps__meter" aria-hidden="true">
                              <span style={{ width: (app.seconds / preview.apps[0].seconds) * 100 + "%" }} />
                            </span>
                            <span className="import-apps__time">{duration(app.seconds)}</span>
                          </li>
                        ))}
                      </ul>
                    </section>
                  ) : null}
                </>
              )}
              {preview.first || preview.zoneAssumed ? (
                <div className="import-time">
                  {preview.first ? (
                    <p>
                      {t("settings.importRecords.firstRecord", {
                        time: new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(preview.first.start)),
                        app: preview.first.app,
                      })}
                    </p>
                  ) : null}
                  {preview.zoneAssumed ? (
                    <p>
                      {t("settings.importRecords.zoneAssumed", { zone: checked.timezone })}{" "}
                      {zonePicker ? null : (
                        <button type="button" className="import-link" disabled={busy !== null} onClick={() => setZonePicker(true)}>
                          {t("settings.importRecords.zoneChange")}
                        </button>
                      )}
                    </p>
                  ) : null}
                  {preview.zoneAssumed && zonePicker ? (
                    <label className="import-time__zone">
                      <span>{t("settings.importRecords.timezone")}</span>
                      <select value={checked.timezone} disabled={busy !== null} onChange={(event) => changeZone(event.target.value)}>
                        {timeZones(checked.timezone).map((zone) => <option key={zone} value={zone}>{zone}</option>)}
                      </select>
                    </label>
                  ) : null}
                </div>
              ) : null}
              {preview.overlap > 0 || preview.excluded > 0 || preview.invalid > 0 ? (
                <ul className="import-skipped">
                  {preview.overlap > 0 ? <li>{t("settings.importRecords.overlap", { count: preview.overlap.toLocaleString(locale) })}</li> : null}
                  {preview.excluded > 0 ? <li>{t("settings.importRecords.excluded", { count: preview.excluded.toLocaleString(locale) })}</li> : null}
                  {preview.invalid > 0 ? <li>{t("settings.importRecords.invalid", { count: preview.invalid.toLocaleString(locale) })}</li> : null}
                </ul>
              ) : null}
              {preview.count > 0 ? (
                <p className="import-note">
                  {source.timeline ? t("settings.importRecords.calendarNote") : t("settings.importRecords.summaryNote")}
                </p>
              ) : null}
            </>
          ) : null}

          {step === "done" && imported ? (
            <>
              <div className="import-preview__summary">
                <strong>{duration(imported.seconds)}</strong>
              </div>
              <p className="import-note">
                {source.timeline ? t("settings.importRecords.calendarNote") : t("settings.importRecords.summaryNote")}
              </p>
            </>
          ) : null}

          {error ? <p className="auth-modal__error" role="alert">{t(error)}</p> : null}
          {notice ? <p className="auth-modal__success" role="status">{t(notice)}</p> : null}
        </div>

        {step === "source" ? null : (
          <div className="modal-foot">
            {step === "file" || step === "preview" ? (
              <span className="modal-foot__start">
                <button
                  type="button"
                  className="modal-btn modal-btn--ghost"
                  disabled={busy !== null}
                  onClick={() => {
                    setError(null);
                    setStep(step === "preview" ? "file" : "source");
                  }}
                >
                  {step === "preview" ? t("settings.importRecords.otherFile") : t("settings.importRecords.back")}
                </button>
              </span>
            ) : null}
            {step === "preview" && preview && preview.count > 0 ? (
              <>
                <button type="button" className="modal-btn modal-btn--primary" disabled={busy !== null} onClick={applyImport}>
                  <ActionLabel busy={busy === "apply"} busyLabel={t("settings.importRecords.applying")}>
                    {t("settings.importRecords.importCount", { count: preview.count.toLocaleString(locale) })}
                  </ActionLabel>
                </button>
              </>
            ) : null}
            {step === "done" ? (
              <>
                <span className="modal-foot__start">
                  <button type="button" className="modal-btn modal-btn--ghost" disabled={busy !== null} onClick={undoImport}>
                    <ActionLabel busy={busy === "undo"} busyLabel={t("settings.importRecords.undo")}>{t("settings.importRecords.undo")}</ActionLabel>
                  </button>
                </span>
                {source.timeline && onOpenDate && imported?.start ? (
                  <>
                    <button type="button" className="modal-btn modal-btn--ghost" disabled={busy !== null} onClick={onClose}>
                      {t("settings.deleteHistory.close")}
                    </button>
                    <button
                      type="button"
                      className="modal-btn modal-btn--primary"
                      disabled={busy !== null}
                      onClick={() => {
                        const start = imported.start;
                        onClose();
                        if (start) onOpenDate(start);
                      }}
                    >
                      {t("settings.importRecords.openDate")}
                    </button>
                  </>
                ) : (
                  <button type="button" className="modal-btn modal-btn--primary" disabled={busy !== null} onClick={onClose}>
                    {t("settings.deleteHistory.close")}
                  </button>
                )}
              </>
            ) : null}
          </div>
        )}
      </section>
    </div>
  );
}
