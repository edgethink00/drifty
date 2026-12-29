import { useLocalization } from "../localization/LocalizationContext";
import { LockIcon, ToggleRow } from "./TeamSharingPolicyEditor";
import type { TeamConfirmedReach } from "./teamConfirmedTime";

export type TeamConfirmedReachChoice = { readonly reach: TeamConfirmedReach; readonly memberSummary: boolean };

/** Who sees the time people send. */
export function TeamConfirmedReachForm({ value, onChange, disabled = false, idPrefix }: {
  readonly value: TeamConfirmedReachChoice;
  readonly onChange: (value: TeamConfirmedReachChoice) => void;
  readonly disabled?: boolean;
  readonly idPrefix: string;
}): JSX.Element {
  const { t } = useLocalization();
  const options = [
    { reach: "member_daily" as const, title: t("team.confirmed.reach.people"), hint: t("team.confirmed.reach.peopleHint") },
    { reach: "team" as const, title: t("team.confirmed.reach.team"), hint: t("team.confirmed.reach.teamHint") },
  ];
  return (
    <div className="team-reach">
      <div className="team-reach__options" role="radiogroup" aria-label={t("team.confirmed.create.reach")}>
        {options.map((option) => (
          <label key={option.reach} className={"team-reach__option" + (value.reach === option.reach ? " is-selected" : "") + (disabled ? " is-disabled" : "")}>
            <input
              type="radio"
              name={idPrefix + "-reach"}
              checked={value.reach === option.reach}
              disabled={disabled}
              onChange={() => onChange({ ...value, reach: option.reach })}
            />
            <span className="team-reach__copy">
              <strong>{option.title}</strong>
              <span>{option.hint}</span>
            </span>
          </label>
        ))}
      </div>
      <div className="team-policy__members team-policy__toggles">
        <ToggleRow
          id={idPrefix + "-summary"}
          title={t("team.confirmed.summary")}
          hint={t("team.confirmed.summaryHint")}
          checked={value.memberSummary}
          disabled={disabled}
          onChange={(memberSummary) => onChange({ ...value, memberSummary })}
        />
      </div>
    </div>
  );
}

/** What holds in every confirm-first team, whatever its admins choose. */
export function TeamConfirmedRules(): JSX.Element {
  const { t } = useLocalization();
  return (
    <ul className="team-policy-summary__notes">
      <li>{t("team.confirmed.rule.confirm")}</li>
      <li>{t("team.confirmed.rule.pause")}</li>
      <li className="team-policy-summary__private"><LockIcon />{t("team.confirmed.rule.private")}</li>
    </ul>
  );
}

/** Read by invitees before they join and by members in Settings. */
export function TeamConfirmedSummary({ reach, memberSummary }: TeamConfirmedReachChoice): JSX.Element {
  const { t } = useLocalization();
  return (
    <div className="team-policy-summary">
      <dl className="team-policy-summary__list">
        <div className="team-policy-summary__row">
          <dt>{t("team.confirmed.join.reach")}</dt>
          <dd>{t(reach === "team" ? "team.confirmed.join.reachTeam" : "team.confirmed.join.reachPeople")}</dd>
        </div>
        <div className="team-policy-summary__row">
          <dt>{t("team.policy.membersTitle")}</dt>
          <dd>{t(memberSummary ? "team.policy.memberSummaryOn" : "team.policy.memberSummaryOff")}</dd>
        </div>
      </dl>
      <TeamConfirmedRules />
    </div>
  );
}
