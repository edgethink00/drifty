import { useEffect, useState, type CSSProperties } from "react";
import codexIcon from "../../assets/agent-tools/codex_light.svg";
import claudeIcon from "../../assets/agent-tools/claude-ai-icon.svg";
import driftyIcon from "../../assets/drifty-icon.png";
import { useLocalization } from "../localization/LocalizationContext";
import { GuidePhrases } from "../onboarding/guideLineBreaks";
import { BriefGlyph } from "./MorningBriefEntry";
import { PROVIDER_NAMES } from "./MorningBriefParts";
import { useBriefReviewValue } from "./briefReview";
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

/** Minutes after midnight, for the example's ribbon and its times. */
type Job = { readonly at: number; readonly done: string; readonly next: string; readonly step: string };

/**
 * Review copy: moves to the translations, in every language, once the owner settles it. The example
 * is three pieces of work, each with what was done yesterday and the step left of it for today.
 */
const DRAFT = {
  ko: {
    fresh: "새로운 기능",
    doneTitle: "어제 한 일을 요약해요",
    doneBody: "어제 쓴 앱과 AI 대화를 보고, 한 일을 짧게 적어 줘요.",
    doneBodyRecords: "어제 쓴 앱과 사이트를 보고, 한 일을 짧게 적어 줘요.",
    nextTitle: "오늘 할 일을 정리해요",
    nextBody: "어제 끝내지 못한 일을 아침마다 모아 둬요. 캘린더 위 버튼을 누르면 열려요.",
    byTitle: "Codex나 Claude\u00a0Code로 만들어요",
    byBody: (name: string) => `지금은 연결된 내 ${name}를 써요. 어제 기록과 최근 대화 일부를 이 계정으로 보내고, 브리핑 내용은 Drifty 서버로 보내지 않아요.`,
    jobs: [
      { at: 610, done: "로그인 오류 원인 찾음", next: "로그인 오류", step: "고쳐서 배포하기" },
      { at: 845, done: "가격 페이지 시안 3개 완성", next: "가격 페이지", step: "시안 하나 고르기" },
      { at: 1065, done: "발표 자료 초안 작성", next: "발표 자료", step: "매출 표 넣기" },
    ],
  },
  en: {
    fresh: "New",
    doneTitle: "Sums up what you did yesterday",
    doneBody: "It looks at the apps you used and your AI conversations, and writes a short list of what got done.",
    doneBodyRecords: "It looks at the apps and sites you used, and writes a short list of what got done.",
    nextTitle: "Lists what to do today",
    nextBody: "What yesterday left unfinished becomes a list each morning. Open it with the button above your Calendar.",
    byTitle: "Made with Codex or Claude\u00a0Code",
    byBody: (name: string) => `It uses your connected ${name} now. Yesterday's records and parts of recent threads go to that account of yours. The briefing never goes to Drifty's servers.`,
    jobs: [
      { at: 610, done: "Found the login bug", next: "Login bug", step: "Fix it and ship" },
      { at: 845, done: "Drew 3 pricing pages", next: "Pricing page", step: "Pick one design" },
      { at: 1065, done: "Drafted the pitch deck", next: "Pitch deck", step: "Add the revenue table" },
    ],
  },
} as const;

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
function Stage({ page, jobs, provider, look }: { readonly page: number; readonly jobs: readonly Job[]; readonly provider: BriefProvider | null; readonly look: string }) {
  const clockText = useClockText();
  return (
    <div className="mbn-stage" data-page={page} data-look={look} aria-hidden="true">
      <div className="mbn-stage__art">
        <span className="mbn-button"><BriefGlyph size={20} />{jobs.length}</span>
        <div className="mbn-work" style={{ height: SHEET, "--mbn-row": ROW + "px" } as CSSProperties}>
          <div className="mbn-day">
            <div className="mbn-track" style={TRACK}>
              {RUNS.map((run) => <i key={run.from} style={{ top: onTrack(run.from) - TRACK.top, height: onTrack(run.to) - onTrack(run.from), background: categoryColor(run.category) }} />)}
            </div>
            <svg className="mbn-links" width="30" height={SHEET}>
              {jobs.map((job, index) => <path key={index} style={{ "--mbn-i": index } as CSSProperties} d={`M0 ${onTrack(job.at)} C 15 ${onTrack(job.at)}, 13 ${lineOf(index)}, 28 ${lineOf(index)}`} />)}
            </svg>
          </div>
          {jobs.map((job, index) => (
            <div key={index} className="mbn-job" style={{ "--mbn-i": index, "--mbn-dot": onTrack(job.at) - lineOf(index) + "px" } as CSSProperties}>
              <span className="mbn-mark"><i /></span>
              <p data-side="done"><strong>{job.done}</strong><em>{clockText(new Date(2000, 0, 1, Math.floor(job.at / 60), job.at % 60))}</em></p>
              <p data-side="next"><strong>{job.next}</strong><em><svg viewBox="0 0 24 24" width={14} height={14}><path d="M4 12h15m-6-6 6 6-6 6" /></svg>{job.step}</em></p>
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
  const c = effectiveLanguage === "ko" ? DRAFT.ko : DRAFT.en;
  const look = useBriefReviewValue("briefCase") ?? "notes";
  const badge = useBriefReviewValue("briefBadge") ?? "name";
  // It opens on its button; the focus ring waits until the person uses the keyboard.
  const [keyboard, setKeyboard] = useState(false);
  useEffect(() => {
    const mark = (event: KeyboardEvent) => { if (!event.metaKey && !event.ctrlKey) setKeyboard(true); };
    window.addEventListener("keydown", mark, true);
    return () => window.removeEventListener("keydown", mark, true);
  }, []);
  const copy = [
    { title: c.doneTitle, body: provider === "cloud" ? c.doneBodyRecords : c.doneBody },
    { title: c.nextTitle, body: c.nextBody },
    provider === null ? { title: t("brief.intro.noneTitle"), body: t("brief.needsCli") }
      : provider === "cloud" ? { title: t("brief.intro.cloudTitle"), body: t("brief.intro.cloudBody") }
        : { title: c.byTitle, body: c.byBody(PROVIDER_NAMES[provider]) },
  ][page];
  const last = page === INTRO_LAST_PAGE;
  const pages = skipped ? [0, INTRO_LAST_PAGE] : [0, 1, INTRO_LAST_PAGE];
  return (
    <div className="mbn" data-keyboard={keyboard || undefined}>
      <div className="mbn-left">
        <div className="mbn-head">
          <span className="mbn-name"><BriefGlyph size={16} />{t("brief.nav")}{badge === "name" && page === 0 ? <b className="status-badge mbn-new">{c.fresh}</b> : null}</span>
          <div className="mbn-dots">
            {pages.map((value, index) => (
              <button key={value} type="button" aria-current={value === page ? "step" : undefined} aria-label={t("postOnboarding.sidebarGuide.progress", { current: index + 1, total: pages.length })} onClick={() => onPage(value)}><i /></button>
            ))}
          </div>
        </div>
        <div className="mbn-words" key={page} role="status" aria-live="polite">
          {badge === "title" && page === 0 ? <b className="status-badge mbn-new">{c.fresh}</b> : null}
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
      <Stage page={page} jobs={c.jobs} provider={provider} look={look} />
    </div>
  );
}
