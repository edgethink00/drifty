import { useLocalization } from "../localization/LocalizationContext";

const PROJECTS_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m12 3 9 5-9 5-9-5 9-5Z" />
    <path d="m3 13 9 5 9-5" />
  </svg>
);

/**
 * Candidate A for a team with no project: one card in the project panels'
 * place that says why there is nothing to chart and offers the first project.
 */
export function TeamNoProjectsCard({ onCreate }: { readonly onCreate?: () => void }): JSX.Element {
  const { t } = useLocalization();
  return (
    <section className="editorial-panel editorial-panel--soft team-no-projects" aria-labelledby="team-no-projects-heading">
      <span className="team-no-projects__icon">{PROJECTS_ICON}</span>
      <h3 id="team-no-projects-heading" className="team-no-projects__title">{t("team.noProjects.title")}</h3>
      <p className="team-no-projects__body">{t("team.noProjects.body")}</p>
      {onCreate ? (
        <button type="button" className="app-btn app-btn--secondary app-btn--compact" onClick={onCreate}>{t("team.start.projectsAction")}</button>
      ) : null}
    </section>
  );
}

/** Candidate B: one quiet line that offers the first project beside what the team does share. */
export function TeamNoProjectsLine({ text, onCreate }: { readonly text: string; readonly onCreate?: () => void }): JSX.Element {
  const { t } = useLocalization();
  return (
    <p className="team-no-projects-line" role="note">
      <span className="team-no-projects-line__icon">{PROJECTS_ICON}</span>
      <span>{text}</span>
      {onCreate ? (
        <button type="button" className="team-no-projects-line__action" onClick={onCreate}>{t("team.start.projectsAction")}</button>
      ) : null}
    </p>
  );
}
