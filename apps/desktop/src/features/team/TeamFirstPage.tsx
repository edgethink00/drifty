import type { ReactNode } from "react";
import "./team-first.css";

/** The Teams page before there is a team: what a team gathers, then its actions. */
export function TeamFirstPage({ label, title, body, children }: {
  readonly label: string;
  readonly title: string;
  readonly body: string;
  /** The actions. */
  readonly children: ReactNode;
}): JSX.Element {
  return (
    <section className="team-first" aria-label={label}>
      <SheetsMark />
      <div className="team-first__copy"><h2>{title}</h2><p>{body}</p></div>
      <div className="team-first__actions">{children}</div>
    </section>
  );
}

/** Three week sheets laid one over another. */
function SheetsMark(): JSX.Element {
  return (
    <svg className="team-first__mark" viewBox="0 0 64 60" fill="none" stroke="currentColor" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
      {[31, 17, 3].map((y) => <path key={y} d={"M4 " + (y + 13) + " 32 " + y + "l28 13-28 13z"} fill="var(--surface)" />)}
      <path d="m16 14.5 12-5.6M22 18.5l18-8.4M30 21.5l9-4.2" />
    </svg>
  );
}
