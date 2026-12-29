import { donutArcPath } from "../../lib/donutArcPath";
import { useLocalization } from "../localization/LocalizationContext";
import { TeamCard } from "./TeamFocusParts";

/** Why the project panels have nothing to chart: no team project yet, or none of this period's time is in one. */
export type TeamProjectGap = "noProjects" | "noTime";

const GAP_COPY = {
  noProjects: { title: "team.noProjects.title", body: "team.noProjects.body", action: "team.start.projectsAction" },
  noTime: { title: "team.noTime.title", body: "team.noTime.body", action: "team.start.projectsOpen" },
} as const;

type GapProps = {
  readonly gap: TeamProjectGap;
  /** The team receives only what people send. */
  readonly confirmsFirst?: boolean;
  readonly onCreate?: () => void;
  readonly onOpenProjects?: () => void;
};

/** Why the panels are empty and the one thing to do, in the left-aligned empty state Classification uses. */
function GapWords({ gap, confirmsFirst = false, onCreate, onOpenProjects }: GapProps): JSX.Element {
  const { t } = useLocalization();
  const copy = GAP_COPY[gap];
  const run = gap === "noProjects" ? onCreate : onOpenProjects;
  return (
    <div className="team-no-projects__body">
      <strong>{t(copy.title)}</strong>
      <p>{t(!confirmsFirst ? copy.body : gap === "noProjects" ? "team.confirmed.empty.noProjects" : "team.confirmed.empty.noTime")}</p>
      {run ? <button type="button" className="app-btn app-btn--secondary app-btn--compact" onClick={run}>{t(copy.action)}</button> : null}
    </div>
  );
}

/**
 * While there is no project time to chart (owner decision 2026-12-03), the
 * share panel always keeps its ring's place, and the first empty panel says
 * why. Without shared focus that is the day chart's panel; with it, the day
 * chart shows focus and the words sit beside the ring. An empty ring with a
 * dash and the same "no activity" line in both panels read as a fault.
 */
export function TeamGapDayPanel({ title, ...gap }: GapProps & { readonly title: string }): JSX.Element {
  return (
    <TeamCard id="team-byday-heading" title={title} className="team-card--chart team-no-projects">
      <GapWords {...gap} />
    </TeamCard>
  );
}

/** The share panel's empty ring, with the words beside it or a line on what will show there. */
export function TeamGapSharePanel(props: { readonly words: GapProps | null }): JSX.Element {
  const { t } = useLocalization();
  return (
    <TeamCard id="team-no-projects-heading" title={t("team.focus.workedOn")} className="team-no-projects team-gap-ring">
      <div className="projects-share__pair team-no-projects__pair">
        <div className="projects-share__dial" aria-hidden="true">
          <svg viewBox="0 0 100 100"><path className="projects-share__track" d={donutArcPath(50, 50, 40, 0, 1)} /></svg>
        </div>
        {props.words ? <GapWords {...props.words} /> : <p className="team-gap-ring__caption">{t("team.noProjects.ringCaption")}</p>}
      </div>
    </TeamCard>
  );
}

