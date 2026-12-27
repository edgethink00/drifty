import { useEffect, useState, type CSSProperties } from "react";
import codexIcon from "../../assets/agent-tools/codex_light.svg";
import claudeIcon from "../../assets/agent-tools/claude-ai-icon.svg";
import driftyIcon from "../../assets/drifty-icon.png";
import { useLocalization } from "../localization/LocalizationContext";
import { GuidePhrases } from "../onboarding/guideLineBreaks";
import { BriefGlyph } from "./MorningBriefEntry";
import { PROVIDER_NAMES } from "./MorningBriefParts";
import { categoryColor, useClockText } from "./MorningBriefStandup";
import type { BriefDayRun, BriefProvider } from "./briefTypes";
import type { MorningBriefController } from "./useMorningBrief";

/**
 * The introduction: a card in the middle of the app, as Drifty's own introduction after setup is,
 * that grows out of the Calendar's briefing button and goes back into it. Three pages, one thing on
 * each: what you did yesterday, what to do today, and what makes it, with the choice. The work in
 * it is an example; nothing is read or sent before the choice.
 */
export const INTRO_LAST_PAGE = 2;

/** The example's three pieces of work: where each stopped, in minutes after midnight. */
const EXAMPLES = [
  { at: 610, done: "brief.intro.example1.done", next: "brief.intro.example1.next", step: "brief.intro.example1.step" },
  { at: 845, done: "brief.intro.example2.done", next: "brief.intro.example2.next", step: "brief.intro.example2.step" },
  { at: 1065, done: "brief.intro.example3.done", next: "brief.intro.example3.next", step: "brief.intro.example3.step" },
] as const;

/** The example's day on the ribbon, as the briefing draws a real one. */
const DAY = { from: 540, to: 1140 } as const;
const RUNS: readonly BriefDayRun[] = [
  [540, 556, "communication"], [558, 600, "workspace"], [602, 606, "utility"], [608, 662, "workspace"], [664, 670, "social_media"], [672, 716, "workspace"],
  [776, 790, "communication"], [792, 850, "workspace"], [852, 864, "entertainment"], [868, 914, "learning"], [916, 924, "communication"], [926, 982, "workspace"],
  [990, 1000, "social_media"], [1002, 1070, "workspace"], [1074, 1082, "communication"], [1084, 1128, "workspace"],
].map(([from, to, category]) => ({ from, to, category }) as BriefDayRun);

const ROW = 76;
const SHEET = ROW * 3 + 24;
const TRACK = { top: 20, height: SHEET - 40 } as const;
const onTrack = (minute: number) => TRACK.top + ((minute - DAY.from) / (DAY.to - DAY.from)) * TRACK.height;
/** Where a row's first line sits, beside which its dot becomes the circle of a thing to do. */
const lineOf = (index: number) => 12 + ROW * index + 27;

/**
 * One picture a page. Yesterday is the briefing's own ribbon: the day, a dot where each work stopped
 * and what it was. For today the ribbon goes and each dot opens into a circle beside what is left of
 * the same work, under the Calendar's button. Last, what makes it.
 */
function Stage({ page, provider }: { readonly page: number; readonly provider: BriefProvider | null }) {
  const { t } = useLocalization();
  const clockText = useClockText();
  return (
    <div className="mbn-stage" data-page={page} aria-hidden="true">
      <div className="mbn-stage__art">
        <span className="mbn-button"><BriefGlyph size={20} />{EXAMPLES.length}</span>
        <div className="mbn-work" style={{ height: SHEET, "--mbn-row": ROW + "px" } as CSSProperties}>
          <div className="mbn-day">
            <div className="mbn-track" style={TRACK}>
              {RUNS.map((run) => <i key={run.from} style={{ top: onTrack(run.from) - TRACK.top, height: onTrack(run.to) - onTrack(run.from), background: categoryColor(run.category) }} />)}
            </div>
            <svg className="mbn-links" width="30" height={SHEET}>
              {EXAMPLES.map((job, index) => <path key={index} style={{ "--mbn-i": index } as CSSProperties} d={`M0 ${onTrack(job.at)} C 15 ${onTrack(job.at)}, 13 ${lineOf(index)}, 28 ${lineOf(index)}`} />)}
            </svg>
          </div>
          {EXAMPLES.map((job, index) => (
            <div key={index} className="mbn-job" style={{ "--mbn-i": index, "--mbn-dot": onTrack(job.at) - lineOf(index) + "px" } as CSSProperties}>
              <span className="mbn-mark"><i /></span>
              <p data-side="done"><strong>{t(job.done)}</strong><em>{clockText(new Date(2000, 0, 1, Math.floor(job.at / 60), job.at % 60))}</em></p>
              <p data-side="next"><strong>{t(job.next)}</strong><em><svg viewBox="0 0 24 24" width={14} height={14}><path d="M4 12h15m-6-6 6 6-6 6" /></svg>{t(job.step)}</em></p>
            </div>
          ))}
        </div>
        <div className="mbn-by">
          {provider === "cloud" ? <span><img src={driftyIcon} alt="" /></span> : (
            <>
              <span><img src={codexIcon} alt="" data-agent="codex" /></span>
              <span><img src={claudeIcon} alt="" data-agent="claude" /></span>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function MorningBriefIntro({ page, skipped, onPage, onSkip, controller, on, onEnable, onOff, onLater, onShow }: {
  readonly page: number;
  /** Skipped to the choice: the page between is left out of the progress. */
  readonly skipped: boolean;
  readonly onPage: (page: number) => void;
  readonly onSkip: () => void;
  readonly controller: MorningBriefController;
  /** Already on for this person (a CLI they connected in Drifty): the choice is to see it or turn it off. */
  readonly on: boolean;
  readonly onEnable: () => void;
  readonly onOff: () => void;
  readonly onLater: () => void;
  /** Already on: from the introduction to the briefing. */
  readonly onShow: () => void;
}) {
  const { provider } = controller;
  const { effectiveLanguage, t } = useLocalization();
  // It opens on its button; the focus ring waits until the person uses the keyboard.
  const [keyboard, setKeyboard] = useState(false);
  useEffect(() => {
    const mark = (event: KeyboardEvent) => { if (!event.metaKey && !event.ctrlKey) setKeyboard(true); };
    window.addEventListener("keydown", mark, true);
    return () => window.removeEventListener("keydown", mark, true);
  }, []);
  const copy = [
    { title: t("brief.intro.doneTitle"), body: provider === "cloud" ? t("brief.intro.doneBodyRecords") : t("brief.intro.doneBody") },
    { title: t("brief.intro.nextTitle"), body: t("brief.intro.nextBody") },
    provider === null ? { title: t("brief.intro.noneTitle"), body: t("brief.needsCli") }
      : provider === "cloud" ? { title: t("brief.intro.cloudTitle"), body: t("brief.intro.cloudBody") }
        : { title: t("brief.intro.byTitle"), body: t("brief.intro.byBody", { provider: PROVIDER_NAMES[provider] }) },
  ][page];
  const last = page === INTRO_LAST_PAGE;
  const pages = skipped ? [0, INTRO_LAST_PAGE] : [0, 1, INTRO_LAST_PAGE];
  return (
    <div className="mbn" data-keyboard={keyboard || undefined}>
      <div className="mbn-left">
        <div className="mbn-head">
          <span className="mbn-name"><BriefGlyph size={16} />{t("brief.nav")}{page === 0 ? <b className="status-badge mbn-new">{t("brief.intro.new")}</b> : null}</span>
          <div className="mbn-dots">
            {pages.map((value, index) => (
              <button key={value} type="button" aria-current={value === page ? "step" : undefined} aria-label={t("postOnboarding.sidebarGuide.progress", { current: index + 1, total: pages.length })} onClick={() => onPage(value)}><i /></button>
            ))}
          </div>
        </div>
        <div className="mbn-words" key={page} role="status" aria-live="polite">
          <h2><GuidePhrases text={copy.title} language={effectiveLanguage} /></h2>
          <p><GuidePhrases text={copy.body} language={effectiveLanguage} /></p>
        </div>
        <div className="mbn-actions">
          {last ? (
            <button type="button" className={"app-btn app-btn--quiet" + (provider === null ? " morning-brief__initial" : "")} onClick={provider === null ? onLater : onOff}>{provider === null ? t("brief.intro.later") : t("onboarding.extreme.keepOff")}</button>
          ) : (
            <button type="button" className="app-btn app-btn--quiet" onClick={() => (page === 0 ? onSkip() : onPage(page - 1))}>{t(page === 0 ? "brief.intro.skip" : "postOnboarding.sidebarGuide.back")}</button>
          )}
          {last && provider === null ? null : (
            <button type="button" className="app-btn app-btn--primary morning-brief__initial" onClick={() => (!last ? onPage(page + 1) : on ? onShow() : onEnable())}>
              {!last ? t("postOnboarding.sidebarGuide.next") : t(on ? "brief.intro.show" : "brief.intro.enable")}
              {last ? null : <svg viewBox="0 0 16 16" width={13} height={13} aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>}
            </button>
          )}
        </div>
      </div>
      <Stage page={page} provider={provider} />
    </div>
  );
}
