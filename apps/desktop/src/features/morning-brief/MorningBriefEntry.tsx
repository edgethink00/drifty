import type { ReactNode } from "react";
import { useLocalization } from "../localization/LocalizationContext";
import { AgentMark } from "./MorningBriefParts";
import type { BriefButtonVariant } from "./briefButtonVariant";
import type { BriefDay } from "./briefTypes";
import "./morningBrief.css";

/** Opens today's list from the Calendar header. The variants are review candidates. */
export function MorningBriefEntry({ variant, active, unseen, brief, onOpen }: {
  readonly variant: BriefButtonVariant;
  readonly active: boolean;
  readonly unseen: boolean;
  /** Today's list once it is ready and on, otherwise null. */
  readonly brief: BriefDay | null;
  readonly onOpen: () => void;
}) {
  const { t } = useLocalization();
  const label = t("brief.nav");
  const items = brief?.items ?? null;
  const count = items ? items.length : null;
  const doneFlags = items ? items.map((_, index) => brief?.feedback[String(index + 1)] === "done") : [];
  const done = doneFlags.filter(Boolean).length;
  const apps = items ? [...new Set(items.flatMap((item) => item.threads.map((thread) => thread.app)))] : [];
  const countText = count === null ? null : count === 1 ? t("brief.header.countOne") : t("brief.header.count", { count: String(count) });
  const accessible = countText ? label + " · " + countText : label;
  const hasCount = count !== null && count > 0;
  const dot = unseen ? <span className="morning-brief__dot morning-brief__entry-dot" aria-hidden="true" /> : null;
  const num = (extra = "") => hasCount ? <span className={"morning-brief__entry-badge" + extra} aria-hidden="true">{count}</span> : null;
  const button = (className: string, children: ReactNode) => (
    <button type="button" className={className} aria-label={accessible} aria-pressed={active} title={accessible} onClick={onOpen} data-variant={variant}>
      {children}
    </button>
  );
  const pill = "app-btn app-btn--secondary app-btn--header-action morning-brief__entry";
  const round = pill + " app-btn--icon";

  switch (variant) {
    case "icon":
      return button(round, <><ListCheck />{hasCount ? <span className="morning-brief__entry-corner">{num()}</span> : dot}</>);
    case "label":
      return button(pill, <><ListCheck /><span className="morning-brief__entry-text">{label}</span>{num() ?? dot}</>);
    case "dots":
      return button(pill, (
        <>
          <span className="morning-brief__entry-text">{label}</span>
          {hasCount ? (
            <span className="morning-brief__entry-dots" aria-hidden="true">
              {doneFlags.map((isDone, index) => <span key={index} data-done={isDone || undefined} />)}
            </span>
          ) : dot}
        </>
      ));
    case "ring":
      return button(round + " morning-brief__entry--ring", hasCount ? <ProgressRing done={done} total={count ?? 0} /> : <><ListCheck />{dot}</>);
    case "split":
      return button("morning-brief__entry-split", (
        <>
          <span className="morning-brief__entry-text">{label}</span>
          <span className="morning-brief__entry-split-count" aria-hidden="true">{hasCount ? count : <ChevronRight />}</span>
        </>
      ));
    case "tab":
      return button("morning-brief__entry-tab", (
        <span className="morning-brief__entry-tab-inner"><span className="morning-brief__entry-text">{label}</span>{num(" morning-brief__entry-badge--soft") ?? dot}</span>
      ));
    case "link":
      return button("morning-brief__entry-link", <><span className="morning-brief__entry-text">{label}</span>{hasCount ? <span className="morning-brief__entry-link-count" aria-hidden="true">{count}</span> : null}<ChevronRight /></>);
    case "soft":
      return button("morning-brief__entry-soft", <><Play /><span className="morning-brief__entry-text">{t("brief.entry.resume")}</span>{hasCount ? <span className="morning-brief__entry-soft-count" aria-hidden="true">{count}</span> : dot}</>);
    case "solid":
      return button("morning-brief__entry-solid", <><span className="morning-brief__entry-text">{t("brief.entry.resume")}</span>{hasCount ? <span className="morning-brief__entry-solid-count" aria-hidden="true">{count}</span> : dot}</>);
    case "terminal":
      return button("morning-brief__entry-terminal", <><span aria-hidden="true">{"›_"}</span>{hasCount ? <span aria-hidden="true">{count}</span> : null}{dot}</>);
    case "agents":
      return button(pill + " morning-brief__entry--agents", (
        <>
          <span className="morning-brief__entry-faces" aria-hidden="true">
            {(apps.length > 0 ? apps : (["codex", "claude"] as const)).map((app) => <span key={app} className="morning-brief__entry-face"><AgentMark app={app} /></span>)}
          </span>
          {hasCount ? <span className="morning-brief__entry-count-text" aria-hidden="true">{count}</span> : dot}
        </>
      ));
    case "note":
      return button("morning-brief__entry-note", <>{hasCount ? <span aria-hidden="true">{count}</span> : <ListCheck />}{dot}</>);
  }
}

function ProgressRing({ done, total }: { readonly done: number; readonly total: number }) {
  const r = 9;
  const length = 2 * Math.PI * r;
  return (
    <span className="morning-brief__entry-ring" aria-hidden="true">
      <svg viewBox="0 0 24 24" width={22} height={22}>
        <circle cx="12" cy="12" r={r} fill="none" stroke="currentColor" strokeOpacity="0.18" strokeWidth="2" />
        <circle cx="12" cy="12" r={r} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
          strokeDasharray={length} strokeDashoffset={length * (1 - (total ? Math.max(done, 0.0001) / total : 0))} transform="rotate(-90 12 12)" />
      </svg>
      <span className="morning-brief__entry-ring-num">{total - done}</span>
    </span>
  );
}

function ListCheck() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" width={16} height={16} aria-hidden="true">
      <path d="m4 6.5 1.5 1.5L8 5.5" />
      <path d="M11 7h9M11 12h9M11 17h6" />
      <path d="M5 12h2M5 17h2" />
    </svg>
  );
}

function Play() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" width={10} height={10} aria-hidden="true">
      <path d="M7 4.5v15l12-7.5z" />
    </svg>
  );
}

function ChevronRight() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width={12} height={12} aria-hidden="true">
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}
