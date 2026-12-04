import { useEffect, useState, type ReactNode } from "react";
import { IVORY_CAT_STYLE } from "../onboarding/components/GuideCatTile";
import { PetModeCat } from "../pet-mode/PetModeCat";
import { useLocalization } from "../localization/LocalizationContext";
import { briefDayLabel } from "./useMorningBrief";
import type { BriefFeedback, BriefItem, BriefItemThread } from "./briefTypes";

export const PROVIDER_NAMES = { codex: "Codex", claude: "Claude Code" } as const;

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

/** The prompt to hand back to an agent, with its copy button. */
export function PromptBox({ item, onCopied, compact = false }: { readonly item: BriefItem; readonly onCopied: () => void; readonly compact?: boolean }) {
  const { t } = useLocalization();
  const { copied, copy } = useCopy(onCopied);
  if (!item.prompt) return null;
  return (
    <div className={"morning-brief__prompt" + (compact ? " morning-brief__prompt--compact" : "")}>
      <div className="morning-brief__prompt-head">
        <p className="morning-brief__label">{t("brief.detail.prompt")}</p>
        <button type="button" className="modal-btn modal-btn--primary morning-brief__copy" onClick={() => copy(item.prompt ?? "")}>
          {copied ? t("brief.copied") : t("brief.copyPrompt")}
        </button>
      </div>
      <p className="morning-brief__prompt-text">{item.prompt}</p>
    </div>
  );
}

/** What showed the work was left open: the words, the agent's last answer, and where it came from. */
export function Evidence({ item }: { readonly item: BriefItem }) {
  const { t } = useLocalization();
  const said = item.threads.find((thread) => thread.lastAgent);
  return (
    <div className="morning-brief__evidence">
      {item.openSignal ? (
        <div className="morning-brief__evidence-block">
          <p className="morning-brief__label">{t("brief.openSignal")}</p>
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
            {item.activity.map((title, index) => (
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

/** The top of the list: the morning, how many things are left, and from where. */
export function BriefHeader({ today, sourceDay, count, subtitle }: {
  readonly today: string;
  readonly sourceDay: string;
  readonly count: number | null;
  /** Replaces the default "from yesterday's records" line. */
  readonly subtitle?: string;
}) {
  const { effectiveLanguage, t } = useLocalization();
  const headline = count === null ? t("brief.title")
    : count === 0 ? t("brief.header.countNone")
      : count === 1 ? t("brief.header.countOne")
        : t("brief.header.count", { count: String(count) });
  return (
    <header className="morning-brief__hero">
      <div className="morning-brief__hero-text">
        <p className="morning-brief__kicker">
          {t("brief.header.kicker", { date: briefDayLabel(today, effectiveLanguage) })}
          <span className="status-badge status-badge--beta morning-brief__badge">{t("common.beta")}</span>
        </p>
        <h2 className="morning-brief__headline">{headline}</h2>
        <p className="morning-brief__subtitle">{subtitle ?? t("brief.subtitle", { date: briefDayLabel(sourceDay, effectiveLanguage) })}</p>
      </div>
      <MorningCat />
    </header>
  );
}

const Icon = ({ children }: { readonly children: ReactNode }) => (
  <svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);

const INTRO_ICONS = {
  left: <Icon><path d="M9 6h11M9 12h11M9 18h7" /><path d="m3.5 6 1 1 2-2M3.5 12h3M3.5 18h3" /></Icon>,
  proof: <Icon><path d="M5 5h14v10H9l-4 4z" /><path d="M9 9h6M9 12h4" /></Icon>,
  prompt: <Icon><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" /></Icon>,
  local: <Icon><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></Icon>,
  noServer: <Icon><path d="M7 18h10a4 4 0 0 0 .6-8A6 6 0 0 0 6.2 9 4.5 4.5 0 0 0 7 18z" /><path d="m4 4 16 16" /></Icon>,
  ends: <Icon><path d="M4 6h16M4 12h6M4 18h16" /><path d="M14 12h6" strokeDasharray="1 3" /></Icon>,
  ssh: <Icon><rect x="3" y="4" width="8" height="7" rx="1.5" /><rect x="13" y="13" width="8" height="7" rx="1.5" /><path d="M7 11v4a2 2 0 0 0 2 2h4" /></Icon>,
} as const;

/** A small picture of the list itself: what you will see each morning. */
function PreviewArt() {
  return (
    <div className="morning-brief__art" aria-hidden="true">
      <div className="morning-brief__art-window">
        <div className="morning-brief__art-rail">
          <span className="morning-brief__art-line morning-brief__art-line--faint" />
          <span className="morning-brief__art-line morning-brief__art-line--head" />
          {[0, 1, 2].map((row) => (
            <span key={row} className="morning-brief__art-row" data-on={row === 0 || undefined}>
              <span className="morning-brief__art-num">{row + 1}</span>
              <span className="morning-brief__art-line" />
            </span>
          ))}
        </div>
        <div className="morning-brief__art-pane">
          <span className="morning-brief__art-line morning-brief__art-line--title" />
          <span className="morning-brief__art-line morning-brief__art-line--soft" />
          <span className="morning-brief__art-quote"><span className="morning-brief__art-line" /></span>
          <span className="morning-brief__art-chips">
            <span className="morning-brief__art-chip"><ThreadGlyph /><span className="morning-brief__art-line" /></span>
            <span className="morning-brief__art-chip"><span className="morning-brief__source-screen" /><span className="morning-brief__art-line" /></span>
          </span>
          <span className="morning-brief__art-prompt">
            <span className="morning-brief__art-line" />
            <span className="morning-brief__art-button" />
          </span>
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
export function BriefIntro({ available, providerName, onEnable, onLater }: {
  readonly available: boolean;
  readonly providerName: string;
  readonly onEnable: () => void;
  readonly onLater: () => void;
}) {
  const { t } = useLocalization();
  const [step, setStep] = useState<0 | 1>(0);
  return (
    <div className="morning-brief__intro" data-step={step}>
      {step === 0 ? <PreviewArt /> : <LocalArt />}
      <div className="morning-brief__intro-copy">
        <p className="morning-brief__kicker">
          {t("brief.intro.kicker")}
          <span className="status-badge status-badge--beta morning-brief__badge">{t("common.beta")}</span>
        </p>
        <h2 className="morning-brief__headline">{step === 0 ? t("brief.intro.title") : t("brief.intro.step2")}</h2>
        {step === 0 ? (
          <ul className="morning-brief__features">
            <IntroRow icon={INTRO_ICONS.left} title={t("brief.intro.feature.left")} body={t("brief.intro.feature.leftBody")} />
            <IntroRow icon={INTRO_ICONS.proof} title={t("brief.intro.feature.proof")} body={t("brief.intro.feature.proofBody")} />
            <IntroRow icon={INTRO_ICONS.prompt} title={t("brief.intro.feature.prompt")} body={t("brief.intro.feature.promptBody")} />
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
