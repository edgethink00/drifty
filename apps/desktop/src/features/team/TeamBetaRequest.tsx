import { useId, useMemo, useRef, useState, type FormEvent } from "react";

import { formatLocalizedDateRangeLabel, logicalTodayIsoDate } from "../../lib/formatting";
import { useLocalization } from "../localization/LocalizationContext";
import { TeamConfirmedOverview } from "./TeamConfirmedOverview";
import { teamBetaSample } from "./teamBetaRequestSample";
import { calendarTeamWindow } from "./teamPeriods";
import "./team.css";
import "./team-beta-request.css";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const noop = () => undefined;

/** The Teams page while Teams is by request: a sample overview behind one short form. */
export function TeamBetaRequest({ accountEmail, requestedEmail, startOfDayMinutes, onRequest }: {
  /** Fills the form for a signed-in person. */
  readonly accountEmail: string | null;
  /** The address already asked for; the page then says so instead of asking again. */
  readonly requestedEmail: string | null;
  readonly startOfDayMinutes: number;
  /** Resolves to whether the request was kept. */
  readonly onRequest: (email: string) => Promise<boolean>;
}): JSX.Element {
  const { t } = useLocalization();
  const titleId = useId();
  const errorId = useId();
  const emailInput = useRef<HTMLInputElement>(null);
  // Null until typed in, so an account that signs in while the page is open still fills it.
  const [typed, setTyped] = useState<string | null>(null);
  const email = typed ?? accountEmail ?? "";
  const [problem, setProblem] = useState<"email" | "failed" | null>(null);
  const [sending, setSending] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (sending) return;
    const address = email.trim();
    if (!EMAIL.test(address)) { setProblem("email"); emailInput.current?.focus(); return; }
    setProblem(null);
    setSending(true);
    const kept = await onRequest(address).catch(() => false);
    setSending(false);
    if (!kept) setProblem("failed");
  };

  return (
    <div className="page content content--team team-request">
      <div className="team-request__behind" aria-hidden="true" ref={(node) => node?.setAttribute("inert", "")}><div className="team-request__sample"><SampleOverview startOfDayMinutes={startOfDayMinutes} /></div></div>
      <section className="team-request__card" aria-labelledby={titleId}>
        {requestedEmail ? (
          <div className="team-request__copy" role="status">
            <h1 id={titleId}>{t("team.request.sentTitle")}</h1>
            <p>{t("team.request.sentBody", { email: requestedEmail })}</p>
          </div>
        ) : (
          <form onSubmit={submit} noValidate>
            <div className="team-request__copy">
              <h1 id={titleId}>{t("team.request.title")}</h1>
              <p>{t("team.request.body")}</p>
            </div>
            <div className="team-request__fields">
              <input
                ref={emailInput}
                type="email"
                autoComplete="email"
                spellCheck={false}
                maxLength={254}
                placeholder="you@company.com"
                aria-label={t("team.request.email")}
                value={email}
                disabled={sending}
                aria-invalid={problem === "email" || undefined}
                aria-describedby={problem ? errorId : undefined}
                onChange={(event) => { setTyped(event.target.value); if (problem) setProblem(null); }}
              />
              <button type="submit" className="app-btn app-btn--primary" disabled={sending}>{t(sending ? "team.request.sending" : "team.request.submit")}</button>
              {problem ? <p id={errorId} className="team-request__problem" role="alert">{t(problem === "email" ? "team.request.problem.email" : "team.request.problem.failed")}</p> : null}
            </div>
          </form>
        )}
      </section>
    </div>
  );
}

/** Last week of the made-up team, drawn by the Overview a real team gets. */
function SampleOverview({ startOfDayMinutes }: { readonly startOfDayMinutes: number }): JSX.Element {
  const { t, effectiveLanguage: language } = useLocalization();
  const range = calendarTeamWindow("weekly", 1, logicalTodayIsoDate(startOfDayMinutes));
  const sample = useMemo(() => teamBetaSample(range.start_date, language === "ko"), [language, range.start_date]);
  return (
    <>
      <div className="team-request__head">
        <p>{t("team.tab.overview")}</p>
        <div className="classification-range-controls trends-range-controls">
          <div className="settings-mode-switch settings-mode-switch--triple">
            {(["common.day", "common.week", "common.month"] as const).map((key) => <button type="button" tabIndex={-1} key={key} className={key === "common.week" ? "settings-mode-option is-active" : "settings-mode-option"}><span>{t(key)}</span></button>)}
          </div>
        </div>
        <span className="team-request__range">{formatLocalizedDateRangeLabel(range.start_date, range.end_date, language)}</span>
      </div>
      <TeamConfirmedOverview dataset={sample.dataset} projects={sample.projects} window={range} period="weekly" submissions={sample.submissions} ownUnsent={false} previousSeconds={sample.previousSeconds} people="all" onOpenMember={noop} onOpenDay={noop} onOpenWeek={noop} />
    </>
  );
}
