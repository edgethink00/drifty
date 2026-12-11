import { useEffect, useState, type ReactNode } from "react";
import { IVORY_CAT_STYLE } from "../onboarding/components/GuideCatTile";
import { PetModeCat } from "../pet-mode/PetModeCat";
import { useLocalization } from "../localization/LocalizationContext";
import { formatLocalizedShortDurationFromSeconds } from "../../lib/formatting";
import { screenPlace } from "./briefSources";
import type { BriefFeedback, BriefItem, BriefItemThread, BriefKind } from "./briefTypes";

export const PROVIDER_NAMES = { codex: "Codex", claude: "Claude Code", cloud: "Drifty Cloud" } as const;

const reducedMotion = () => typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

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

/** Drifty's cat, asleep for a beat and then up for the morning. */
export function MorningCat() {
  const [phase, setPhase] = useState<"sleep" | "happy" | "idle">(() => (reducedMotion() ? "idle" : "sleep"));
  useEffect(() => {
    if (reducedMotion()) return;
    const wake = window.setTimeout(() => setPhase("happy"), 700);
    const settle = window.setTimeout(() => setPhase("idle"), 1900);
    return () => { window.clearTimeout(wake); window.clearTimeout(settle); };
  }, []);
  return (
    <span className="morning-brief__cat" aria-hidden="true">
      <span className="morning-brief__cat-floor" />
      <span className="morning-brief__cat-body" style={IVORY_CAT_STYLE}>
        <PetModeCat phase={phase} facing="left" pawFrame={0} publishHitRegion={false} decorative />
      </span>
    </span>
  );
}

const Icon = ({ children }: { readonly children: ReactNode }) => (
  <svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);

const INTRO_ICONS = {
  done: <Icon><path d="M6 3v18" /><circle cx="6" cy="8" r="1.6" /><circle cx="6" cy="15" r="1.6" /><path d="M10 8h9M10 15h7" /></Icon>,
  left: <Icon><path d="M9 6h11M9 12h11M9 18h7" /><path d="m3.5 6 1 1 2-2M3.5 12h3M3.5 18h3" /></Icon>,
  proof: <Icon><path d="M5 5h14v10H9l-4 4z" /><path d="M9 9h6M9 12h4" /></Icon>,
  local: <Icon><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></Icon>,
  noServer: <Icon><path d="M7 18h10a4 4 0 0 0 .6-8A6 6 0 0 0 6.2 9 4.5 4.5 0 0 0 7 18z" /><path d="m4 4 16 16" /></Icon>,
  ends: <Icon><path d="M4 6h16M4 12h6M4 18h16" /><path d="M14 12h6" strokeDasharray="1 3" /></Icon>,
  ssh: <Icon><rect x="3" y="4" width="8" height="7" rx="1.5" /><rect x="13" y="13" width="8" height="7" rx="1.5" /><path d="M7 11v4a2 2 0 0 0 2 2h4" /></Icon>,
} as const;

/** A small picture of the briefing itself: yesterday along its day on the left, today's work on the right. */
export function PreviewArt() {
  const runs: readonly (readonly [number, number, string])[] = [[4, 14, "workspace"], [16, 22, "communication"], [24, 52, "workspace"], [55, 61, "entertainment"], [63, 86, "workspace"], [88, 94, "learning"]];
  return (
    <div className="morning-brief__art" aria-hidden="true">
      <div className="morning-brief__art-window">
        <div className="morning-brief__art-day">
          <span className="morning-brief__art-line morning-brief__art-line--head" />
          <span className="morning-brief__art-ribbon">
            <span className="morning-brief__art-track">
              {runs.map(([from, to, category]) => <i key={from} style={{ top: from + "%", height: to - from + "%", background: "var(--category-" + category + ")" }} />)}
            </span>
            {[22, 48, 76].map((top) => (
              <span key={top} className="morning-brief__art-stop" style={{ top: top + "%" }}>
                <span className="morning-brief__art-dot" />
                <span className="morning-brief__art-line" />
              </span>
            ))}
          </span>
        </div>
        <div className="morning-brief__art-today">
          <span className="morning-brief__art-line morning-brief__art-line--head" />
          {[0, 1, 2].map((row) => (
            <span key={row} className="morning-brief__art-item">
              <span className="morning-brief__art-icon" />
              <span className="morning-brief__art-lines">
                <span className="morning-brief__art-top"><span className="morning-brief__art-line morning-brief__art-line--title" /><span className="morning-brief__art-time" /></span>
                <span className="morning-brief__art-line morning-brief__art-line--soft" />
              </span>
            </span>
          ))}
        </div>
      </div>
      <MorningCat />
    </div>
  );
}

/** Where it is made: on this computer, with nothing sent to Drifty. */
function LocalArt() {
  return (
    <div className="morning-brief__art morning-brief__art--local" aria-hidden="true">
      <div className="morning-brief__art-computer">
        <div className="morning-brief__art-screen">
          <span className="morning-brief__art-term">{">_"}</span>
          <span className="morning-brief__art-lines"><span className="morning-brief__art-line" /><span className="morning-brief__art-line morning-brief__art-line--soft" /></span>
        </div>
        <span className="morning-brief__art-stand" />
        <span className="morning-brief__art-lock">
          <Icon><rect x="5" y="10.5" width="14" height="10" rx="2" /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" /></Icon>
        </span>
      </div>
      <span className="morning-brief__art-gap" />
      <span className="morning-brief__art-cloud">{INTRO_ICONS.noServer}</span>
      <MorningCat />
    </div>
  );
}

function IntroRow({ icon, title, body }: { readonly icon: ReactNode; readonly title: string; readonly body?: string }) {
  return (
    <li className="morning-brief__feature">
      <span className="morning-brief__feature-icon">{icon}</span>
      <span className="morning-brief__feature-text">
        <strong>{title}</strong>
        {body ? <span>{body}</span> : null}
      </span>
    </li>
  );
}

/** Two steps: what the brief gives you, then how it is made, with the choice. */
export function BriefIntro({ available, providerName, cloud = false, onEnable, onLater }: {
  readonly available: boolean;
  readonly providerName: string;
  /** Made with Drifty Cloud from the records alone: no conversations, made on open, credits. */
  readonly cloud?: boolean;
  readonly onEnable: () => void;
  readonly onLater: () => void;
}) {
  const { t } = useLocalization();
  const [step, setStep] = useState<0 | 1>(0);
  return (
    <div className="morning-brief__intro" data-step={step}>
      {step === 0 ? <PreviewArt /> : <LocalArt />}
      <div className="morning-brief__intro-copy">
        <p className="morning-brief__kicker">{t("brief.intro.kicker")}</p>
        <h2 className="morning-brief__headline">{step === 0 ? t("brief.intro.title") : t("brief.intro.step2")}</h2>
        {step === 0 ? (
          <ul className="morning-brief__features">
            <IntroRow icon={INTRO_ICONS.done} title={t("brief.intro.feature.done")} body={t("brief.intro.feature.doneBody")} />
            <IntroRow icon={INTRO_ICONS.left} title={t("brief.intro.feature.left")} body={t(cloud ? "brief.intro.feature.leftBodyCloud" : "brief.intro.feature.leftBody")} />
            <IntroRow icon={INTRO_ICONS.proof} title={t("brief.intro.feature.proof")} body={t(cloud ? "brief.intro.feature.proofBodyCloud" : "brief.intro.feature.proofBody")} />
          </ul>
        ) : cloud ? (
          <ul className="morning-brief__features morning-brief__features--plain">
            <IntroRow icon={INTRO_ICONS.local} title={t("brief.intro.point.cloud")} />
            <IntroRow icon={INTRO_ICONS.ends} title={t("brief.intro.point.recordsOnly")} />
            <IntroRow icon={INTRO_ICONS.done} title={t("brief.intro.point.onOpen")} />
            <IntroRow icon={INTRO_ICONS.noServer} title={t("brief.intro.point.notKept")} />
          </ul>
        ) : (
          <ul className="morning-brief__features morning-brief__features--plain">
            <IntroRow icon={INTRO_ICONS.local} title={t("brief.intro.point.local", { provider: providerName })} />
            <IntroRow icon={INTRO_ICONS.noServer} title={t("brief.intro.point.noServer")} />
            <IntroRow icon={INTRO_ICONS.ends} title={t("brief.intro.point.ends")} />
            <IntroRow icon={INTRO_ICONS.ssh} title={t("brief.intro.point.ssh")} />
          </ul>
        )}
        <div className="morning-brief__intro-actions">
          <div className="morning-brief__steps" aria-hidden="true">
            <span data-on={step === 0 || undefined} />
            <span data-on={step === 1 || undefined} />
          </div>
          <button type="button" className="morning-brief__link" onClick={step === 0 ? onLater : () => setStep(0)}>
            {step === 0 ? t("brief.intro.later") : t("brief.intro.back")}
          </button>
          {step === 0 ? (
            <button type="button" className="modal-btn modal-btn--primary morning-brief__initial" onClick={() => setStep(1)}>{t("brief.intro.next")}</button>
          ) : available ? (
            <button type="button" className="modal-btn modal-btn--primary morning-brief__initial" onClick={onEnable}>{t("brief.intro.enable")}</button>
          ) : null}
        </div>
        {step === 1 && !available ? <p className="morning-brief__fine" role="status">{t("brief.needsCli")}</p> : null}
      </div>
    </div>
  );
}
