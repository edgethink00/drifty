import { useEffect, useState, type CSSProperties } from "react";
import codexIcon from "../../assets/agent-tools/codex_light.svg";
import claudeIcon from "../../assets/agent-tools/claude-ai-icon.svg";
import driftyIcon from "../../assets/drifty-icon.png";
import { useLocalization } from "../localization/LocalizationContext";
import { GuidePhrases } from "../onboarding/guideLineBreaks";
import { BriefGlyph } from "./MorningBriefEntry";
import { PROVIDER_NAMES } from "./MorningBriefParts";
import { useBriefReviewValue } from "./briefReview";
import type { BriefProvider } from "./briefTypes";
import type { MorningBriefController } from "./useMorningBrief";

/**
 * The introduction: a card in the middle of the app, as Drifty's own introduction after setup is,
 * that grows out of the Calendar's briefing button and goes back into it. Three pages, one thing on
 * each: what you did yesterday, what to do today, and what makes it, with the choice. The work in
 * it is an example; nothing is read or sent before the choice.
 */
export const INTRO_LAST_PAGE = 2;

type Job = { readonly done: string; readonly next: string };

/**
 * Review copy: moves to the translations, in every language, once the owner settles it. The example
 * is three pieces of work, each with what was done yesterday and what is left of it for today.
 */
const DRAFT = {
  ko: {
    doneTitle: "어제 한 일을 요약해요",
    doneBody: "어제 쓴 앱과 AI 대화를 보고, 한 일을 짧게 적어 줘요.",
    doneBodyRecords: "어제 쓴 앱과 사이트를 보고, 한 일을 짧게 적어 줘요.",
    nextTitle: "오늘 할 일을 정리해요",
    nextBody: "어제 끝내지 못한 일을 아침마다 모아 둬요. 캘린더 위 버튼을 누르면 열려요.",
    byTitle: "Codex나 Claude\u00a0Code로 만들어요",
    byBody: (name: string) => `지금은 연결된 내 ${name}를 써요. 어제 기록과 최근 대화 일부를 이 계정으로 보내고, 브리핑 내용은 Drifty 서버로 보내지 않아요.`,
    jobs: {
      mixed: [
        { done: "로그인 오류 원인 찾음", next: "로그인 오류 고쳐서 배포하기" },
        { done: "가격 페이지 시안 3개 완성", next: "가격 페이지 시안 고르기" },
        { done: "발표 자료 초안 작성", next: "발표 자료에 매출 표 넣기" },
      ],
      build: [
        { done: "로그인 오류 원인 찾음", next: "로그인 오류 고쳐서 배포하기" },
        { done: "결제 화면 테스트 추가", next: "결제 화면 리뷰 요청하기" },
        { done: "검색 속도 개선안 비교", next: "검색 개선안 적용하기" },
      ],
      study: [
        { done: "관련 논문 5편 정리", next: "논문 서론 이어서 쓰기" },
        { done: "첫 실험 결과 분석", next: "조건 바꿔 다시 실험하기" },
        { done: "세미나 발표 초안 작성", next: "발표에 결과 그래프 넣기" },
      ],
    },
  },
  en: {
    doneTitle: "Sums up what you did yesterday",
    doneBody: "It looks at the apps you used and your AI conversations, and writes a short list of what got done.",
    doneBodyRecords: "It looks at the apps and sites you used, and writes a short list of what got done.",
    nextTitle: "Lists what to do today",
    nextBody: "What yesterday left unfinished becomes a list each morning. Open it with the button above your Calendar.",
    byTitle: "Made with Codex or Claude\u00a0Code",
    byBody: (name: string) => `It uses your connected ${name} now. Yesterday's records and parts of recent threads go to that account of yours. The briefing never goes to Drifty's servers.`,
    jobs: {
      mixed: [
        { done: "Found the login bug", next: "Fix and ship the login bug" },
        { done: "Drew 3 pricing pages", next: "Pick a pricing page" },
        { done: "Drafted the pitch deck", next: "Add revenue to the deck" },
      ],
      build: [
        { done: "Found the login bug", next: "Fix and ship the login bug" },
        { done: "Added checkout tests", next: "Ask for a checkout review" },
        { done: "Compared search fixes", next: "Apply the search fix" },
      ],
      study: [
        { done: "Read 5 related papers", next: "Keep writing the intro" },
        { done: "Analyzed the first run", next: "Rerun with new settings" },
        { done: "Drafted the seminar talk", next: "Add the result charts" },
      ],
    },
  },
} as const;

const LIST = { x: 48, w: 328, row: 62 } as const;
const SHEET = LIST.row * 3;

/** One picture a page: yesterday's list, the same work as today's list under the Calendar's button, and what makes it. */
function Stage({ page, jobs, provider }: { readonly page: number; readonly jobs: readonly Job[]; readonly provider: BriefProvider | null }) {
  return (
    <div className="mbn-stage" data-page={page} aria-hidden="true">
      <div className="mbn-stage__art">
        <span className="mbn-button" style={{ left: LIST.x }}><BriefGlyph size={20} />{jobs.length}</span>
        <div className="mbn-work" style={{ left: LIST.x, width: LIST.w, height: SHEET, "--mbn-row": LIST.row + "px" } as CSSProperties}>
          {jobs.map((job, index) => (
            <div key={index} className="mbn-job" style={{ "--mbn-i": index } as CSSProperties}>
              <svg className="mbn-mark" viewBox="0 0 24 24" width={24} height={24}>
                <circle className="mbn-mark__open" cx="12" cy="12" r="9.5" />
                <circle className="mbn-mark__done" cx="12" cy="12" r="10.5" />
                <path className="mbn-mark__tick" d="m7.6 12.3 3 3 5.8-6.2" />
              </svg>
              <strong data-side="done">{job.done}</strong>
              <strong data-side="next">{job.next}</strong>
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
  const jobs = c.jobs[(useBriefReviewValue("briefCase") ?? "mixed") as keyof typeof c.jobs] ?? c.jobs.mixed;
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
          <span className="mbn-name"><BriefGlyph size={16} />{t("brief.nav")}</span>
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
      <Stage page={page} jobs={jobs} provider={provider} />
    </div>
  );
}
