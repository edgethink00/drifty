import { useCallback, useEffect, useRef, useState } from "react";
import type {
  ClassificationRule,
  ClassificationRuleApplyResult,
  ClassificationRuleInput,
  ClassificationRuleTargetKind,
} from "@drifty/domain";
import type { LocalizationController } from "../localization/LocalizationContext";
import { trackerClient } from "../../lib/api/trackerClient";
import { afterNextTrackerDatabaseRead, isRecoverableTrackerReadError, TRACKER_DATABASE_READ_RETRY_DELAYS_MS } from "../../lib/api/trackerErrors";
import { toErrorMessage } from "../../lib/formatting";
import { normalizeClassificationRuleTarget } from "./classificationViewData";
import { PROJECT_RULE_DEFINITIONS_SYNCED_EVENT, type ProjectRuleDefinitionsSyncedDetail } from "../device-sync/projectRuleSyncEvent";

type UseClassificationRulesControllerInput = {
  readonly managerOpen: boolean;
  readonly t: LocalizationController["t"];
  readonly onRefreshSelectedDay: () => Promise<unknown>;
};

type UseClassificationRulesControllerResult = {
  readonly classificationRuleApplyResult: ClassificationRuleApplyResult | null;
  readonly classificationRuleDeletingId: string | null;
  readonly classificationRuleMessage: string | null;
  readonly classificationRuleSavingKind: ClassificationRuleTargetKind | null;
  readonly classificationRules: ClassificationRule[];
  readonly classificationRulesError: string | null;
  readonly classificationRulesLoading: boolean;
  readonly handleDeleteClassificationRule: (rule: ClassificationRule) => Promise<void>;
  readonly handleToggleClassificationRule: (rule: ClassificationRule, enabled: boolean) => Promise<void>;
  readonly loadClassificationRules: () => Promise<void>;
  readonly saveClassificationRule: (input: ClassificationRuleInput) => Promise<boolean>;
};

export function useClassificationRulesController({
  managerOpen,
  t,
  onRefreshSelectedDay,
}: UseClassificationRulesControllerInput): UseClassificationRulesControllerResult {
  const [classificationRules, setClassificationRules] = useState<ClassificationRule[]>([]);
  const [classificationRulesLoading, setClassificationRulesLoading] = useState(false);
  const [classificationRulesError, setClassificationRulesError] = useState<string | null>(null);
  const [classificationRuleMessage, setClassificationRuleMessage] = useState<string | null>(null);
  const [classificationRuleSavingKind, setClassificationRuleSavingKind] = useState<ClassificationRuleTargetKind | null>(null);
  const [classificationRuleDeletingId, setClassificationRuleDeletingId] = useState<string | null>(null);
  const [classificationRuleApplyResult, setClassificationRuleApplyResult] = useState<ClassificationRuleApplyResult | null>(null);
  const activeLoad = useRef<{ retryTimer?: number; stopRecovery?: () => void } | null>(null);

  const cancelLoad = useCallback(() => {
    window.clearTimeout(activeLoad.current?.retryTimer);
    activeLoad.current?.stopRecovery?.();
    activeLoad.current = null;
  }, []);

  const loadClassificationRules = useCallback(async () => {
    cancelLoad();
    const load: { retryTimer?: number; stopRecovery?: () => void } = {};
    activeLoad.current = load;
    setClassificationRulesLoading(true);
    setClassificationRulesError(null);

    async function readRules(retryIndex: number) {
      if (activeLoad.current !== load) return;
      try {
        const rules = await trackerClient.getClassificationRules();
        if (activeLoad.current !== load) return;
        setClassificationRules(rules);
        setClassificationRulesError(null);
      } catch (error) {
        if (activeLoad.current !== load) return;
        setClassificationRulesError(toErrorMessage(error));
        const delayMs = TRACKER_DATABASE_READ_RETRY_DELAYS_MS[retryIndex];
        if (delayMs !== undefined && isRecoverableTrackerReadError(error)) {
          load.retryTimer = window.setTimeout(() => void readRules(retryIndex + 1), delayMs);
        } else if (retryIndex <= TRACKER_DATABASE_READ_RETRY_DELAYS_MS.length) {
          // The timed retries are over. Read once more when the tracker answers.
          load.stopRecovery = afterNextTrackerDatabaseRead(error, () => void readRules(TRACKER_DATABASE_READ_RETRY_DELAYS_MS.length + 1));
        }
      } finally {
        if (activeLoad.current === load) setClassificationRulesLoading(false);
      }
    }

    await readRules(0);
  }, [cancelLoad]);

  const saveClassificationRule = useCallback(async (input: ClassificationRuleInput) => {
    cancelLoad();
    setClassificationRulesLoading(false);
    setClassificationRuleSavingKind(input.targetKind);
    setClassificationRulesError(null);
    setClassificationRuleMessage(null);
    setClassificationRuleApplyResult(null);
    try {
      if (!normalizeClassificationRuleTarget(input.targetKind, input.targetValue)) {
        throw new Error(t("classification.rules.addRowDescription"));
      }
      const saved = await trackerClient.saveClassificationRule(input);
      if (!saved) throw new Error("The classification could not be saved. Try again.");
      const applyResult = await trackerClient.applyClassificationRules();
      setClassificationRuleApplyResult(input.enabled === false ? null : await savedRuleApplyResult(input, applyResult));
      setClassificationRuleMessage(t("classification.rules.saved"));
      setClassificationRules(await trackerClient.getClassificationRules());
      await onRefreshSelectedDay();
      return true;
    } catch (nextError) {
      setClassificationRulesError(toErrorMessage(nextError));
      return false;
    } finally {
      setClassificationRuleSavingKind(null);
    }
  }, [cancelLoad, onRefreshSelectedDay, t]);

  const handleToggleClassificationRule = useCallback(async (rule: ClassificationRule, enabled: boolean) => {
    await saveClassificationRule({
      id: rule.id,
      targetKind: rule.targetKind,
      targetValue: rule.targetValue,
      matchScope: rule.matchScope,
      detailKind: rule.detailKind ?? null,
      detailValue: rule.detailValue ?? null,
      category: rule.category,
      productivity: rule.productivity,
      enabled,
      confidence: rule.confidence ?? null,
    });
  }, [saveClassificationRule]);

  const handleDeleteClassificationRule = useCallback(async (rule: ClassificationRule) => {
    cancelLoad();
    setClassificationRulesLoading(false);
    setClassificationRuleDeletingId(rule.id);
    setClassificationRulesError(null);
    setClassificationRuleMessage(null);
    setClassificationRuleApplyResult(null);
    try {
      await trackerClient.deleteClassificationRule(rule.id);
      setClassificationRuleMessage(t("classification.rules.removed"));
      setClassificationRules(await trackerClient.getClassificationRules());
      await onRefreshSelectedDay();
    } catch (nextError) {
      setClassificationRulesError(toErrorMessage(nextError));
    } finally {
      setClassificationRuleDeletingId(null);
    }
  }, [cancelLoad, onRefreshSelectedDay, t]);

  useEffect(() => {
    void loadClassificationRules();
    return cancelLoad;
  }, [cancelLoad, loadClassificationRules]);

  // Device sync can bring rules from another device; they are already applied.
  useEffect(() => {
    const reload = (event: Event) => {
      if (!(event as CustomEvent<ProjectRuleDefinitionsSyncedDetail>).detail?.rules) return;
      void loadClassificationRules();
      void onRefreshSelectedDay();
    };
    window.addEventListener(PROJECT_RULE_DEFINITIONS_SYNCED_EVENT, reload);
    return () => window.removeEventListener(PROJECT_RULE_DEFINITIONS_SYNCED_EVENT, reload);
  }, [loadClassificationRules, onRefreshSelectedDay]);

  useEffect(() => {
    if (!managerOpen) return;
    void loadClassificationRules();
  }, [loadClassificationRules, managerOpen]);

  return {
    classificationRuleApplyResult,
    classificationRuleDeletingId,
    classificationRuleMessage,
    classificationRuleSavingKind,
    classificationRules,
    classificationRulesError,
    classificationRulesLoading,
    handleDeleteClassificationRule,
    handleToggleClassificationRule,
    loadClassificationRules,
    saveClassificationRule,
  };
}

/**
 * What saving did for this one rule. Applying re-runs every enabled rule, so
 * its totals also count records other rules hold; asking the rule preview again
 * once applied gives this rule's own records, the number its edit form showed
 * before saving. Without that answer the totals are shown as before. A rule
 * saved off applies to nothing, so it reports no count.
 */
async function savedRuleApplyResult(input: ClassificationRuleInput, applyResult: ClassificationRuleApplyResult): Promise<ClassificationRuleApplyResult> {
  const preview = await Promise.resolve().then(() => trackerClient.previewClassificationRule(input)).catch(() => null);
  if (!preview) return applyResult;
  return { matchedCount: preview.matchedCount + preview.manualCount, appliedCount: preview.matchedCount, skippedCount: preview.manualCount };
}
