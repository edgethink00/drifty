import { useLocalization } from "../localization/LocalizationContext";
import { TeamCard } from "./TeamFocusParts";

/** Why the project panels have nothing to chart: no team project yet, or none of this period's time is in one. */
export type TeamProjectGap = "noProjects" | "noTime";

const GAP_COPY = {
  noProjects: { title: "team.noProjects.title", body: "team.noProjects.body", action: "team.start.projectsAction" },
  noTime: { title: "team.noTime.title", body: "team.noTime.body", action: "team.start.projectsOpen" },
} as const;

/**
 * In the project panel's place while there is no project time to chart
 * (owner decision 2026-12-03): the panel keeps its frame and title and says
 * why, in the left-aligned empty state Classification uses, with one action.
 * An empty ring and a repeated "no activity" line read as a fault.
 */
export function TeamNoProjectsCard({ gap, onCreate, onOpenProjects }: {
  readonly gap: TeamProjectGap;
  readonly onCreate?: () => void;
  readonly onOpenProjects?: () => void;
}): JSX.Element {
  const { t } = useLocalization();
  const copy = GAP_COPY[gap];
  const run = gap === "noProjects" ? onCreate : onOpenProjects;
  return (
    <TeamCard id="team-no-projects-heading" title={t("team.focus.workedOn")} className="team-no-projects">
      <div className="team-no-projects__body">
        <strong>{t(copy.title)}</strong>
        <p>{t(copy.body)}</p>
        {run ? <button type="button" className="app-btn app-btn--secondary app-btn--compact" onClick={run}>{t(copy.action)}</button> : null}
      </div>
    </TeamCard>
  );
}

