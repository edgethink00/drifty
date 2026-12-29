import { createContext, useContext, useEffect, useState } from "react";
import type { ClassificationRule } from "@drifty/domain";
import { NoticeAction, NoticeCard } from "../../components/NoticeCard";
import { Toggle } from "../../components/Toggle";
import { useFloatingNotice } from "../../components/useFloatingNotice";
import { trackerClient } from "../../lib/api/trackerClient";
import { useLocalization } from "../localization/LocalizationContext";
import { localizedCategoryLabel, localizedProductivityLabel } from "../localization/activityTranslations";
import { correctionRuleInput, type CorrectionRuleAsk, type CorrectionRuleAskVariant } from "./correctionRuleAsk";
import { correctionRuleAskCopy } from "./correctionRuleAskCopy";
import "./correction-rule-ask.css";

export type CorrectionRuleAskState = {
  readonly id: number;
  readonly ask: CorrectionRuleAsk;
  readonly phase: "asking" | "saving" | "done" | "failed";
  readonly savedRule?: ClassificationRule;
};

export type CorrectionRuleAskController = {
  readonly state: CorrectionRuleAskState | null;
  readonly accept: () => void;
  readonly decline: () => void;
  readonly undo: () => void;
  readonly dismiss: () => void;
  readonly variant: CorrectionRuleAskVariant | null;
  /** The cells the rule would change are lit on the calendar. */
  readonly previewing: boolean;
  readonly setPreviewing: (previewing: boolean) => void;
};

/** Null unless the question belongs in the activity panel. */
export const CorrectionRuleAskPanelContext = createContext<CorrectionRuleAskController | null>(null);

function useAskCopy(state: CorrectionRuleAskState) {
  const { effectiveLanguage, t } = useLocalization();
  const { ask } = state;
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    let current = true;
    // Counted while asking and kept, so the answer reports the number the question showed.
    void trackerClient.previewClassificationRule(correctionRuleInput(ask))
      .then((preview) => { if (current) setCount(preview.matchedCount); })
      .catch(() => { if (current) setCount(0); });
    return () => { current = false; };
  }, [ask]);
  return {
    ready: count !== null,
    copy: correctionRuleAskCopy(ask, localizedCategoryLabel(ask.category, t), localizedProductivityLabel(ask.productivity, t), count ?? 0, effectiveLanguage === "ko"),
  };
}

export function CorrectionRuleAskPanel({ segmentIds }: { readonly segmentIds: readonly string[] }) {
  const controller = useContext(CorrectionRuleAskPanelContext);
  const state = controller?.state;
  if (!controller || !state || !state.ask.segmentIds.some((id) => segmentIds.includes(id))) return null;
  return <PanelQuestion key={state.id} controller={controller} state={state} />;
}

/** The rule as one more row under the values it repeats: on is always, off is only this once. */
export function CorrectionRuleSwitch({ segmentIds }: { readonly segmentIds: readonly string[] }) {
  const controller = useContext(CorrectionRuleAskPanelContext);
  const state = controller?.state;
  if (!controller || !state || !state.ask.segmentIds.some((id) => segmentIds.includes(id))) return null;
  return <SwitchRow key={state.ask.key} controller={controller} state={state} />;
}

function SwitchRow({ controller, state }: { readonly controller: CorrectionRuleAskController; readonly state: CorrectionRuleAskState }) {
  const { copy, ready } = useAskCopy(state);
  const { setPreviewing } = controller;
  useEffect(() => () => setPreviewing(false), [setPreviewing]);
  if (!ready) return null;
  const on = state.phase === "done" || state.phase === "saving";
  return (
    <div
      className="correction-rule-switch"
      data-on={on}
      onPointerEnter={() => setPreviewing(true)}
      onPointerLeave={() => setPreviewing(false)}
      onFocus={() => setPreviewing(true)}
      onBlur={() => setPreviewing(false)}
    >
      <span>
        <strong>{copy.always}</strong>
        {state.phase === "failed" ? <small role="alert">{copy.failed}</small> : copy.past ? <small>{copy.past}</small> : null}
      </span>
      <Toggle checked={on} disabled={state.phase === "saving"} ariaLabel={copy.always} onChange={(next) => { if (next) controller.accept(); else controller.undo(); }} />
    </div>
  );
}

function PanelQuestion({ controller, state }: { readonly controller: CorrectionRuleAskController; readonly state: CorrectionRuleAskState }) {
  const { copy, ready } = useAskCopy(state);
  if (!ready) return null;
  const done = state.phase === "done";
  return (
    <div className="correction-rule-ask" data-phase={state.phase} role="status">
      <strong>{done ? copy.done : copy.question}</strong>
      {(done ? copy.doneReach : copy.reach) ? <p>{done ? copy.doneReach : copy.reach}</p> : null}
      {state.phase === "failed" ? <p role="alert">{copy.failed}</p> : null}
      <div className="correction-rule-ask__actions">
        {done
          ? <NoticeAction icon="undo" onClick={controller.undo}>{copy.undo}</NoticeAction>
          : <>
            <NoticeAction primary disabled={state.phase === "saving"} onClick={controller.accept}>{copy.accept}</NoticeAction>
            <NoticeAction disabled={state.phase === "saving"} onClick={controller.decline}>{copy.decline}</NoticeAction>
          </>}
      </div>
    </div>
  );
}

export function CorrectionRuleAskNotice({ controller, state }: { readonly controller: CorrectionRuleAskController; readonly state: CorrectionRuleAskState }) {
  const { copy, ready } = useAskCopy(state);
  return ready ? <NoticeQuestion key={state.phase === "done" ? "done" : "asking"} controller={controller} state={state} copy={copy} /> : null;
}

function NoticeQuestion({ controller, state, copy }: {
  readonly controller: CorrectionRuleAskController;
  readonly state: CorrectionRuleAskState;
  readonly copy: ReturnType<typeof correctionRuleAskCopy>;
}) {
  const done = state.phase === "done";
  const floating = useFloatingNotice(controller.dismiss, done ? 5_000 : 12_000);
  return (
    <NoticeCard
      tone={done ? "ok" : "soft"}
      icon={done ? "check" : "spark"}
      title={done ? copy.done : copy.question}
      detail={state.phase === "failed" ? copy.failed : (done ? copy.doneReach : copy.reach) ?? undefined}
      floating={floating}
    >
      {done
        ? <NoticeAction icon="undo" onClick={controller.undo}>{copy.undo}</NoticeAction>
        : <>
          <NoticeAction primary disabled={state.phase === "saving"} onClick={controller.accept}>{copy.accept}</NoticeAction>
          <NoticeAction disabled={state.phase === "saving"} onClick={() => { controller.decline(); }}>{copy.decline}</NoticeAction>
        </>}
    </NoticeCard>
  );
}
