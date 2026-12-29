import { useState, type ReactNode } from "react";

import { useLocalization } from "../localization/LocalizationContext";
import { TeamConfirmedReachForm, TeamConfirmedRules, type TeamConfirmedReachChoice } from "./TeamConfirmedReach";

/** Creating a team whose people confirm first: its name, then who sees what they send. */
export function TeamConfirmedCreate({ name, onNameChange, busy, error, onCancel, escapeHint, onCreate, onCreated, onDone }: {
  readonly name: string;
  readonly onNameChange: (name: string) => void;
  readonly busy: boolean;
  readonly error: string | null;
  readonly onCancel: () => void;
  readonly escapeHint?: ReactNode;
  readonly onCreate: (input: { readonly organizationName: string } & TeamConfirmedReachChoice) => Promise<boolean>;
  readonly onCreated: () => void;
  /** Closes the dialog after a team was made but something after it failed. */
  readonly onDone: () => void;
}): JSX.Element {
  const { t } = useLocalization();
  const [step, setStep] = useState<"name" | "reach">("name");
  const [choice, setChoice] = useState<TeamConfirmedReachChoice>({ reach: "member_daily", memberSummary: true });
  // Once the team exists it is never created again from here, even if a later step failed.
  const [created, setCreated] = useState(false);
  const ready = name.trim().length > 0;
  const next = async () => {
    if (!ready || busy || created) return;
    if (step === "name") {
      setStep("reach");
      return;
    }
    if (await onCreate({ organizationName: name.trim(), ...choice })) {
      setCreated(true);
      onCreated();
    }
  };
  const steps = [{ id: "name", label: t("team.create.step.name") }, { id: "reach", label: t("team.confirmed.create.reach") }] as const;
  return (
    <div className="team-wizard">
      <ol className="team-steps" aria-label={t("team.create.stepsAria")}>
        {steps.map((item, index) => {
          const done = step === "reach" && index === 0;
          return (
            <li key={item.id} className={"team-steps__item" + (done ? " is-done" : item.id === step ? " is-current" : "")} aria-current={item.id === step ? "step" : undefined}>
              <span className="team-steps__num" aria-hidden="true">{done ? "✓" : index + 1}</span>
              <span>{item.label}</span>
            </li>
          );
        })}
      </ol>
      <div className="team-wizard__body">
        {step === "name" ? (
          <div className="team-modal__field">
            <span className="label-mono">{t("team.add.name")}</span>
            <input
              className="settings-input"
              placeholder={t("team.add.namePlaceholder")}
              value={name}
              maxLength={120}
              aria-label={t("team.add.name")}
              autoFocus
              onChange={(event) => onNameChange(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) void next(); }}
            />
            <p className="team-modal__hint">{t("team.create.nameHint")}</p>
          </div>
        ) : (
          <>
            <p className="team-wizard__intro">{t("team.confirmed.create.intro")}</p>
            <TeamConfirmedReachForm value={choice} onChange={setChoice} disabled={busy} idPrefix="team-create" />
            <TeamConfirmedRules />
          </>
        )}
        {error ? <p className="team-message team-message--error" role="alert">{error}</p> : null}
      </div>
      <div className="modal-foot team-modal__actions team-wizard__actions">
        {step === "name" || created
          ? <button type="button" className="modal-btn modal-btn--ghost" onClick={created ? onDone : onCancel}>{created ? t("team.create.done") : t("common.cancel")}{created ? null : escapeHint}</button>
          : <button type="button" className="modal-btn modal-btn--ghost" disabled={busy} onClick={() => setStep("name")}>{t("team.create.back")}</button>}
        {created ? null : (
          <button type="button" className="modal-btn modal-btn--primary" disabled={!ready || busy} aria-busy={busy || undefined} onClick={() => void next()}>
            {step === "reach" ? t("team.add.create") : t("team.create.next")}
          </button>
        )}
      </div>
    </div>
  );
}
