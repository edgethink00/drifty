import { useState } from "react";
import { useLocalization } from "../localization/LocalizationContext";
import { formatLocalizedShortDurationFromSeconds } from "../../lib/formatting";
import { screenPlace } from "./briefSources";
import type { BriefFeedback, BriefItem, BriefItemThread, BriefKind } from "./briefTypes";

export const PROVIDER_NAMES = { codex: "Codex", claude: "Claude Code", cloud: "Drifty Cloud" } as const;

/** A plain speech bubble for "from an agent thread": no product marks in the brief. */
export function ThreadGlyph() {
  return (
    <svg className="morning-brief__mark" viewBox="0 0 24 24" width={14} height={14} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 5h14v10h-8l-4 4v-4H5z" />
    </svg>
  );
}

export function SourceChip({ thread }: { readonly thread: BriefItemThread }) {
  return (
    <span className="morning-brief__source" title={PROVIDER_NAMES[thread.app] + " · " + thread.title}>
      <ThreadGlyph />
      <span className="morning-brief__source-title">{thread.title}</span>
      {thread.folder ? <span className="morning-brief__source-meta">{thread.folder}{thread.host && thread.host !== "local" ? " · " + thread.host : ""}</span> : null}
    </span>
  );
}

/** Copies through a selected text area, for pages the Clipboard API is not offered to (plain http). */
function copyWithSelection(text: string): boolean {
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    area.remove();
  }
}

export function useCopy(onCopied: () => void) {
  const [copied, setCopied] = useState(false);
  const done = () => {
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };
  return {
    copied,
    copy: (text: string) => {
      if (navigator.clipboard) void navigator.clipboard.writeText(text).then(done).catch(() => undefined);
      else if (copyWithSelection(text)) done();
      onCopied();
    },
  };
}

/** What the fact behind an item is called: what is left for a thread's word, else what Drifty counted. */
const KIND_LABELS = {
  left: "brief.openSignal",
  draft: "brief.kind.draft",
  carried: "brief.kind.carried",
  returned: "brief.kind.returned",
  last: "brief.kind.last",
} as const satisfies Record<BriefKind, string>;

/**
 * What showed the work was left open: the step or fact, the agent's last answer, and where it came
 * from. A row that already shows the step leaves it out here.
 */
export function Evidence({ item, stepShown = false }: { readonly item: BriefItem; readonly stepShown?: boolean }) {
  const { effectiveLanguage, t } = useLocalization();
  const said = item.threads.find((thread) => thread.lastAgent);
  const screens = item.screens;
  return (
    <div className="morning-brief__evidence">
      {item.openSignal && !stepShown ? (
        <div className="morning-brief__evidence-block">
          <p className="morning-brief__label">{t(KIND_LABELS[item.kind ?? "left"])}</p>
          <p className="morning-brief__quote">{item.openSignal}</p>
        </div>
      ) : null}
      {said ? (
        <div className="morning-brief__evidence-block">
          <p className="morning-brief__label">{t("brief.detail.lastWords")}</p>
          <p className="morning-brief__said"><span>{said.lastAgent}</span></p>
        </div>
      ) : null}
      {item.threads.length > 0 || item.activity.length > 0 ? (
        <div className="morning-brief__evidence-block">
          <p className="morning-brief__label">{t("brief.detail.sources")}</p>
          <div className="morning-brief__sources">
            {item.threads.map((thread, index) => <SourceChip key={"t" + index} thread={thread} />)}
            {screens ? screens.map((screen, index) => (
              <span key={"c" + index} className="morning-brief__source">
                <span className="morning-brief__source-screen" aria-hidden="true" />
                <span className="morning-brief__source-title">{screen.title}</span>
                <span className="morning-brief__source-meta">{screenPlace(screen, t("brief.site.local")).label} · {formatLocalizedShortDurationFromSeconds(screen.minutes * 60, effectiveLanguage)}</span>
              </span>
            )) : item.activity.map((title, index) => (
              <span key={"c" + index} className="morning-brief__source">
                <span className="morning-brief__source-screen" aria-hidden="true" />
                <span className="morning-brief__source-title">{title}</span>
                <span className="morning-brief__source-meta">{t("brief.onScreen")}</span>
              </span>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

const FEEDBACK_ICONS: Record<BriefFeedback, JSX.Element> = {
  useful: <path d="M7 10v10M7 10l4-7c1.2 0 2 .8 2 2v3h5a2 2 0 0 1 2 2.3l-1.2 6.5A2 2 0 0 1 16.8 20H7M7 10H4v10h3" />,
  not_useful: <path d="M17 14V4M17 14l-4 7c-1.2 0-2-.8-2-2v-3H6a2 2 0 0 1-2-2.3l1.2-6.5A2 2 0 0 1 7.2 4H17M17 14h3V4h-3" />,
  done: <path d="m5 12.5 4.5 4.5L19 7.5" />,
};

/** Useful, not useful, already done: quiet until chosen. */
export function FeedbackButtons({ value, onChange, showLabels = false }: {
  readonly value: BriefFeedback | undefined;
  readonly onChange: (next: BriefFeedback | null) => void;
  readonly showLabels?: boolean;
}) {
  const { t } = useLocalization();
  const labels: Record<BriefFeedback, string> = { useful: t("brief.useful"), not_useful: t("brief.notUseful"), done: t("brief.done") };
  return (
    <div className={"morning-brief__feedback" + (showLabels ? " morning-brief__feedback--labeled" : "")} role="group" aria-label={t("brief.feedback.question")}>
      {(["useful", "not_useful", "done"] as const).map((kind) => (
        <button
          key={kind}
          type="button"
          className="morning-brief__feedback-button"
          data-kind={kind}
          aria-pressed={value === kind}
          aria-label={labels[kind]}
          title={labels[kind]}
          onClick={() => onChange(value === kind ? null : kind)}
        >
          <svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {FEEDBACK_ICONS[kind]}
          </svg>
          {showLabels ? <span>{labels[kind]}</span> : null}
        </button>
      ))}
    </div>
  );
}
