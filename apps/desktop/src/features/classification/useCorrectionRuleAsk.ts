import { useCallback, useMemo, useRef, useState } from "react";
import type { ClassificationRule, ClassificationRuleInput } from "@drifty/domain";
import { trackerClient } from "../../lib/api/trackerClient";
import { correctionRuleAskFor, correctionRuleInput, declineCorrectionRule, type CorrectionRuleAskVariant } from "./correctionRuleAsk";
import type { CorrectionRuleAskController, CorrectionRuleAskState } from "./CorrectionRuleAskCard";

export function useCorrectionRuleAsk({ variant, rules, saveRule, removeRule }: {
  readonly variant: CorrectionRuleAskVariant | null;
  readonly rules: readonly ClassificationRule[];
  readonly saveRule: (input: ClassificationRuleInput) => Promise<boolean>;
  readonly removeRule: (rule: ClassificationRule) => Promise<void>;
}) {
  const [state, setStateValue] = useState<CorrectionRuleAskState | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const stateRef = useRef(state);
  const setState = useCallback((next: CorrectionRuleAskState | null) => { stateRef.current = next; setStateValue(next); }, []);
  const sequence = useRef(0);
  const replaced = useRef<ClassificationRule | null>(null);
  const isSwitch = variant === "switch";

  const apply = useCallback(async (target: CorrectionRuleAskState, keepReplaced = false) => {
    const input = correctionRuleInput(target.ask);
    const matches = (rule: ClassificationRule) => rule.targetKind === input.targetKind && rule.matchScope !== "detail"
      && rule.targetValue.toLocaleLowerCase() === input.targetValue.toLocaleLowerCase();
    if (!keepReplaced) replaced.current = rules.find(matches) ?? null;
    setState({ ...target, phase: "saving" });
    const saved = await saveRule(input);
    const savedRule = saved ? (await trackerClient.getClassificationRules()).find(matches) : undefined;
    if (stateRef.current?.id === target.id) setState({ ...target, phase: saved ? "done" : "failed", savedRule });
  }, [rules, saveRule, setState]);

  const offer = useCallback((values: Parameters<typeof correctionRuleAskFor>[0]) => {
    const ask = variant ? correctionRuleAskFor(values, rules, isSwitch ? new Set() : undefined) : null;
    const previous = stateRef.current;
    // Category, then productivity: the second pick updates the open question.
    const next: CorrectionRuleAskState | null = ask ? { id: ++sequence.current, ask, phase: "asking" } : null;
    // A switch that is already on follows the values above it.
    const following = isSwitch && previous?.phase === "done" && previous.ask.key === ask?.key;
    if (next && following) void apply(next, true);
    else setState(next);
  }, [apply, isSwitch, rules, setState, variant]);

  const accept = useCallback(() => {
    if (state && state.phase !== "saving") void apply(state);
  }, [apply, state]);

  const undo = useCallback(async () => {
    if (!state?.savedRule) return;
    const previous = replaced.current;
    if (previous) await saveRule(previous); else await removeRule(state.savedRule);
    setState(isSwitch ? { ...state, phase: "asking", savedRule: undefined } : null);
  }, [isSwitch, removeRule, saveRule, setState, state]);

  const dismiss = useCallback(() => setState(null), [setState]);
  const decline = useCallback(() => {
    if (state) declineCorrectionRule(state.ask.key);
    setState(null);
  }, [setState, state]);

  const controller = useMemo<CorrectionRuleAskController>(() => ({
    state, variant, accept, decline, undo: () => void undo(), dismiss, previewing, setPreviewing,
  }), [accept, decline, dismiss, previewing, state, undo, variant]);
  return { controller, offer, clear: dismiss };
}
