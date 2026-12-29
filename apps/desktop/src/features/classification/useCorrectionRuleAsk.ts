import { useCallback, useMemo, useRef, useState } from "react";
import type { ClassificationRule, ClassificationRuleInput } from "@drifty/domain";
import { trackerClient } from "../../lib/api/trackerClient";
import { correctionRuleAskFor, correctionRuleInput, declineCorrectionRule } from "./correctionRuleAsk";
import type { CorrectionRuleAskController, CorrectionRuleAskState } from "./CorrectionRuleAskCard";

export function useCorrectionRuleAsk({ enabled, rules, saveRule, removeRule }: {
  readonly enabled: boolean;
  readonly rules: readonly ClassificationRule[];
  readonly saveRule: (input: ClassificationRuleInput) => Promise<boolean>;
  readonly removeRule: (rule: ClassificationRule) => Promise<void>;
}) {
  const [state, setState] = useState<CorrectionRuleAskState | null>(null);
  const sequence = useRef(0);
  const replaced = useRef<ClassificationRule | null>(null);

  const offer = useCallback((values: Parameters<typeof correctionRuleAskFor>[0]) => {
    const ask = enabled ? correctionRuleAskFor(values, rules) : null;
    // Category, then productivity: the second pick updates the open question.
    setState(ask ? { id: ++sequence.current, ask, phase: "asking" } : null);
  }, [enabled, rules]);

  const accept = useCallback(async () => {
    if (!state || state.phase === "saving") return;
    const input = correctionRuleInput(state.ask);
    const matches = (rule: ClassificationRule) => rule.targetKind === input.targetKind && rule.matchScope !== "detail"
      && rule.targetValue.toLocaleLowerCase() === input.targetValue.toLocaleLowerCase();
    replaced.current = rules.find(matches) ?? null;
    setState({ ...state, phase: "saving" });
    const saved = await saveRule(input);
    const savedRule = saved ? (await trackerClient.getClassificationRules()).find(matches) : undefined;
    setState((current) => current?.id === state.id ? { ...current, phase: saved ? "done" : "failed", savedRule } : current);
  }, [rules, saveRule, state]);

  const undo = useCallback(async () => {
    if (!state?.savedRule) return;
    const previous = replaced.current;
    if (previous) await saveRule(previous); else await removeRule(state.savedRule);
    setState(null);
  }, [removeRule, saveRule, state]);

  const dismiss = useCallback(() => setState(null), []);
  const decline = useCallback(() => {
    if (state) declineCorrectionRule(state.ask.key);
    setState(null);
  }, [state]);

  const controller = useMemo<CorrectionRuleAskController>(() => ({
    state, accept: () => void accept(), decline, undo: () => void undo(), dismiss,
  }), [accept, decline, dismiss, state, undo]);
  return { controller, offer, clear: dismiss };
}
