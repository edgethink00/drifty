import { useLocalization } from "../localization/LocalizationContext";
import { TeamCard } from "./TeamFocusParts";

/** Why the project panels have nothing to chart: no team project yet, or none of this period's time is in one. */
export type TeamProjectGap = "noProjects" | "noTime";

export const TEAM_PROJECT_GAP_COPY = {
  noProjects: { title: "team.noProjects.title", body: "team.noProjects.body", focusLine: "team.noProjects.focusLine", action: "team.start.projectsAction" },
  noTime: { title: "team.noTime.title", body: "team.noTime.body", focusLine: "team.noTime.focusLine", action: "team.start.projectsOpen" },
} as const;

type GapProps = {
  readonly gap: TeamProjectGap;
  readonly onCreate?: () => void;
  readonly onOpenProjects?: () => void;
};

function useGapAction({ gap, onCreate, onOpenProjects }: GapProps) {
  const { t } = useLocalization();
  return gap === "noProjects"
    ? onCreate ? { label: t("team.start.projectsAction"), run: onCreate } : null
    : onOpenProjects ? { label: t("team.start.projectsOpen"), run: onOpenProjects } : null;
}

/**
 * Candidate A (and C once its steps are done): the project panel keeps its
 * frame and title and says why it has nothing to chart, in the left-aligned
 * empty state Classification uses, with one action.
 */
export function TeamNoProjectsCard(props: GapProps): JSX.Element {
  const { t } = useLocalization();
  const action = useGapAction(props);
  const copy = TEAM_PROJECT_GAP_COPY[props.gap];
  return (
    <TeamCard id="team-no-projects-heading" title={t("team.focus.workedOn")} className="team-no-projects">
      <div className="team-no-projects__body">
        <strong>{t(copy.title)}</strong>
        <p>{t(copy.body)}</p>
        {action ? <button type="button" className="app-btn app-btn--secondary app-btn--compact" onClick={action.run}>{action.label}</button> : null}
      </div>
    </TeamCard>
  );
}

/** Candidate B beside shared focus: a short note in the chart's own heading. */
export function TeamNoProjectsHint(props: GapProps): JSX.Element {
  const { t } = useLocalization();
  const action = useGapAction(props);
  return (
    <span className="team-no-projects-hint">
      <span>{t(TEAM_PROJECT_GAP_COPY[props.gap].focusLine)}</span>
      {action ? <button type="button" className="team-no-projects-hint__action" onClick={action.run}>{action.label}</button> : null}
    </span>
  );
}
