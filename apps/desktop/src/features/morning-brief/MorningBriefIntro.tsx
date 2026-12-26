import { useEffect, useState, type ReactNode } from "react";
import { shiftIsoDate } from "@drifty/domain";
import driftyIcon from "../../assets/drifty-icon.png";
import codexIcon from "../../assets/agent-tools/codex_light.svg";
import claudeIcon from "../../assets/agent-tools/claude-ai-icon.svg";
import texFuji from "../../assets/morning-brief/tex-fuji.svg";
import texHarbor from "../../assets/morning-brief/tex-harbor.svg";
import texIndigo from "../../assets/morning-brief/tex-indigo.svg";
import texKelp from "../../assets/morning-brief/tex-kelp.svg";
import texLantern from "../../assets/morning-brief/tex-lantern.svg";
import texMoss from "../../assets/morning-brief/tex-moss.svg";
import texPersimmon from "../../assets/morning-brief/tex-persimmon.svg";
import texSage from "../../assets/morning-brief/tex-sage.svg";
import texTottori from "../../assets/morning-brief/tex-tottori.svg";
import { DISPLAY_LANGUAGES } from "../localization/languageCatalog";
import { useLocalization } from "../localization/LocalizationContext";
import { GuidePhrases } from "../onboarding/guideLineBreaks";
import { PROVIDER_NAMES } from "./MorningBriefParts";
import { useBriefReviewValue } from "./briefReview";
import type { BriefProvider } from "./briefTypes";
import "./morningBriefIntro.css";

/**
 * The five pictures the owner is choosing from (?briefScene=, dev server). The app shows the first
 * one; once one is chosen the others go, with their styles and gradients.
 */
const INTRO_SCENES = ["recall", "dusk", "ring", "notify", "stack"] as const;
type IntroScene = (typeof INTRO_SCENES)[number];

/** Each picture's textured gradient, light and dark. */
const GRADIENTS: Record<IntroScene, readonly [string, string]> = {
  recall: [texFuji, texHarbor],
  dusk: [texIndigo, texIndigo],
  ring: [texPersimmon, texLantern],
  notify: [texTottori, texSage],
  stack: [texMoss, texKelp],
};

/** Yesterday on the sample's strip: [start %, width %, category]. */
const SAMPLE_RUNS = [
  [0, 2, "communication"], [2, 13, "workspace"], [15, 2, "utility"], [17, 11, "workspace"], [29, 2, "communication"],
  [32, 11, "workspace"], [44, 4, "entertainment"], [48, 6, "workspace"], [77, 8, "workspace"], [85, 2, "social-media"], [87, 13, "workspace"],
] as const;

const CHECK = <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 8.4 6.8 11 12 5.4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const ARROW = <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8h8.5M8.5 4.5 12 8l-3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>;

function useDarkTheme(): boolean {
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === "dark");
  useEffect(() => {
    const root = document.documentElement;
    const observer = new MutationObserver(() => setDark(root.dataset.theme === "dark"));
    observer.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);
  return dark;
}

/** A made-up piece of work: what got done yesterday, and what comes next today. */
function IntroPicture({ scene, today, provider, settled }: {
  readonly scene: IntroScene;
  readonly today: string;
  readonly provider: BriefProvider | null;
  /** The second card: the same picture at rest, with the mark of what makes it. */
  readonly settled: boolean;
}) {
  const { effectiveLanguage, t } = useLocalization();
  const locale = DISPLAY_LANGUAGES.find((entry) => entry.value === effectiveLanguage)?.locale ?? "en-US";
  const date = (day: string, weekday: "short" | "long") => new Intl.DateTimeFormat(locale, { month: "long", day: "numeric", weekday }).format(new Date(day + "T12:00:00"));
  const doneSteps = [t("brief.intro.sample.doneFirst"), t("brief.intro.sample.doneSecond")];
  const next = t("brief.intro.sample.next");
  const maker = settled && provider
    ? <img className="mbi-maker" src={provider === "codex" ? codexIcon : claudeIcon} alt="" data-agent={provider === "codex" ? "codex" : "claude"} />
    : null;
  const yesterdayDate = <span className="mbi-date">{date(shiftIsoDate(today, -1), "short")}</span>;
  const todayDate = <span className="mbi-date" data-today>{date(today, "short")}</span>;
  const done = (
    <ul className="mbi-list">
      {doneSteps.map((label) => <li key={label}><span className="mbi-check">{CHECK}</span><span>{label}</span></li>)}
    </ul>
  );
  const first = <p className="mbi-next"><span className="mbi-next__mark">{ARROW}</span><strong>{next}</strong></p>;
  const later = <ul className="mbi-list"><li data-state="later"><span className="mbi-open" /><span>{t("brief.intro.sample.later")}</span></li></ul>;
  const frame = (body: ReactNode) => (
    <div className={"mbi-scene mbi-scene--" + scene} data-settled={settled || undefined} aria-hidden="true">{body}</div>
  );
  if (scene === "recall") {
    return frame(
      <div className="mbi-glass mbi-window">
        <p className="mbi-hello">{t("brief.intro.sample.hello")}</p>
        <p className="mbi-sub">{t("brief.intro.sample.pickUp")}</p>
        <div className="mbi-tiles">
          <div className="mbi-tile">
            {yesterdayDate}
            <div className="mbi-strip">{SAMPLE_RUNS.map(([from, width, category]) => <i key={from} style={{ left: from + "%", width: width + "%", background: "var(--category-" + category + ")" }} />)}</div>
            {done}
          </div>
          <div className="mbi-tile mbi-tile--today">{todayDate}{first}{later}{maker}</div>
        </div>
      </div>,
    );
  }
  if (scene === "dusk") {
    return frame(<>
      <div className="mbi-glass mbi-dusk-yesterday">{yesterdayDate}{done}</div>
      <svg className="mbi-link" viewBox="0 0 480 440"><path pathLength={1} d="M150 218 C 150 262 176 300 220 306" /></svg>
      <div className="mbi-glass mbi-dusk-today">{todayDate}{first}{maker}</div>
    </>);
  }
  if (scene === "ring") {
    // One piece of work as a ring: yesterday's two arcs closed, today's lighting up, the last still ahead.
    const cx = 240, cy = 212, r = 150;
    const point = (degrees: number) => { const angle = (degrees * Math.PI) / 180; return { left: cx + r * Math.cos(angle), top: cy + r * Math.sin(angle) }; };
    const at = (degrees: number) => { const { left, top } = point(degrees); return left.toFixed(1) + " " + top.toFixed(1); };
    const arc = (from: number, to: number) => "M" + at(from) + " A" + r + " " + r + " 0 0 1 " + at(to);
    return frame(<>
      <svg className="mbi-ring" viewBox="0 0 480 440">
        <path data-state="later" d={arc(184, 266)} />
        <path data-state="done" pathLength={1} d={arc(-86, -4)} />
        <path data-state="done" data-second pathLength={1} d={arc(4, 86)} />
        <path data-state="now" pathLength={1} d={arc(94, 176)} />
      </svg>
      {[-45, 45].map((degrees, index) => <span key={degrees} className="mbi-ring__check" data-index={index} style={point(degrees)}>{CHECK}</span>)}
      <span className="mbi-ring__tag" style={{ left: 432, top: cy }}>{t("brief.intro.sample.yesterday")}</span>
      <span className="mbi-ring__tag" data-today style={point(135)}>{t("brief.intro.sample.today")}</span>
      <div className="mbi-glass mbi-disc">{todayDate}<strong>{next}</strong>{maker}</div>
    </>);
  }
  if (scene === "notify") {
    return frame(<>
      <div className="mbi-clock"><span>{date(today, "long")}</span><strong>9:00</strong></div>
      <div className="mbi-glass mbi-note">
        <img className="mbi-note__icon" src={driftyIcon} alt="" />
        <div className="mbi-note__body">
          <p><b>Drifty</b>{settled ? null : <span>{t("brief.intro.sample.now")}</span>}</p>
          <strong>{next}</strong>
          <span>{t("brief.intro.sample.upTo", { step: doneSteps[1] })}</span>
        </div>
        {maker}
      </div>
    </>);
  }
  return frame(<>
    <div className="mbi-glass mbi-stack-yesterday">{yesterdayDate}{done}</div>
    <div className="mbi-glass mbi-stack-today">{todayDate}{first}{later}{maker}</div>
  </>);
}

/**
 * The introduction, in the onboarding guide's card: what the briefing gives, then what makes it and
 * what is sent there. Someone whose briefing is already on (a CLI they connected in Drifty) sees it
 * once, with the briefing itself in place of the choice.
 */
export function MorningBriefIntro({ on, provider, today, onEnable, onLater, onShow }: {
  readonly on: boolean;
  readonly provider: BriefProvider | null;
  readonly today: string;
  readonly onEnable: () => void;
  readonly onLater: () => void;
  /** Already on: from the introduction to the briefing. */
  readonly onShow: () => void;
}) {
  const { effectiveLanguage, t } = useLocalization();
  const sceneValue = useBriefReviewValue("briefScene");
  const scene = INTRO_SCENES.find((candidate) => candidate === sceneValue) ?? INTRO_SCENES[0];
  const gradient = GRADIENTS[scene][useDarkTheme() ? 1 : 0];
  const [step, setStep] = useState<0 | 1>(0);
  const [direction, setDirection] = useState<"initial" | "forward" | "backward">("initial");
  // As in the guide, the first button's focus ring shows only once the person uses the keyboard.
  const [keyboard, setKeyboard] = useState(false);
  useEffect(() => {
    if (keyboard) return undefined;
    const mark = (event: KeyboardEvent) => { if (!event.metaKey && !event.ctrlKey) setKeyboard(true); };
    window.addEventListener("keydown", mark, true);
    return () => window.removeEventListener("keydown", mark, true);
  }, [keyboard]);
  const go = (next: 0 | 1) => { setDirection(next > step ? "forward" : "backward"); setStep(next); };

  const providerName = provider ? PROVIDER_NAMES[provider] : "";
  const copy = step === 0
    ? { title: t("brief.intro.title"), body: t("brief.intro.lead") }
    : provider === null
      ? { title: t("brief.intro.noneTitle"), body: t("brief.needsCli") }
      : provider === "cloud"
        ? { title: t("brief.intro.cloudTitle"), body: t("brief.intro.cloudBody") }
        : { title: t("brief.intro.cliTitle", { provider: providerName }), body: t("brief.intro.cliBody", { provider: providerName }) };
  const secondary = step === 1
    ? { label: t("brief.intro.back"), run: () => go(0) }
    : { label: on ? t("brief.intro.skip") : t("brief.intro.later"), run: onLater };
  const primary = step === 0
    ? { label: t("brief.intro.next"), run: () => go(1) }
    : provider === null ? null
      : on ? { label: t("brief.intro.show"), run: onShow } : { label: t("brief.intro.enable"), run: onEnable };

  return (
    <div
      className="mbi"
      data-direction={direction}
      data-keyboard={keyboard || undefined}
      onKeyDown={(event) => {
        if (event.altKey || event.metaKey || event.ctrlKey) return;
        if (event.key === "ArrowRight" && step === 0) { event.preventDefault(); go(1); }
        else if (event.key === "ArrowLeft" && step === 1) { event.preventDefault(); go(0); }
      }}
    >
      <div className="post-onboarding-sidebar-guide__left">
        <div className="post-onboarding-sidebar-guide__header">
          <div className="post-onboarding-sidebar-guide__dots" role="img" aria-label={t("brief.intro.progress", { current: step + 1, total: 2 })}>
            <i aria-hidden="true" data-active={step === 0 || undefined} />
            <i aria-hidden="true" data-active={step === 1 || undefined} />
          </div>
        </div>
        <div className="post-onboarding-sidebar-guide__copy" role="status" aria-live="polite" aria-atomic="true">
          <div className="mbi-page" key={step}>
            <h2><GuidePhrases text={copy.title} language={effectiveLanguage} /></h2>
            <p><GuidePhrases text={copy.body} language={effectiveLanguage} /></p>
          </div>
        </div>
        <div className="post-onboarding-sidebar-guide__actions">
          <button type="button" className="app-btn app-btn--quiet" onClick={secondary.run}>{secondary.label}</button>
          {primary ? (
            <button type="button" className="app-btn app-btn--primary morning-brief__initial" onClick={primary.run}>
              {primary.label}
              {step === 0 ? (
                <svg className="post-onboarding-sidebar-guide__next-arrow" viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              ) : null}
            </button>
          ) : null}
        </div>
      </div>
      <div className="post-onboarding-sidebar-guide__visual mbi-visual" style={{ backgroundImage: 'url("' + gradient + '")' }}>
        <div className="mbi-page mbi-page--visual" key={step}>
          <IntroPicture scene={scene} today={today} provider={provider} settled={step === 1} />
        </div>
      </div>
    </div>
  );
}
