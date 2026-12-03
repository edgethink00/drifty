import { useLocalization } from "../localization/LocalizationContext";
import { TeamCard } from "./TeamFocusParts";
import type { TeamStartDesign, TeamStartSteps } from "./teamPreviewScenarios";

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
  /** Candidate C: whether a third step waits for the first shared records. */
  readonly steps?: TeamStartSteps;
  readonly onOpenProjects?: () => void;
};

type StartStep = {
  readonly id: "invite" | "projects" | "records";
  readonly title: string;
  readonly nextTitle: string;
  readonly done: boolean;
  readonly doneText: string;
  readonly body: string;
  readonly action: { readonly label: string; readonly run: () => void } | null;
};

/**
 * A team with only the person who made it has nothing to show yet, so its
 * Overview names the two things that start it, each with its action, instead
 * of a zero headline and empty charts (2026-10-25). The usual Overview returns
 * as soon as someone joins; candidate C keeps the steps until they are done.
 */
export function TeamGettingStarted({ projectCount, memberCount = 1, onInvite, onProjects, design = "list", steps: stepCount = "two", onOpenProjects }: TeamGettingStartedProps): JSX.Element {
  const { t } = useLocalization();
  const projectsDone = projectCount > 0;
  const inviteDone = memberCount > 1;

  if (!inviteDone) {
    // The decided solo-team list (2026-10-25).
    return (
      <TeamCard id="team-start-heading" title={t("team.start.title")} className="team-start">
        <ol className="team-start__steps">
          <li className="team-start__step">
            <span className="team-start__mark" aria-hidden="true">1</span>
            <span className="team-start__copy">
              <strong>{t("team.start.invite")}</strong>
              <span>{t("team.start.inviteBody")}</span>
            </span>
            {onInvite ? <button type="button" className="app-btn app-btn--primary app-btn--compact" onClick={onInvite}>{t("team.nav.inviteTeammate")}</button> : null}
          </li>
          <li className={"team-start__step" + (projectsDone ? " is-done" : "")}>
            <span className="team-start__mark" aria-hidden="true">{projectsDone ? CHECK : "2"}</span>
            <span className="team-start__copy">
              <strong>{t("team.start.projects")}</strong>
              <span>{projectsDone ? t("team.start.projectsDone", { count: projectCount }) : t("team.start.projectsBody")}</span>
            </span>
            <button type="button" className="app-btn app-btn--secondary app-btn--compact" onClick={onProjects}>
              {projectsDone ? t("team.start.projectsOpen") : t("team.start.projectsAction")}
            </button>
          </li>
        </ol>
      </TeamCard>
    );
  }

  // Candidate C: people have joined; the steps stay until the team has a project (and, with three, its first records).
  const steps: StartStep[] = [
    { id: "invite", title: t("team.start.invite"), nextTitle: t("team.start.invite"), done: true, doneText: t("team.start.inviteDone", { count: memberCount }), body: t("team.start.inviteBody"), action: null },
    { id: "projects", title: t("team.start.projects"), nextTitle: t("team.start.nextTitle"), done: projectsDone, doneText: t("team.start.projectsDone", { count: projectCount }), body: t("team.start.projectsWhy"), action: { label: t("team.start.projectsAction"), run: onProjects } },
    ...(stepCount === "three" ? [{
      id: "records" as const,
      title: t("team.start.records"),
      nextTitle: t("team.start.recordsNextTitle"),
      done: false,
      doneText: "",
      body: projectsDone ? t("team.start.recordsBody") : t("team.start.recordsLocked"),
      action: projectsDone && onOpenProjects ? { label: t("team.start.projectsOpen"), run: onOpenProjects } : null,
    }] : []),
  ];
  const currentIndex = Math.max(0, steps.findIndex((step) => !step.done));
  const current = steps[currentIndex]!;
  const doneCount = steps.filter((step) => step.done).length;
  const progress = <span className="team-start__progress">{doneCount}/{steps.length}</span>;
  // The step that waits for records has nothing to press, so its link stays quiet.
  const actionButton = (step: StartStep, tone: "primary" | "secondary") => step.action ? (
    <button type="button" className={"app-btn app-btn--compact app-btn--" + (step.id === "records" ? "secondary" : tone)} onClick={step.action.run}>{step.action.label}</button>
  ) : null;
  const upNext = steps[currentIndex + 1] ?? null;

  if (design === "refined") {
    return (
      <TeamCard id="team-start-heading" title={t("team.start.title")} className="team-start team-start--refined" aside={progress}>
        <ol className="team-start-quiet">
          {steps.map((step, index) => (
            <li key={step.id} className={"team-start-quiet__step" + (step.done ? " is-done" : index === currentIndex ? " is-current" : " is-later")}>
              <span className="team-start-quiet__num" aria-hidden="true">{step.done ? CHECK : String(index + 1).padStart(2, "0")}</span>
              <span className="team-start-quiet__copy">
                <strong>{step.title}</strong>
                <span>{step.done ? step.doneText : step.body}</span>
                {index === currentIndex && step.action ? <span className="team-start-quiet__action">{actionButton(step, "secondary")}</span> : null}
              </span>
            </li>
          ))}
        </ol>
      </TeamCard>
    );
  }
  if (design === "next") {
    return (
      <TeamCard id="team-start-heading" title={t("team.start.title")} className="team-start team-start--next" aside={progress}>
        <div className="team-start-next">
          <strong>{current.nextTitle}</strong>
          <p>{current.body}</p>
          {actionButton(current, "primary")}
          <div className="team-start-next__trail">
            {steps.filter((step) => step.done).map((step) => (
              <p key={step.id} className="team-start-next__done"><span aria-hidden="true">{CHECK}</span>{step.title} · {step.doneText}</p>
            ))}
            {upNext ? <p className="team-start-next__later">{t("team.start.upNext", { step: upNext.title })}</p> : null}
          </div>
        </div>
      </TeamCard>
    );
  }
  if (design === "progress") {
    return (
      // The bar already shows how far the team is, so the count stays out of the heading.
      <TeamCard id="team-start-heading" title={t("team.start.title")} className="team-start team-start--progress">
        <div className="team-start-bar" style={{ gridTemplateColumns: "repeat(" + steps.length + ", 1fr)" }} aria-hidden="true">
          {steps.map((step) => <span key={step.id} className={step.done ? "is-done" : ""} />)}
        </div>
        <div className="team-start-bar__labels" style={{ gridTemplateColumns: "repeat(" + steps.length + ", 1fr)" }}>
          {steps.map((step, index) => (
            <span key={step.id} className={step.done ? "is-done" : index === currentIndex ? "is-current" : ""}>{step.title}</span>
          ))}
        </div>
        <div className="team-start-next team-start-next--under-bar">
          <p>{current.body}</p>
          {actionButton(current, "primary")}
        </div>
      </TeamCard>
    );
  }
  return (
    <TeamCard id="team-start-heading" title={t("team.start.title")} className="team-start" aside={progress}>
      <ol className="team-start__steps">
        {steps.map((step, index) => (
          <li key={step.id} className={"team-start__step" + (step.done ? " is-done" : "")}>
            <span className="team-start__mark" aria-hidden="true">{step.done ? CHECK : String(index + 1)}</span>
            <span className="team-start__copy">
              <strong>{step.title}</strong>
              <span>{step.done ? step.doneText : step.body}</span>
            </span>
            {index === currentIndex ? actionButton(step, "primary") : null}
          </li>
        ))}
      </ol>
    </TeamCard>
  );
}

