import { useLocalization } from "../localization/LocalizationContext";
import { TeamCard } from "./TeamFocusParts";
import type { TeamStartDesign } from "./teamPreviewScenarios";

const CHECK = <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m3.5 8.4 2.9 2.8 6.1-6.4" /></svg>;

export type TeamGettingStartedProps = {
  readonly projectCount: number;
  /** People in the team; past one, the invite step reads as done (candidate C for a team with no project). */
  readonly memberCount?: number;
  /** Absent for a seat that cannot invite; the step then has no button. */
  readonly onInvite?: () => void;
  readonly onProjects: () => void;
  /** Candidate C's look once people have joined; the solo team keeps the decided list. */
  readonly design?: TeamStartDesign;
};

/**
 * A team with only the person who made it has nothing to show yet, so its
 * Overview names the two things that start it, each with its action, instead
 * of a zero headline and empty charts (2026-10-25). The usual Overview returns
 * as soon as someone joins.
 */
export function TeamGettingStarted({ projectCount, memberCount = 1, onInvite, onProjects, design = "list" }: TeamGettingStartedProps): JSX.Element {
  const { t } = useLocalization();
  const projectsDone = projectCount > 0;
  const inviteDone = memberCount > 1;
  const doneCount = (inviteDone ? 1 : 0) + (projectsDone ? 1 : 0);
  const progress = <span className="team-start__progress">{doneCount}/2</span>;
  const joined = t("team.start.inviteDone", { count: memberCount });
  const createButton = (tone: "primary" | "secondary") => (
    <button type="button" className={"app-btn app-btn--compact app-btn--" + tone} onClick={onProjects}>{t("team.start.projectsAction")}</button>
  );

  // Under review: the other looks for C, where only the project step is left.
  if (inviteDone && !projectsDone && design === "refined") {
    return (
      <TeamCard id="team-start-heading" title={t("team.start.title")} className="team-start team-start--refined" aside={progress}>
        <ol className="team-start-quiet">
          <li className="team-start-quiet__step is-done">
            <span className="team-start-quiet__num" aria-hidden="true">{CHECK}</span>
            <span className="team-start-quiet__copy"><strong>{t("team.start.invite")}</strong><span>{joined}</span></span>
          </li>
          <li className="team-start-quiet__step is-current">
            <span className="team-start-quiet__num" aria-hidden="true">02</span>
            <span className="team-start-quiet__copy">
              <strong>{t("team.start.projects")}</strong>
              <span>{t("team.start.projectsWhy")}</span>
              <span className="team-start-quiet__action">{createButton("secondary")}</span>
            </span>
          </li>
        </ol>
      </TeamCard>
    );
  }
  if (inviteDone && !projectsDone && design === "next") {
    return (
      <TeamCard id="team-start-heading" title={t("team.start.title")} className="team-start team-start--next" aside={progress}>
        <div className="team-start-next">
          <strong>{t("team.start.nextTitle")}</strong>
          <p>{t("team.start.projectsWhy")}</p>
          {createButton("primary")}
          <p className="team-start-next__done"><span aria-hidden="true">{CHECK}</span>{t("team.start.invite")} · {joined}</p>
        </div>
      </TeamCard>
    );
  }
  if (inviteDone && !projectsDone && design === "progress") {
    return (
      // The bar already shows how far the team is, so the count stays out of the heading.
      <TeamCard id="team-start-heading" title={t("team.start.title")} className="team-start team-start--progress">
        <div className="team-start-bar" aria-hidden="true"><span className="is-done" /><span /></div>
        <div className="team-start-bar__labels">
          <span className="is-done">{t("team.start.invite")} · {joined}</span>
          <span className="is-current">{t("team.start.projects")}</span>
        </div>
        <div className="team-start-next team-start-next--under-bar">
          <p>{t("team.start.projectsWhy")}</p>
          {createButton("primary")}
        </div>
      </TeamCard>
    );
  }
  return (
    // Once people have joined (candidate C), the card shows how far the team is and drops the finished step's button.
    <TeamCard id="team-start-heading" title={t("team.start.title")} className="team-start" aside={inviteDone ? <span className="team-start__progress">{doneCount}/2</span> : undefined}>
      <ol className="team-start__steps">
        <li className={"team-start__step" + (inviteDone ? " is-done" : "")}>
          <span className="team-start__mark" aria-hidden="true">{inviteDone ? CHECK : "1"}</span>
          <span className="team-start__copy">
            <strong>{t("team.start.invite")}</strong>
            <span>{inviteDone ? t("team.start.inviteDone", { count: memberCount }) : t("team.start.inviteBody")}</span>
          </span>
          {onInvite && !inviteDone ? <button type="button" className="app-btn app-btn--primary app-btn--compact" onClick={onInvite}>{t("team.nav.inviteTeammate")}</button> : null}
        </li>
        <li className={"team-start__step" + (projectsDone ? " is-done" : "")}>
          <span className="team-start__mark" aria-hidden="true">{projectsDone ? CHECK : "2"}</span>
          <span className="team-start__copy">
            <strong>{t("team.start.projects")}</strong>
            <span>{projectsDone ? t("team.start.projectsDone", { count: projectCount }) : t("team.start.projectsBody")}</span>
          </span>
          <button type="button" className={"app-btn app-btn--compact " + (inviteDone && !projectsDone ? "app-btn--primary" : "app-btn--secondary")} onClick={onProjects}>
            {projectsDone ? t("team.start.projectsOpen") : t("team.start.projectsAction")}
          </button>
        </li>
      </ol>
    </TeamCard>
  );
}

