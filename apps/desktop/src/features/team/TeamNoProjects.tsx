import { useLocalization } from "../localization/LocalizationContext";
import { donutArcPath } from "../../lib/donutArcPath";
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
export function TeamNoProjectsCard({ gap, onCreate, onOpenProjects, ring = false }: {
  readonly gap: TeamProjectGap;
  readonly onCreate?: () => void;
  readonly onOpenProjects?: () => void;
  /** Candidate: the share dial's empty track beside the words, where the ring and its legend go. */
  readonly ring?: boolean;
}): JSX.Element {
  const { t } = useLocalization();
  const copy = GAP_COPY[gap];
  const run = gap === "noProjects" ? onCreate : onOpenProjects;
  const body = (
      <div className="team-no-projects__body">
        <strong>{t(copy.title)}</strong>
        <p>{t(copy.body)}</p>
        {run ? <button type="button" className="app-btn app-btn--secondary app-btn--compact" onClick={run}>{t(copy.action)}</button> : null}
      </div>
  );
  return (
    <TeamCard id="team-no-projects-heading" title={t("team.focus.workedOn")} className={"team-no-projects" + (ring ? " team-no-projects--ring" : "")}>
      {ring ? (
        <div className="projects-share__pair team-no-projects__pair">
          <div className="projects-share__dial" aria-hidden="true">
            <svg viewBox="0 0 100 100"><path className="projects-share__track" d={donutArcPath(50, 50, 40, 0, 1)} /></svg>
          </div>
          {body}
        </div>
      ) : body}
    </TeamCard>
  );
}


/** Candidates with the words on the left: the share panel keeps only its ring's place. */
export function TeamGapRing({ variant }: { readonly variant: "bare" | "caption" | "dashed" }): JSX.Element {
  const { t } = useLocalization();
  return (
    <TeamCard id="team-gap-ring-heading" title={t("team.focus.workedOn")} className={"team-no-projects team-gap-ring team-gap-ring--" + variant}>
      <div className="projects-share__pair team-no-projects__pair">
        <div className="projects-share__dial" aria-hidden="true">
          <svg viewBox="0 0 100 100"><path className="projects-share__track" d={donutArcPath(50, 50, 40, 0, 1)} /></svg>
        </div>
        {variant === "caption" ? <p className="team-gap-ring__caption">{t("team.noProjects.ringCaption")}</p> : <span />}
      </div>
    </TeamCard>
  );
}

/** Candidate: the day chart's panel carries the words and the action. */
export function TeamGapMessagePanel({ gap, onCreate, onOpenProjects, title }: GapPanelProps & { readonly title: string }): JSX.Element {
  const { t } = useLocalization();
  const copy = GAP_COPY[gap];
  const run = gap === "noProjects" ? onCreate : onOpenProjects;
  return (
    <TeamCard id="team-byday-heading" title={title} className="team-card--chart team-no-projects">
      <div className="team-no-projects__body">
        <strong>{t(copy.title)}</strong>
        <p>{t(copy.body)}</p>
        {run ? <button type="button" className="app-btn app-btn--secondary app-btn--compact" onClick={run}>{t(copy.action)}</button> : null}
      </div>
    </TeamCard>
  );
}

type GapPanelProps = {
  readonly gap: TeamProjectGap;
  readonly onCreate?: () => void;
  readonly onOpenProjects?: () => void;
};

