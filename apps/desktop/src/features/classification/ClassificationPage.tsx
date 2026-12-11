import type { DisplayLanguage } from "../localization/languageCatalog";
import {
  type ActivityCategory,
  type AppIconMap,
  type ClassificationRuleInput,
  type ClassificationOptions,
  type ProductivityLabel,
} from "@drifty/domain";
import type { ClassificationCorrectionDraft, ClassificationCorrectionNotice } from "./classificationCorrection";
import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AppGlyph } from "../../components/AppGlyph";
import { AnchoredPresence } from "../../components/AnchoredPresence";
import { DateNavigator } from "../../components/DateNavigator";
import { ModalPresence } from "../../components/ModalPresence";
import { NoticeCard, type NoticeIconName, type NoticeTone } from "../../components/NoticeCard";
import { SiteFavicon } from "../../components/SiteFavicon";
import { useFloatingNotice } from "../../components/useFloatingNotice";
import { describeActionError, type DescribedActionError } from "../../lib/actionErrors";
import { CATEGORY_COLORS } from "../../lib/activityLabels";
import { formatLocalizedCompactDurationFromSeconds, formatLocalizedCompactTimeRange, formatLocalizedDuration, formatLocalizedShortDurationFromSeconds, localeForDisplayLanguage } from "../../lib/formatting";
import type { CategoryEditorTarget } from "../categories/categoryEditorModel";
import { CategoryIcon } from "../categories/definitionIcons";
import { PencilGlyph } from "../../components/PencilGlyph";
import "../categories/categoryEditor.css";
import "./classification-source-menu.css";
import type { ClassificationRange } from "../dashboard/dashboardPeriods";
import {
  CLASSIFICATION_FOCUS_RATE_DESCRIPTION,
  CLASSIFICATION_FOCUS_RATE_LABEL,
} from "./classificationFocusRate";
import type { ClassificationPanelStyle } from "./ClassificationBreakdownCards";
import { ClassificationCorrectionPopover } from "./ClassificationCorrectionPopover";
import { ClassificationSourceMenu, type ClassificationSourceChange } from "./ClassificationSourceMenu";
import { ClassificationSourceDeleteDialog, type ClassificationSourceDeleteChoice } from "./ClassificationSourceDeleteDialog";
import type { ClassificationSourceDeleteScope, SourceMenuAnchor } from "./classificationSourceActions";
import { useClassificationRulePreview } from "./useClassificationRulePreview";
import { classificationRulePreviewInput } from "./classificationRulePreview";
import {
  buildCaptureSliceGroups,
  captureRowSurfaceDetails,
  classificationActivityDetailsId,
  classificationActivityLabel,
  classificationRowSummary,
  classifySourceKey,
  type ClassificationActivityRow,
  type ClassificationCategoryBreakdown,
  type ClassificationSourceSummary,
} from "./classificationViewData";
import { useLocalization, type LocalizationController } from "../localization/LocalizationContext";
import type { TranslationKey } from "../localization/translations";
import { localizedCategoryLabel, localizedProductivityLabel } from "../localization/activityTranslations";
import { isAdditionalDisplayLanguage, supplementalText } from "../localization/supplementalCopy";

function formatSourceShare(share: number, language: DisplayLanguage): string {
  const percent = share * 100;
  if (!isAdditionalDisplayLanguage(language)) {
    return percent >= 10 ? `${Math.round(percent)}%` : `${percent.toFixed(1)}%`;
  }
  const fractionDigits = percent >= 10 ? 0 : 1;
  return `${percent.toLocaleString(localeForDisplayLanguage(language), {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  })}%`;
}

type ClassificationPageProps = {
  readonly appIcons: AppIconMap;
  readonly canShiftClassificationForward: boolean;
  readonly classificationActivityPeakSeconds: number;
  readonly classificationActivityRows: ClassificationActivityRow[];
  readonly classificationCategoryBreakdowns: ClassificationCategoryBreakdown[];
  readonly classificationDateLabel: string;
  readonly classificationOptions: ClassificationOptions;
  readonly classificationPanelStyle: ClassificationPanelStyle;
  readonly classificationFocusRatePercent: number;
  readonly classificationRange: ClassificationRange;
  readonly classificationSessionCount: number;
  readonly classificationSourceSummaries: ClassificationSourceSummary[];
  readonly classificationTopAppIconSrc: string | null;
  readonly classificationTopAppLabel: string;
  readonly classificationTopAppName: string;
  readonly classificationTopSiteDomain?: string | null;
  readonly classificationTotalSeconds: number;
  readonly effectiveClassifyCategoryId: ActivityCategory | null;
  readonly effectiveClassifySourceId: string | null;
  readonly expandedClassificationActivityRows: ReadonlySet<string>;
  readonly isCurrentClassificationRange: boolean;
  readonly devModeEnabled: boolean;
  readonly classificationCorrectionDraft: ClassificationCorrectionDraft | null;
  readonly classificationCorrectionNotice: ClassificationCorrectionNotice | null;
  readonly classificationCorrectionSaving: boolean;
  readonly selectedClassificationBreakdown: ClassificationCategoryBreakdown | null;
  readonly selectedClassificationSourceSummary: ClassificationSourceSummary | null;
  readonly selectedClassificationTone: string;
  readonly onActivityRowToggle: (rowId: string) => void;
  readonly onCategorySelect: (category: ActivityCategory) => void;
  readonly onCancelClassificationCorrection: () => void;
  readonly onClassificationCorrectionCategoryChange: (category: ActivityCategory) => void;
  readonly onClassificationCorrectionProductivityChange: (productivity: ProductivityLabel) => void;
  readonly onNextClassificationRange: () => void;
  readonly onPreviousClassificationRange: () => void;
  readonly onRangeChange: (range: ClassificationRange) => void;
  readonly onSaveClassificationCorrection: () => void;
  readonly onSourceSelect: (sourceId: string) => void;
  readonly onStartClassificationDetailCorrection: (rowId: string) => void;
  readonly onStartClassificationSurfaceCorrection: () => void;
  readonly onTodayClassificationRange: () => void;
  /** Opens the category editor, where the categories this page sorts by are defined. */
  readonly onEditCategories?: (target: CategoryEditorTarget) => void;
  /** What a source row's menu can do; without it the rows open no menu. */
  readonly sourceActions?: ClassificationSourceActions;
};

/** The app's side of a source row's menu, keyed by the row's source key. */
export type ClassificationSourceActions = {
  /** The rule a move would save, to count the past records it reaches. */
  readonly ruleInput: (sourceKey: string) => ClassificationRuleInput | null;
  /** Which of the records on screen can be deleted here, and what deleting can reach beyond them. */
  readonly deleteScope: (sourceKey: string) => ClassificationSourceDeleteScope;
  /** Saves the source's new category or productivity as a rule for its past and future records. */
  readonly reclassify: (sourceKey: string, change: ClassificationSourceChange) => Promise<void>;
  readonly remove: (sourceKey: string, choice: ClassificationSourceDeleteChoice) => Promise<{ readonly deleted: number }>;
};

type SourceMenuState = { readonly sourceKey: string; readonly anchor: SourceMenuAnchor; readonly focusFirst: boolean };
type SourceDeleteState = { readonly source: ClassificationSourceSummary; readonly scope: ClassificationSourceDeleteScope };
type SourceNotice = { readonly key: number; readonly tone: NoticeTone; readonly icon: NoticeIconName; readonly title: string; readonly detail?: string };

function ClassificationSourceNotice({ notice, onDismiss }: { readonly notice: SourceNotice; readonly onDismiss: () => void }) {
  const { t } = useLocalization();
  const floating = useFloatingNotice(onDismiss);
  return (
    <NoticeCard
      tone={notice.tone}
      icon={notice.icon}
      title={notice.title}
      detail={notice.detail}
      floating={floating}
      timerLabel={t("settings.deleteHistory.noticeTimer")}
    />
  );
}

function MoreGlyph() {
  return <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><circle cx="5.4" cy="12" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="18.6" cy="12" r="1.7" /></svg>;
}

function ClassificationCheckGlyph() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M3.5 8.5l3 3 6-7" />
    </svg>
  );
}

function localizedCorrectionDetailLabel(
  detailKind: ClassificationCorrectionDraft["detailKind"],
  t: LocalizationController["t"],
): string {
  switch (detailKind) {
    case "title": return t("settings.classification.title");
    case "windowTitle": return t("settings.classification.windowTitle");
    case "siteTitle": return t("settings.classification.pageTitle");
    case "youtubeTitle": return t("settings.classification.youtubeTitle");
    case "siteUrl": return "URL";
    default: return t("settings.classification.detail");
  }
}

/**
 * The same label inside a sentence ("This window title only"). English field
 * labels are title-cased; proper nouns and acronyms keep their capitals.
 */
function inlineCorrectionDetailLabel(
  detailKind: ClassificationCorrectionDraft["detailKind"],
  t: LocalizationController["t"],
  language: string,
): string {
  const label = localizedCorrectionDetailLabel(detailKind, t);
  if (language !== "en" || detailKind === "youtubeTitle" || detailKind === "siteUrl") return label;
  return label.charAt(0).toLocaleLowerCase("en") + label.slice(1);
}

function localizeClassificationSummaryValue(value: string, language: DisplayLanguage, t: LocalizationController["t"]): string {
  const categories: Readonly<Record<string, ActivityCategory>> = {
    Workspace: "workspace", Learning: "learning", Communication: "communication",
    Music: "music", Game: "game", "Social media": "social_media",
    Entertainment: "entertainment", Shopping: "shopping", Utility: "utility", Unclassified: "unknown",
  };
  const category = categories[value];
  if (category) return localizedCategoryLabel(category, t);
  if (value === "Other") return t("activity.category.custom");
  const productivity: Readonly<Record<string, ProductivityLabel>> = { Focus: "focus", Drift: "drift", Neutral: "neutral" };
  const level = productivity[value];
  if (level) return localizedProductivityLabel(level, t);
  if (language === "en") return value;
  if (language === "es") {
    const spanishLabels: Readonly<Record<string, string>> = {
      Mixed: "Mixto", "Confidence unavailable": "Confianza no disponible", "Mixed confidence": "Confianza mixta",
      "AI cache": "Caché de IA", AI: "IA", Predefined: "Predefinido", "Keyword rule": "Regla por palabra clave",
      Fallback: "Clasificación alternativa", Manual: "Manual", "Custom rule": "Regla personalizada",
      Stored: "Guardado", "Not classified yet": "Aún sin clasificar",
    };
    return spanishLabels[value] ?? value;
  }
  if (language !== "ko") return supplementalText(language, value);
  const labels: Readonly<Record<string, string>> = {
    Mixed: "혼합",
    "Confidence unavailable": "신뢰도 정보 없음",
    "Mixed confidence": "신뢰도 혼합",
    "AI cache": "AI 캐시",
    Predefined: "기본 규칙",
    "Keyword rule": "키워드 규칙",
    Fallback: "기본값",
    Manual: "수동",
    "Custom rule": "사용자 규칙",
    Stored: "저장됨",
    "Not classified yet": "아직 미분류",
  };
  return labels[value] ?? value;
}

function localizeCaptureSurfaceDetail(value: string, language: DisplayLanguage, t: LocalizationController["t"]): string {
  if (language === "en") return value;
  const labels: Readonly<Record<string, string>> = language === "ko"
    ? { App: "앱", Browser: "브라우저", Domain: "도메인", Channel: "채널" }
    : language === "es"
      ? { App: t("classification.composer.kindApp"), Browser: "Navegador", Domain: "Dominio", Channel: "Canal" }
      : {
        App: t("classification.composer.kindApp"),
        Browser: supplementalText(language, "Browser"),
        Domain: supplementalText(language, "Domain"),
        Channel: supplementalText(language, "Channel"),
      };
  // Translate only the generated field prefix; captured names remain untouched.
  return value.replace(/^(App|Browser|Domain|Channel):/u, (_match, prefix: string) => `${labels[prefix]}:`);
}

export function ClassificationPage({
  appIcons,
  canShiftClassificationForward,
  classificationActivityPeakSeconds,
  classificationActivityRows,
  classificationCategoryBreakdowns,
  classificationDateLabel,
  classificationOptions,
  classificationPanelStyle,
  classificationFocusRatePercent,
  classificationRange,
  classificationSessionCount,
  classificationSourceSummaries,
  classificationTopAppIconSrc,
  classificationTopAppLabel,
  classificationTopAppName,
  classificationTopSiteDomain = null,
  classificationTotalSeconds,
  effectiveClassifyCategoryId,
  effectiveClassifySourceId,
  expandedClassificationActivityRows,
  isCurrentClassificationRange,
  devModeEnabled,
  classificationCorrectionDraft,
  classificationCorrectionNotice,
  classificationCorrectionSaving,
  selectedClassificationBreakdown,
  selectedClassificationSourceSummary,
  selectedClassificationTone,
  onActivityRowToggle,
  onCategorySelect,
  onCancelClassificationCorrection,
  onClassificationCorrectionCategoryChange,
  onClassificationCorrectionProductivityChange,
  onNextClassificationRange,
  onPreviousClassificationRange,
  onRangeChange,
  onSaveClassificationCorrection,
  onSourceSelect,
  onStartClassificationDetailCorrection,
  onStartClassificationSurfaceCorrection,
  onTodayClassificationRange,
  onEditCategories,
  sourceActions,
}: ClassificationPageProps) {
  const { effectiveLanguage, t } = useLocalization();
  const sourceMetaLabel = (item: { readonly sessionCount: number; readonly averageSessionSeconds: number }) => `${item.sessionCount === 1 ? t("classification.sessionCountOne") : t("classification.sessionCount", { count: item.sessionCount })} · ${t("classification.averageValue", { duration: formatLocalizedShortDurationFromSeconds(item.averageSessionSeconds, effectiveLanguage) })}`;
  const surfaceCorrectionButtonRef = useRef<HTMLButtonElement | null>(null);
  const detailCorrectionButtonRefs = useRef(new Map<string, HTMLButtonElement>());
  const [recentlyCorrectedRowId, setRecentlyCorrectedRowId] = useState<string | null>(null);
  const rulePreview = useClassificationRulePreview(classificationCorrectionDraft ? classificationRulePreviewInput(classificationCorrectionDraft) : null);
  const lastDraftRef = useRef<ClassificationCorrectionDraft | null>(null);

  useEffect(() => {
    if (classificationCorrectionDraft) lastDraftRef.current = classificationCorrectionDraft;
  }, [classificationCorrectionDraft]);

  // After a successful save, briefly mark the row (or header) that just changed so
  // the eye lands where the correction applied.
  useEffect(() => {
    if (classificationCorrectionNotice?.kind !== "success") return;
    const settled = lastDraftRef.current;
    const rowId = settled && settled.scope !== "surface" ? settled.rowId : "__surface__";
    setRecentlyCorrectedRowId(rowId ?? null);
    const timer = window.setTimeout(() => {
      setRecentlyCorrectedRowId(null);
      lastDraftRef.current = null;
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [classificationCorrectionNotice]);

  const registerDetailCorrectionButton = (rowId: string) => (element: HTMLButtonElement | null) => {
    if (element) detailCorrectionButtonRefs.current.set(rowId, element);
    else detailCorrectionButtonRefs.current.delete(rowId);
  };

  const [sourceMenu, setSourceMenu] = useState<SourceMenuState | null>(null);
  const sourceMenuRef = useRef<SourceMenuState | null>(null);
  sourceMenuRef.current = sourceMenu;
  const [sourceDelete, setSourceDelete] = useState<SourceDeleteState | null>(null);
  const [sourceDeleting, setSourceDeleting] = useState(false);
  const [sourceDeleteError, setSourceDeleteError] = useState<DescribedActionError | null>(null);
  const [sourceNotice, setSourceNotice] = useState<SourceNotice | null>(null);
  const sourceRowRefs = useRef(new Map<string, HTMLButtonElement>());
  const menuSource = sourceMenu
    ? classificationSourceSummaries.find((item) => classifySourceKey(item) === sourceMenu.sourceKey) ?? null
    : null;
  const menuRulePreview = useClassificationRulePreview(sourceMenu && sourceActions ? sourceActions.ruleInput(sourceMenu.sourceKey) : null);

  // A source that leaves the list (another day, a move, a deletion) takes its menu with it.
  useEffect(() => {
    if (sourceMenu && !menuSource) setSourceMenu(null);
  }, [menuSource, sourceMenu]);

  const registerSourceRow = (sourceKey: string) => (element: HTMLButtonElement | null) => {
    if (element) sourceRowRefs.current.set(sourceKey, element);
    else sourceRowRefs.current.delete(sourceKey);
  };

  const closeSourceMenu = useCallback((restoreFocus: boolean) => {
    const current = sourceMenuRef.current;
    setSourceMenu(null);
    if (current && restoreFocus) sourceRowRefs.current.get(current.sourceKey)?.focus({ preventScroll: true });
  }, []);

  const openSourceMenuAt = (sourceKey: string, element: HTMLElement, focusFirst: boolean) => {
    const rect = element.getBoundingClientRect();
    setSourceMenu({ sourceKey, anchor: { kind: "rect", left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom }, focusFirst });
  };

  const openSourceContextMenu = (sourceKey: string, event: ReactMouseEvent<HTMLElement>) => {
    if (!sourceActions) return;
    event.preventDefault();
    // The keyboard's context-menu key reports no pointer position: open under the row instead.
    if (event.clientX === 0 && event.clientY === 0) {
      openSourceMenuAt(sourceKey, event.currentTarget, true);
      return;
    }
    setSourceMenu({ sourceKey, anchor: { kind: "point", x: event.clientX, y: event.clientY }, focusFirst: false });
  };

  const menuScope = (() => {
    if (!menuSource) return null;
    const target = menuSource.label;
    if (!menuRulePreview) return t("classification.correction.surfaceScope", { target });
    const count = menuRulePreview.matchedCount;
    const values = {
      target,
      count: count.toLocaleString(localeForDisplayLanguage(effectiveLanguage)),
      // "5h 4m" stays on one line when the note wraps.
      duration: formatLocalizedCompactDurationFromSeconds(menuRulePreview.matchedSeconds, effectiveLanguage).replace(/ /gu, "\u00a0"),
    };
    return t(count === 0 ? "classification.correction.surfaceScopeNone" : count === 1 ? "classification.correction.surfaceScopeOne" : "classification.correction.surfaceScopeCount", values);
  })();

  const reclassifySource = (source: ClassificationSourceSummary, change: ClassificationSourceChange) => {
    if (!sourceActions) return;
    setSourceMenu(null);
    const name = source.label;
    const notice = change.kind === "category"
      ? (() => {
        const category = localizedCategoryLabel(change.category, t);
        return {
          title: t("classification.sourceMenu.moved", { name, category }),
          detail: t("classification.sourceMenu.movedDetail", { category }),
        };
      })()
      : (() => {
        const productivity = localizedProductivityLabel(change.productivity, t);
        return {
          title: t("classification.sourceMenu.productivitySet", { name, productivity }),
          detail: t("classification.sourceMenu.productivitySetDetail", { productivity }),
        };
      })();
    sourceActions.reclassify(classifySourceKey(source), change).then(
      () => setSourceNotice({ key: Date.now(), tone: "ok", icon: "check", ...notice }),
      () => setSourceNotice({ key: Date.now(), tone: "warn", icon: "warn", title: t("classification.sourceMenu.changeError", { name }) }),
    );
  };

  const openSourceDelete = (source: ClassificationSourceSummary) => {
    if (!sourceActions) return;
    setSourceMenu(null);
    setSourceDeleteError(null);
    setSourceDelete({ source, scope: sourceActions.deleteScope(classifySourceKey(source)) });
  };

  const closeSourceDelete = () => {
    if (sourceDeleting) return;
    setSourceDelete(null);
    setSourceDeleteError(null);
  };

  const confirmSourceDelete = async (choice: ClassificationSourceDeleteChoice) => {
    if (!sourceDelete || !sourceActions || sourceDeleting) return;
    const { source, scope: { exclusion } } = sourceDelete;
    setSourceDeleting(true);
    setSourceDeleteError(null);
    try {
      const { deleted } = await sourceActions.remove(classifySourceKey(source), choice);
      setSourceDelete(null);
      setSourceNotice({
        key: Date.now(),
        tone: "ok",
        icon: "trash",
        title: t(deleted === 1 ? "classification.sourceDelete.doneOne" : "classification.sourceDelete.done", { count: deleted, name: source.label }),
        detail: choice.exclude && exclusion ? t("classification.sourceDelete.doneExcluded", { name: exclusion.target.name }) : undefined,
      });
    } catch (failure) {
      setSourceDeleteError(describeActionError(failure, t("classification.sourceDelete.error")));
    } finally {
      setSourceDeleting(false);
    }
  };

  const sourceIcon = (item: ClassificationSourceSummary, size: number): ReactNode => (
    item.usageKind === "site" && item.siteDomain
      ? <SiteFavicon domain={item.siteDomain} size={size} fallbackIconSrc={appIcons[item.appName] ?? null} />
      : <AppGlyph appName={item.usageKind === "site" ? item.label : item.appName} iconSrc={appIcons[item.appName] ?? null} size="sm" />
  );

  const renderClassificationCorrectionPopover = () => {
    if (!classificationCorrectionDraft || !selectedClassificationSourceSummary) return null;
    const draft = classificationCorrectionDraft;
    const isDetailCorrection = draft.scope === "detail";
    const isRecordsCorrection = draft.scope === "records";
    const isRowCorrection = draft.scope !== "surface";
    const correctedRow = draft.rowId ? classificationActivityRows.find((row) => row.id === draft.rowId) ?? null : null;
    const anchorElement = isRowCorrection
      ? (draft.rowId ? detailCorrectionButtonRefs.current.get(draft.rowId) ?? null : null)
      : surfaceCorrectionButtonRef.current;
    const targetLabel = draft.displayLabel ?? draft.targetValue;
    const detailKindLabel = inlineCorrectionDetailLabel(draft.detailKind, t, effectiveLanguage);
    const surfaceKindLabel = t(selectedClassificationSourceSummary.usageKind === "site" ? "classification.domain" : "classification.app");
    const recordCount = correctedRow?.count ?? 0;
    // Once the tracker answers, the note says how many past records the rule
    // applies to; until then, or if it cannot, it reads as before.
    const pastCount = rulePreview && !isRecordsCorrection ? rulePreview.matchedCount : null;
    const pastValues = rulePreview ? {
      count: rulePreview.matchedCount.toLocaleString(localeForDisplayLanguage(effectiveLanguage)),
      duration: formatLocalizedCompactDurationFromSeconds(rulePreview.matchedSeconds, effectiveLanguage),
    } : null;
    const countedScope = (keys: readonly [TranslationKey, TranslationKey, TranslationKey], params: Record<string, string>) =>
      t(pastCount === 0 ? keys[0] : pastCount === 1 ? keys[1] : keys[2], { ...params, ...pastValues });
    const scopeDescription = isRecordsCorrection
      ? t("classification.correction.recordsScope", { count: recordCount })
      : isDetailCorrection
        ? pastCount === null
          ? t("classification.correction.detailScope", { detail: detailKindLabel })
          : countedScope(["classification.correction.detailScopeNone", "classification.correction.detailScopeOne", "classification.correction.detailScopeCount"], { detail: detailKindLabel })
        : pastCount === null
          ? t("classification.correction.surfaceScope", { target: targetLabel })
          : countedScope(["classification.correction.surfaceScopeNone", "classification.correction.surfaceScopeOne", "classification.correction.surfaceScopeCount"], { target: targetLabel });
    const scopeBadge = isRecordsCorrection
      ? t("classification.correction.recordsBadge")
      : isDetailCorrection
        ? t("classification.correction.detailBadge", { detail: detailKindLabel })
        : t("classification.correction.surfaceBadge", { surface: surfaceKindLabel });
    const title = isRecordsCorrection
      ? t("classification.unidentifiedActivity")
      : isDetailCorrection
        ? (draft.detailValue && draft.detailValue !== targetLabel ? draft.detailValue : targetLabel)
        : selectedClassificationSourceSummary.label;
    const identity = selectedClassificationSourceSummary.usageKind === "site" && selectedClassificationSourceSummary.siteDomain
      ? <SiteFavicon domain={selectedClassificationSourceSummary.siteDomain} size={18} fallbackIconSrc={appIcons[selectedClassificationSourceSummary.appName] ?? null} />
      : <AppGlyph appName={selectedClassificationSourceSummary.usageKind === "site" ? selectedClassificationSourceSummary.label : selectedClassificationSourceSummary.appName} iconSrc={appIcons[selectedClassificationSourceSummary.appName] ?? null} size="sm" />;

    return (
      <ClassificationCorrectionPopover
        anchorElement={anchorElement}
        draft={draft}
        notice={classificationCorrectionNotice}
        saving={classificationCorrectionSaving}
        identity={identity}
        title={title}
        scopeBadge={scopeBadge}
        scopeDescription={scopeDescription}
        ariaLabel={t(isRecordsCorrection ? "classification.correction.recordsAria" : isDetailCorrection ? "classification.correction.detailAria" : "classification.correction.surfaceAria")}
        originalCategory={draft.originalCategory}
        originalProductivity={draft.originalProductivity}
        t={t}
        onCategoryChange={onClassificationCorrectionCategoryChange}
        onProductivityChange={onClassificationCorrectionProductivityChange}
        onSave={onSaveClassificationCorrection}
        onCancel={onCancelClassificationCorrection}
        onEditCategories={onEditCategories ? () => {
          // The editor opens as a dialog; the half-made correction does not wait under it.
          onCancelClassificationCorrection();
          onEditCategories({ group: "category", key: draft.category });
        } : undefined}
      />
    );
  };

  const renderCorrectionNotice = () => classificationCorrectionNotice?.kind === "success" ? (
    <div className="classification-correction-result" role="status">
      <ClassificationCheckGlyph />
      <span>{classificationCorrectionNotice.message}</span>
    </div>
  ) : null;

  const firstSource = classificationSourceSummaries[0];
  const firstSourceKey = firstSource ? classifySourceKey(firstSource) : null;
  const alternateRange: ClassificationRange = classificationRange === "Day" ? "Week" : "Day";

  return (
    <div className="page">
      <div className="pg-head">
        <div>
          <h1>{t("classification.title")}</h1>
        </div>
        <div className="classification-range-controls">
          {onEditCategories ? (
            <button
              type="button"
              className="app-btn app-btn--secondary app-btn--header-action category-editor-door"
              aria-haspopup="dialog"
              onClick={() => onEditCategories({ group: "category", key: effectiveClassifyCategoryId ?? undefined })}
            >
              <CategoryIcon />
              {t("categoryEditor.edit")}
            </button>
          ) : null}
          <div className="settings-mode-switch" role="radiogroup" aria-label={t("classification.rangeAria")}>
            {(["Day", "Week"] as const).map((range) => (
              <button
                key={range}
                type="button"
                className={`settings-mode-option${classificationRange === range ? " is-active" : ""}`}
                role="radio"
                aria-checked={classificationRange === range}
                onClick={() => onRangeChange(range)}
              >
                <span>{t(range === "Day" ? "common.day" : "common.week")}</span>
              </button>
            ))}
          </div>
          <DateNavigator
            ariaLabel={t("classification.dateSelector", { range: t(classificationRange === "Day" ? "common.day" : "common.week") })}
            label={classificationDateLabel}
            todayLabel={t("common.today")}
            todayActionLabel={effectiveLanguage !== "en" ? t(classificationRange === "Week" ? "classification.goCurrent" : "classification.goToday") : undefined}
            isTodayDisabled={isCurrentClassificationRange}
            isNextDisabled={!canShiftClassificationForward}
            onPrevious={onPreviousClassificationRange}
            onNext={onNextClassificationRange}
            onToday={onTodayClassificationRange}
            previousLabel={t(classificationRange === "Week" ? "classification.previousWeek" : "classification.previousDay")}
            nextLabel={t(classificationRange === "Week" ? "classification.nextWeek" : "classification.nextDay")}
          />
        </div>
      </div>

      <div className="clf-summary">
        <div className="clf-stat"><span className="eyebrow">{t("common.total")}</span><strong>{formatLocalizedDuration(classificationTotalSeconds, effectiveLanguage)}</strong></div>
        <div className="clf-stat"><span className="eyebrow">{t("dashboard.today.activityCount")}</span><strong>{classificationSessionCount}</strong></div>
        <div className="clf-stat clf-stat--with-icon">
          <span className="eyebrow">{t("classification.topApp")}</span>
          <div className="clf-stat__row">
            {classificationTopSiteDomain
              ? <SiteFavicon domain={classificationTopSiteDomain} size={18} fallbackIconSrc={classificationTopAppIconSrc} />
              : <AppGlyph appName={classificationTopAppName} iconSrc={classificationTopAppIconSrc} size="sm" />}
            <strong title={classificationTopAppLabel}>{classificationTopAppLabel}</strong>
          </div>
        </div>
        <div
          className="clf-stat"
          role="group"
          aria-label={`${effectiveLanguage !== "en" ? t("classification.focusRate") : CLASSIFICATION_FOCUS_RATE_LABEL}, ${effectiveLanguage !== "en" ? t("classification.focusRateDescription") : CLASSIFICATION_FOCUS_RATE_DESCRIPTION}`}
          title={effectiveLanguage !== "en" ? t("classification.focusRateDescription") : CLASSIFICATION_FOCUS_RATE_DESCRIPTION}
        >
          <span className="eyebrow">{effectiveLanguage !== "en" ? t("classification.focusRate") : CLASSIFICATION_FOCUS_RATE_LABEL}</span>
          <strong>{classificationFocusRatePercent}%</strong>
        </div>
      </div>

      {classificationCategoryBreakdowns.length === 0 && !classificationCorrectionDraft ? renderCorrectionNotice() : null}

      {classificationCategoryBreakdowns.length > 0 ? (
        <section className="classification-panel-view" aria-label={t("classification.panelAria")} style={classificationPanelStyle}>
          <div className="classification-panel-view__grid">
            <section className="classification-panel-view__panel" aria-label={t("dashboard.today.categories")}>
              <header className="classification-panel-view__panel-header panel-header">
                <div className="panel-header__left">
                  <span className="label-mono">{t("dashboard.today.categories")}</span>
                  <strong className="panel-header__title">{t("classification.trackedCount", { count: classificationCategoryBreakdowns.length })}</strong>
                </div>
                <div className="panel-header__right">
                  <span className="panel-header__meta">{t("common.total")}</span>
                  <strong className="panel-header__value">{formatLocalizedDuration(classificationTotalSeconds, effectiveLanguage)}</strong>
                </div>
              </header>
              <div className="classification-panel-view__panel-body">
                <div className="classification-panel-view__list" role="list">
                  {classificationCategoryBreakdowns.map((breakdown) => {
                    const isSelected = breakdown.category === effectiveClassifyCategoryId;
                    const peakSeconds = classificationCategoryBreakdowns[0]?.totalSeconds ?? 0;
                    const barWidth = Math.max((breakdown.totalSeconds / Math.max(peakSeconds, 1)) * 100, 4);
                    return (
                      <button
                        key={breakdown.category}
                        type="button"
                        className="classification-panel-view__category-row"
                        data-selected={String(isSelected)}
                        aria-pressed={isSelected}
                        onClick={() => onCategorySelect(breakdown.category)}
                      >
                        <div className="classification-panel-view__row-top">
                          <div className="classification-panel-view__row-title">
                            <span className={`category-dot category-dot--${breakdown.category}`} aria-hidden="true" style={{ width: 8, height: 8, borderRadius: "50%", flexShrink: 0 }} />
                            <strong>{localizedCategoryLabel(breakdown.category, t)}</strong>
                          </div>
                          <span>{formatLocalizedShortDurationFromSeconds(breakdown.totalSeconds, effectiveLanguage)}</span>
                        </div>
                        <div className="classification-panel-view__bar" aria-hidden="true">
                          <span style={{ width: `${barWidth}%`, background: CATEGORY_COLORS[breakdown.category] }} />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>

            <section className="classification-panel-view__panel" aria-label={t("classification.appsSites")}>
              <header className="classification-panel-view__panel-header panel-header">
                <div className="panel-header__left">
                  <span className="label-mono">{t("classification.appsSites")}</span>
                  <strong className="panel-header__title">
                    {selectedClassificationBreakdown ? localizedCategoryLabel(selectedClassificationBreakdown.category, t) : t("classification.noCategory")}
                  </strong>
                </div>
                <div className="panel-header__right">
                  <span className="panel-header__meta">{t("classification.header.source")}</span>
                  <strong className="panel-header__value">{classificationSourceSummaries.length}</strong>
                </div>
              </header>
              <div className="classification-panel-view__panel-body">
                {classificationSourceSummaries.length > 0 ? (
                  <div className="classification-panel-view__list" role="list">
                    {classificationSourceSummaries.map((item) => {
                      const sourceKey = classifySourceKey(item);
                      const isSelected = sourceKey === effectiveClassifySourceId;
                      const menuOpen = sourceMenu?.sourceKey === sourceKey;
                      return (
                        <div key={sourceKey} className="classification-panel-view__source-item" role="listitem" data-menu-open={String(menuOpen)}>
                        <button
                          ref={registerSourceRow(sourceKey)}
                          type="button"
                          className="classification-panel-view__source-row"
                          data-selected={String(isSelected)}
                          aria-pressed={isSelected}
                          onClick={() => onSourceSelect(sourceKey)}
                          onContextMenu={sourceActions ? (event) => openSourceContextMenu(sourceKey, event) : undefined}
                          onKeyDown={sourceActions ? (event) => {
                            if (!(event.shiftKey && event.key === "F10")) return;
                            event.preventDefault();
                            openSourceMenuAt(sourceKey, event.currentTarget, true);
                          } : undefined}
                        >
                          <div className="classification-panel-view__source-icon">
                            {sourceIcon(item, 24)}
                          </div>
                          <div className="classification-panel-view__source-copy">
                            {/* Narrow windows cut long names; the full name stays on hover. */}
                            <strong title={item.label}>{item.label}</strong>
                            <div className="classification-panel-view__source-meta">
                              <span title={sourceMetaLabel(item)}>{sourceMetaLabel(item)}</span>
                            </div>
                          </div>
                          <div className="classification-panel-view__source-measure">
                            <strong>{formatLocalizedShortDurationFromSeconds(item.totalSeconds, effectiveLanguage)}</strong>
                            <div className="classification-panel-view__source-share">
                              <span
                                className="classification-panel-view__source-productivity"
                                aria-label={item.productivityMix.map((entry) => `${localizedProductivityLabel(entry.productivity, t)} ${formatLocalizedCompactDurationFromSeconds(entry.totalSeconds, effectiveLanguage)}`).join(", ")}
                                title={item.productivityMix.map((entry) => `${localizedProductivityLabel(entry.productivity, t)} ${formatLocalizedCompactDurationFromSeconds(entry.totalSeconds, effectiveLanguage)}`).join(", ")}
                              >
                                {item.productivityMix.map((entry) => (
                                  <span
                                    key={entry.productivity}
                                    className={`classification-panel-view__source-productivity-dot classification-panel-view__source-productivity-dot--${entry.productivity}`}
                                    style={{ width: `${Math.max(7, Math.round(entry.ratio * 18))}px` }}
                                    aria-hidden="true"
                                  />
                                ))}
                              </span>
                              <span>{formatSourceShare(item.shareOfTotal, effectiveLanguage)}</span>
                            </div>
                          </div>
                        </button>
                        {sourceActions ? (
                          <button
                            type="button"
                            className="classification-panel-view__source-more"
                            aria-label={t("classification.sourceMenu.trigger", { name: item.label })}
                            title={t("classification.sourceMenu.trigger", { name: item.label })}
                            aria-haspopup="menu"
                            aria-expanded={menuOpen}
                            onPointerDown={(event) => {
                              // The open menu would close on this press and the click reopen it.
                              if (menuOpen) event.stopPropagation();
                            }}
                            onClick={(event) => {
                              if (menuOpen) {
                                setSourceMenu(null);
                                return;
                              }
                              // Enter and Space click with a detail of 0.
                              openSourceMenuAt(sourceKey, event.currentTarget, event.detail === 0);
                            }}
                          >
                            <MoreGlyph />
                          </button>
                        ) : null}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="classification-panel-view__empty">
                    <span className="label-mono">{t("classification.appsSites")}</span>
                    <strong>{t("classification.noSourcesTitle")}</strong>
                    <p>{t("classification.noSourcesDetail")}</p>
                    <div className="classification-panel-view__empty-actions">
                      {!isCurrentClassificationRange ? <button type="button" className="app-btn app-btn--secondary" onClick={onTodayClassificationRange}>{t("classification.today")}</button> : null}
                      <button type="button" className="app-btn app-btn--secondary" onClick={() => onRangeChange(alternateRange)}>{t("classification.showRange", { range: t(alternateRange === "Day" ? "common.day" : "common.week") })}</button>
                    </div>
                  </div>
                )}
              </div>
            </section>

            <section className="classification-panel-view__panel classification-panel-view__panel--detail" aria-label={t("classification.activityDetails")}>
              {selectedClassificationSourceSummary ? (
                <>
                  <div className="classification-panel-view__detail-top" data-recently-corrected={String(recentlyCorrectedRowId === "__surface__")}>
                  <header className="classification-panel-view__panel-header panel-header">
                    <div className="panel-header__left">
                      <span className="label-mono">{t("classification.activityDetails")}</span>
                      <div className="classification-panel-view__detail-title">
                        <span className="classification-panel-view__detail-icon">
                          {selectedClassificationSourceSummary.usageKind === "site" && selectedClassificationSourceSummary.siteDomain
                            ? <SiteFavicon domain={selectedClassificationSourceSummary.siteDomain} size={22} fallbackIconSrc={appIcons[selectedClassificationSourceSummary.appName] ?? null} />
                            : <AppGlyph appName={selectedClassificationSourceSummary.usageKind === "site" ? selectedClassificationSourceSummary.label : selectedClassificationSourceSummary.appName} iconSrc={appIcons[selectedClassificationSourceSummary.appName] ?? null} size="sm" />}
                        </span>
                        <strong className="panel-header__title">
                          {selectedClassificationSourceSummary.label}
                        </strong>
                      </div>
                    </div>
                    <div className="panel-header__right classification-panel-view__detail-header-actions">
                      <div className="classification-panel-view__detail-meta">
                        <span className="panel-header__meta">
                          {selectedClassificationSourceSummary.sessionCount === 1 ? t("classification.sessionCountOne") : t("classification.sessionCount", { count: selectedClassificationSourceSummary.sessionCount })}
                        </span>
                        <strong className="panel-header__value">{formatLocalizedShortDurationFromSeconds(selectedClassificationSourceSummary.totalSeconds, effectiveLanguage)}</strong>
                      </div>
                      <button
                        type="button"
                        ref={surfaceCorrectionButtonRef}
                        className="pencil-plate classification-correction__surface-button"
                        aria-label={t("classification.correctSurface", { surface: t(selectedClassificationSourceSummary.usageKind === "site" ? "classification.domain" : "classification.app") })}
                        title={t("classification.correctSurface", { surface: t(selectedClassificationSourceSummary.usageKind === "site" ? "classification.domain" : "classification.app") })}
                        aria-expanded={classificationCorrectionDraft?.scope === "surface"}
                        aria-haspopup="dialog"
                        data-active={String(classificationCorrectionDraft?.scope === "surface")}
                        onClick={onStartClassificationSurfaceCorrection}
                      >
                        <PencilGlyph />
                        <span className="sr-only">{t("classification.reclassify")}</span>
                      </button>
                    </div>
                  </header>
                  {!classificationCorrectionDraft ? renderCorrectionNotice() : null}
                  </div>
                  <div className="classification-panel-view__panel-body">
                    <div className="classification-panel-view__list" role="list">
                      {classificationActivityRows.map((row) => {
                        const firstSegment = row.segments[0];
                        const lastSegment = row.segments[row.segments.length - 1];
                        const rowRange = firstSegment && lastSegment
                          ? formatLocalizedCompactTimeRange(firstSegment.startedAt, lastSegment.endedAt, effectiveLanguage)
                          : `${row.startedLabel} – ${row.endedLabel}`;
                        const rowCountLabel = row.count === 1 ? t("classification.activityCountOne") : t("classification.activityCount", { count: row.count });
                        const rowMeta = `${rowCountLabel} · ${rowRange}`;
                        // A row we could not name is not an activity, so it is
                        // labelled as unidentified time instead of borrowing the
                        // app or domain name.
                        const rowLabel = row.unidentified ? t("classification.unidentifiedActivity") : row.label;
                        const isRowCorrecting = Boolean(
                          classificationCorrectionDraft
                          && classificationCorrectionDraft.scope !== "surface"
                          && classificationCorrectionDraft.rowId === row.id,
                        );
                        const rowCorrectionLabel = row.unidentified
                          ? t("classification.correctRecords", { count: row.count })
                          : t("classification.correctDetail", { label: rowLabel });
                        const isExpanded = row.hasDetails && expandedClassificationActivityRows.has(row.id);
                        const detailsId = classificationActivityDetailsId(row.id);
                        const rowSummary = (
                          <>
                            <div className="classification-panel-view__activity-copy">
                              <strong title={rowLabel}>{rowLabel}</strong>
                              <span title={rowMeta}>{rowCountLabel} · <span className="classification-panel-view__activity-range">{rowRange}</span></span>
                            </div>
                            <div className="classification-panel-view__activity-measure">
                              <div className="classification-panel-view__bar" aria-hidden="true">
                                <span style={{ width: `${Math.max((row.totalSeconds / Math.max(classificationActivityPeakSeconds, 1)) * 100, 4)}%`, background: selectedClassificationTone }} />
                              </div>
                              <strong>{formatLocalizedShortDurationFromSeconds(row.totalSeconds, effectiveLanguage)}</strong>
                            </div>
                          </>
                        );
                        return (
                          <div key={row.id} className="classification-panel-view__activity-row" role="listitem" data-expandable={String(row.hasDetails)} data-expanded={String(isExpanded)} data-unidentified={String(row.unidentified)} data-correcting={String(isRowCorrecting)} data-recently-corrected={String(recentlyCorrectedRowId === row.id)}>
                            <div className="classification-panel-view__activity-head">
                              {row.hasDetails ? (
                                <button
                                  type="button"
                                  className="classification-panel-view__activity-toggle"
                                  aria-expanded={isExpanded}
                                  aria-controls={detailsId}
                                  onClick={() => onActivityRowToggle(row.id)}
                                >
                                  {rowSummary}
                                  <span className="sr-only">{t("classification.captureDetailsState", { state: t(isExpanded ? "classification.expanded" : "classification.collapsed") })}</span>
                                </button>
                              ) : (
                                <div className="classification-panel-view__activity-summary">
                                  {rowSummary}
                                </div>
                              )}
                              <button
                                type="button"
                                ref={registerDetailCorrectionButton(row.id)}
                                className="pencil-plate pencil-plate--sm classification-correction__detail-button"
                                aria-label={rowCorrectionLabel}
                                title={rowCorrectionLabel}
                                aria-expanded={isRowCorrecting}
                                aria-haspopup="dialog"
                                data-active={String(isRowCorrecting)}
                                onClick={() => onStartClassificationDetailCorrection(row.id)}
                              >
                                <PencilGlyph />
                                <span className="sr-only">{t("classification.reclassify")}</span>
                              </button>
                            </div>
                            {isExpanded ? (() => {
                              const surfaceDetails = captureRowSurfaceDetails(row.segments).map((detail) => localizeCaptureSurfaceDetail(detail, effectiveLanguage, t));
                              const summary = classificationRowSummary(row.segments, classificationOptions);
                              return (
                                <div id={detailsId} className="classification-panel-view__activity-details" role="region" aria-label={t("classification.captureDetailsFor", { label: rowLabel })}>
                                  <div className="classification-panel-view__activity-overview">
                                    {surfaceDetails.length > 0 ? (
                                      <div className="classification-panel-view__activity-surface" aria-label={t("classification.captureSurface")}>
                                        <span className="label-mono">{t("classification.surface")}</span>
                                        <div className="classification-panel-view__activity-surface-list">
                                          {surfaceDetails.map((detail) => <span key={detail}>{detail}</span>)}
                                        </div>
                                      </div>
                                    ) : null}
                                    {summary ? (
                                      <dl className="classification-panel-view__activity-classification" aria-label={t("classification.summary")}>
                                        <div><dt>{t("common.category")}</dt><dd>{localizeClassificationSummaryValue(summary.categoryLabel, effectiveLanguage, t)}</dd></div>
                                        <div><dt>{t("common.productivity")}</dt><dd>{localizeClassificationSummaryValue(summary.productivityLabel, effectiveLanguage, t)}</dd></div>
                                        {devModeEnabled || summary.sourceLabel === "Manual" || summary.sourceLabel === "Custom rule"
                                          ? <div><dt>{t("common.source")}</dt><dd>{localizeClassificationSummaryValue(summary.sourceLabel, effectiveLanguage, t)}</dd></div>
                                          : null}
                                        <div><dt>{t("classification.confidence")}</dt><dd>{localizeClassificationSummaryValue(summary.confidenceLabel, effectiveLanguage, t)}</dd></div>
                                      </dl>
                                    ) : null}
                                  </div>
                                  <div className="classification-panel-view__capture-timeline">
                                    <span className="label-mono">{t("classification.captureSlices")}</span>
                                    <div className="classification-panel-view__capture-slice-list" role="list" aria-label={t("classification.captureSlicesFor", { label: rowLabel })}>
                                      {buildCaptureSliceGroups(row.segments).map((group, index) => {
                                        const groupRange = formatLocalizedCompactTimeRange(group.startedAt, group.endedAt, effectiveLanguage);
                                        const groupDuration = formatLocalizedShortDurationFromSeconds(group.durationSeconds, effectiveLanguage);
                                        const groupTitle = classificationActivityLabel(group.segments[0]);
                                        const sliceCount = group.segments.length;
                                        return (
                                          <div key={group.id} className="classification-panel-view__capture-slice" role="listitem" aria-label={sliceCount > 1 ? t("classification.captureSliceGroupAria", { index: index + 1, title: groupTitle, range: groupRange, duration: groupDuration, count: sliceCount }) : t("classification.captureSliceAria", { index: index + 1, title: groupTitle, range: groupRange, duration: groupDuration })}>
                                            <span className="classification-panel-view__capture-slice-time">
                                              {groupRange}
                                              {sliceCount > 1 ? <span className="classification-panel-view__capture-slice-count"> · {t("classification.captureSliceCount", { count: sliceCount })}</span> : null}
                                            </span>
                                            <strong className="classification-panel-view__capture-slice-duration">{groupDuration}</strong>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>
                                </div>
                              );
                            })() : null}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </>
              ) : (
                <div className="classification-panel-view__empty">
                  <span className="label-mono">{t("classification.activityDetails")}</span>
                  <strong>{t("classification.selectSourceTitle")}</strong>
                  <p>{t("classification.selectSourceDetail")}</p>
                  {firstSourceKey ? (
                    <div className="classification-panel-view__empty-actions">
                      <button type="button" className="app-btn app-btn--secondary" onClick={() => onSourceSelect(firstSourceKey)}>{t("classification.openFirstSource")}</button>
                    </div>
                  ) : null}
                </div>
              )}
            </section>
          </div>
        </section>
      ) : (
        <section className="classification-panel-view classification-panel-view--empty-state" aria-label={t("classification.panelAria")}>
          <div className="classification-panel-view__empty classification-panel-view__empty--full">
            <span className="label-mono">{t("classification.emptyLabel")}</span>
            <strong>{t("classification.noDataTitle")}</strong>
            <p>{t("classification.noDataDetail")}</p>
            <div className="classification-panel-view__empty-actions">
              {!isCurrentClassificationRange ? <button type="button" className="app-btn app-btn--secondary" onClick={onTodayClassificationRange}>{t("classification.today")}</button> : null}
              <button type="button" className="app-btn app-btn--secondary" onClick={() => onRangeChange(alternateRange)}>{t("classification.showRange", { range: t(alternateRange === "Day" ? "common.day" : "common.week") })}</button>
            </div>
          </div>
        </section>
      )}
      {renderClassificationCorrectionPopover()}
      {sourceActions && typeof document !== "undefined" ? createPortal(
        <AnchoredPresence>{sourceMenu && menuSource ? (
          <ClassificationSourceMenu
            key={sourceMenu.sourceKey}
            sourceLabel={menuSource.label}
            anchor={sourceMenu.anchor}
            focusFirst={sourceMenu.focusFirst}
            currentCategory={selectedClassificationBreakdown?.category ?? "unknown"}
            currentProductivity={menuSource.productivityMix.length === 1 ? menuSource.productivityMix[0]!.productivity : null}
            scope={menuScope}
            onChange={(change) => reclassifySource(menuSource, change)}
            onDelete={() => openSourceDelete(menuSource)}
            onClose={closeSourceMenu}
          />
        ) : null}</AnchoredPresence>,
        document.body,
      ) : null}
      <ModalPresence>
        {sourceDelete ? (
          <ClassificationSourceDeleteDialog
            key={classifySourceKey(sourceDelete.source)}
            sourceLabel={sourceDelete.source.label}
            icon={sourceIcon(sourceDelete.source, 24)}
            rangeLabel={classificationDateLabel}
            recordCount={sourceDelete.scope.localCount}
            syncedCount={sourceDelete.scope.syncedCount}
            durationLabel={formatLocalizedShortDurationFromSeconds(sourceDelete.source.totalSeconds, effectiveLanguage)}
            exclusion={sourceDelete.scope.exclusion}
            deleting={sourceDeleting}
            error={sourceDeleteError}
            onCancel={closeSourceDelete}
            onConfirm={(choice) => void confirmSourceDelete(choice)}
          />
        ) : null}
      </ModalPresence>
      {sourceNotice ? (
        <ClassificationSourceNotice key={sourceNotice.key} notice={sourceNotice} onDismiss={() => setSourceNotice(null)} />
      ) : null}
    </div>
  );
}
