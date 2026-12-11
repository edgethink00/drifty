import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { shiftIsoDate } from "@drifty/domain";
import { AppGlyph } from "../../components/AppGlyph";
import driftyMark from "../../assets/drifty-mark.svg";
import driftyIcon from "../../assets/drifty-icon.png";
import codexIcon from "../../assets/agent-tools/codex_light.svg";
import claudeIcon from "../../assets/agent-tools/claude-ai-icon.svg";
import { useLocalization } from "../localization/LocalizationContext";
import { GuidePhrases } from "../onboarding/guideLineBreaks";
import { previewAppIcons, previewBriefDay } from "./briefFixture";
import { useBriefReviewValue } from "./briefReview";
import { PetModeCat } from "../pet-mode/PetModeCat";
import { IVORY_CAT_STYLE } from "../onboarding/components/GuideCatTile";
import { getPetModeCoatStyle } from "../pet-mode/petModeCoats";
import { BriefStandupView, type AppIconLookup } from "./MorningBriefStandup";
import type { MorningBriefController } from "./useMorningBrief";
import type { BriefProvider } from "./briefTypes";

/** How the briefing would be made: the person's own CLI, Drifty Cloud from the records alone, or neither yet. */
type IntroRoute = "cli" | "cloud" | "none";
function introRoute(provider: BriefProvider | null): IntroRoute {
  return provider === "cloud" ? "cloud" : provider ? "cli" : "none";
}

/**
 * Design review only (?briefIntro=, dev server): four ways to introduce the briefing, each with a
 * real briefing drawn from made-up sample data in place of a drawing. ?briefIntroFor=on shows the
 * once-only version for someone whose briefing is already on (a connected Codex or Claude Code).
 */
export const INTRO_LOOKS = ["split", "cover", "steps", "type", "split2", "cover2", "cover3", "guide", "guideOne", "guideStage", "guideGreen", "guideTint", "guideReal", "guideNetPaper", "guideNetSage", "guideNetBokeh", "guideChips"] as const;
export type IntroLook = (typeof INTRO_LOOKS)[number];

/** The candidates drawn in the onboarding guide's card: centred over the app on its scrim, without the close button. */
export function isGuideLook(look: IntroLook | null): boolean {
  return look !== null && look.startsWith("guide");
}

/** The larger guide cards with big pictures (owner review 2026-12-10: the first ones were too small to read). */
const BIG_LOOKS: readonly IntroLook[] = ["guideGreen", "guideTint", "guideReal", "guideNetPaper", "guideNetSage", "guideNetBokeh", "guideChips"];

const WORDS = {
  ko: {
    kicker: "하루 브리핑", title: "어제를 보고, 오늘을 이어서",
    lead: "아침마다 어제 한 일과 오늘 이어서 할 일을 한 화면에 정리해요.",
    done: "어제 한 일", doneBody: "기록에서 찾아 끝낸 시각에 놓아요",
    next: "오늘 이어서 할 일", nextBody: "최근 3일 대화와 어제 기록에서 여섯 개까지",
    proof: "근거", proofBody: "에이전트의 마지막 답과 그때 보던 화면",
    how: "어떻게 만들어지나요",
    send: (provider: string) => "어제 기록과 최근 3일 대화 일부를 내 " + provider + " 계정으로 보내 만들어요",
    keep: "브리핑 내용은 Drifty 서버로 보내지 않고, 이 컴퓨터에만 14일 남아요",
    ends: "메시지는 앞뒤만 읽고, 도구 출력과 파일은 읽지 않아요",
    later: "나중에", enable: "켜기", nextStep: "다음", back: "이전", seen: "브리핑 보기", sample: "예시",
    from: "이 컴퓨터의 기록과 대화", to: (provider: string) => "내 " + provider + " 계정", server: "Drifty 서버",
    skip: "건너뛰기",
    gTitle: "어제를 보고, 오늘을 이어서",
    gBody: "최근 3일 대화와 어제 기록에서 끝낸 일과 이어서 할 일을 찾아, 아침마다 한 화면에 정리해요.",
    // A no-break space keeps "Codex 계정으로" on one line and the second sentence whole.
    gSendTitle: (provider: string) => "내 " + provider + "\u00a0계정으로 보내 만들어요",
    gSendBody: "브리핑 내용은 Drifty 서버로 보내지 않고, 이 컴퓨터에만 14일 남아요. 대화는\u00a0메시지\u00a0앞뒤만 읽어요.",
    gOneBody: (provider: string) => "최근 3일 대화와 어제 기록을 내 " + provider + " 계정으로 보내, 끝낸 일과 이어서 할 일을 정리해요. Drifty 서버로는 보내지 않아요.",
    needsCli: "Codex나 Claude Code를 연결하면 켤 수 있어요.",
    computer: "이 컴퓨터", kept: "브리핑은 14일", sent: "어제 기록 · 3일 대화", back2: "브리핑",
    account: (provider: string) => "내 " + provider + " 계정", made: "여기서 만들어요", notServer: "Drifty 서버로는 보내지 않아요",
    progress: (current: number, total: number) => total + "장 중 " + current + "번째",
    firstToday: "오늘 먼저 이어갈 일", yesterday: "어제",
    gBodyCloud: "어제 기록에서 끝낸 일과 이어서 할 일을 찾아, 아침마다 한 화면에 정리해요.",
    gCloudTitle: "Drifty Cloud로 만들어요",
    gCloudBody: "어제 기록만 보내고, 대화는\u00a0읽지\u00a0않아요. 브리핑을 열 때 한 번 만들고 크레딧을\u00a0써요. 보낸 내용은 Drifty\u00a0서버에 남지\u00a0않아요.",
    gNoneTitle: "만들 곳이 아직 없어요",
    gNoneBody: "이 컴퓨터에 Codex나 Claude Code를 연결하면 내 계정으로, 체험판이나 Pro라면 Drifty Cloud로 만들 수 있어요.",
    gOneBodyCloud: "어제 기록을 Drifty Cloud로 보내 끝낸 일과 이어서 할 일을 정리해요. 대화는 읽지 않고, 열 때 한 번 만들어요.",
    cloudMade: "Claude · 크레딧", sentCloud: "어제 기록만", neverCloud: "대화는 보내지 않아요",
    noneAccount: "Codex · Claude Code", noneMade: "또는 Drifty Cloud", noneNever: "하나를 연결하면 켤 수 있어요",
    madeWith: (provider: string) => "내 " + provider + " 계정으로 만들었어요", madeCloud: "Drifty Cloud로 만들었어요", keptHere: "이 컴퓨터에 14일",
    doneCount: (count: number) => "어제 끝낸 일 " + count + "개", orClaude: "또는 Claude Code",
  },
  en: {
    kicker: "Daily briefing", title: "See yesterday, pick up today",
    lead: "Each morning, what you did yesterday and what to pick up today, on one screen.",
    done: "Done yesterday", doneBody: "Found in your records, placed when you finished",
    next: "Pick up today", nextBody: "Up to six, from three days of threads and yesterday's records",
    proof: "Evidence", proofBody: "The agent's last answer and what was on your screen",
    how: "How it's made",
    send: (provider: string) => "Yesterday's records and parts of three days of threads go to your own " + provider + " account",
    keep: "Nothing from it goes to Drifty's servers; it stays on this computer for 14 days",
    ends: "Only the start and end of each message are read, never tool output or files",
    later: "Not now", enable: "Turn on", nextStep: "Next", back: "Back", seen: "Show my briefing", sample: "Example",
    from: "Records and threads on this computer", to: (provider: string) => "Your " + provider + " account", server: "Drifty's servers",
    skip: "Skip",
    gTitle: "See yesterday, pick up today",
    gBody: "From three days of threads and yesterday's records, what you finished and what to pick up, on one screen each morning.",
    gSendTitle: (provider: string) => "Made with your own " + provider + " account",
    gSendBody: "Nothing from it goes to Drifty's servers; it stays on this computer for 14 days. Only the start and end of each message are read.",
    gOneBody: (provider: string) => "Three days of threads and yesterday's records go to your own " + provider + " account to sort what you finished and what to pick up. Nothing goes to Drifty's servers.",
    needsCli: "Connect Codex or Claude Code to turn it on.",
    computer: "This computer", kept: "Kept 14 days", sent: "Records · 3 days of threads", back2: "Briefing",
    account: (provider: string) => "Your " + provider + " account", made: "Made here", notServer: "Nothing goes to Drifty's servers",
    progress: (current: number, total: number) => "Card " + current + " of " + total,
    firstToday: "Pick up first today", yesterday: "Yesterday",
    gBodyCloud: "From yesterday's records, what you finished and what to pick up, on one screen each morning.",
    gCloudTitle: "Made with Drifty Cloud",
    gCloudBody: "Only yesterday's records are sent; conversations aren't read. It's made once when you open it, using credits. Nothing sent is kept on Drifty's servers.",
    gNoneTitle: "Nothing to make it with yet",
    gNoneBody: "Connect Codex or Claude Code on this computer to use your own account, or use Drifty Cloud with a trial or Pro.",
    gOneBodyCloud: "Yesterday's records go to Drifty Cloud to sort what you finished and what to pick up. Conversations aren't read; it's made when you open it.",
    cloudMade: "Claude · credits", sentCloud: "Yesterday's records only", neverCloud: "Conversations are never sent",
    noneAccount: "Codex · Claude Code", noneMade: "or Drifty Cloud", noneNever: "Connect one to turn it on",
    madeWith: (provider: string) => "Made with your own " + provider + " account", madeCloud: "Made with Drifty Cloud", keptHere: "Kept here 14 days",
    doneCount: (count: number) => count + " finished yesterday", orClaude: "or Claude Code",
  },
};

function useWords() {
  const { effectiveLanguage } = useLocalization();
  return effectiveLanguage === "ko" ? WORDS.ko : WORDS.en;
}

/** Every call on the sample's controller does nothing: the sample is a picture. */
const SAMPLE_CONTROLLER = new Proxy({ running: false, error: null, provider: "codex", available: true, runningDay: null, state: { days: [] } } as Record<string, unknown>, {
  get: (target, key) => (key in target ? target[key as string] : () => undefined),
}) as unknown as MorningBriefController;

/** A real briefing from sample data, drawn at the app's size and scaled down, not focusable or clickable. */
function SampleBriefing({ icons, scale, header = false, size }: { readonly icons: AppIconLookup; readonly scale?: number; readonly header?: boolean; readonly size?: readonly [number, number] }) {
  const { effectiveLanguage } = useLocalization();
  const stage = useRef<HTMLDivElement | null>(null);
  const brief = useMemo(() => {
    const today = new Date();
    const day = today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0") + "-" + String(today.getDate()).padStart(2, "0");
    return previewBriefDay(day, shiftIsoDate(day, -1), effectiveLanguage);
  }, [effectiveLanguage]);
  useEffect(() => { if (stage.current) stage.current.inert = true; }, []);
  return (
    <div className="mbi-sample" data-header={header || undefined} style={{ ...(scale ? { ["--mbi-k" as string]: String(scale) } : {}), ...(size ? { ["--mbi-w" as string]: String(size[0]), ["--mbi-h" as string]: String(size[1]) } : {}) }}>
      <div ref={stage} className="mbi-sample__stage" aria-hidden="true">
        <BriefStandupView brief={brief} controller={SAMPLE_CONTROLLER} icons={icons} />
      </div>
    </div>
  );
}

function Features({ plain = false }: { readonly plain?: boolean }) {
  const w = useWords();
  return (
    <ol className="mbi-features" data-plain={plain || undefined}>
      <li><strong>{w.done}</strong><span>{w.doneBody}</span></li>
      <li><strong>{w.next}</strong><span>{w.nextBody}</span></li>
      <li><strong>{w.proof}</strong><span>{w.proofBody}</span></li>
    </ol>
  );
}

function Privacy({ providerName, heading = false }: { readonly providerName: string; readonly heading?: boolean }) {
  const w = useWords();
  return (
    <div className="mbi-privacy">
      {heading ? <p className="mbi-privacy__head">{w.how}</p> : null}
      <ul>
        <li>{w.send(providerName)}</li>
        <li>{w.keep}</li>
        <li>{w.ends}</li>
      </ul>
    </div>
  );
}

/** Where it goes, in the apps' own icons: this computer, then the person's own CLI account; not Drifty. */
function Flow({ providerName, icons }: { readonly providerName: string; readonly icons: AppIconLookup }) {
  const w = useWords();
  const agent = providerName === "Claude Code" ? "Claude" : icons.Codex ? "Codex" : "ChatGPT";
  return (
    <div className="mbi-flow" aria-hidden="true">
      <span className="mbi-flow__node"><span className="mbi-flow__tile"><img src={driftyMark} alt="" /></span><em>{w.from}</em></span>
      <span className="mbi-flow__arrow" />
      <span className="mbi-flow__node"><span className="mbi-flow__tile"><AppGlyph appName={agent} iconSrc={icons[agent] ?? null} size="sm" /></span><em>{w.to(providerName)}</em></span>
      <span className="mbi-flow__node mbi-flow__node--off"><span className="mbi-flow__tile mbi-flow__tile--off"><img src={driftyMark} alt="" /></span><em>{w.server}</em></span>
    </div>
  );
}

function Actions({ on, available, onEnable, onLater, onSeen, extra }: {
  readonly on: boolean;
  readonly available: boolean;
  readonly onEnable: () => void;
  readonly onLater: () => void;
  readonly onSeen: () => void;
  readonly extra?: ReactNode;
}) {
  const w = useWords();
  return (
    <div className="mbi-actions">
      {extra}
      {on ? (
        <button type="button" className="modal-btn modal-btn--primary morning-brief__initial" onClick={onSeen}>{w.seen}</button>
      ) : (
        <>
          <button type="button" className="morning-brief__link" onClick={onLater}>{w.later}</button>
          {available ? <button type="button" className="modal-btn modal-btn--primary morning-brief__initial" onClick={onEnable}>{w.enable}</button> : null}
        </>
      )}
    </div>
  );
}

export function IntroLookView({ look, on, available, provider = "codex", providerName, icons, onEnable, onLater, onSeen }: {
  readonly look: IntroLook;
  /** The briefing is already on: this is the once-only introduction before the first one. */
  readonly on: boolean;
  readonly available: boolean;
  readonly provider?: BriefProvider | null;
  readonly providerName: string;
  readonly icons: AppIconLookup;
  readonly onEnable: () => void;
  readonly onLater: () => void;
  readonly onSeen: () => void;
}) {
  const w = useWords();
  const [step, setStep] = useState<0 | 1>(0);
  if (isGuideLook(look)) {
    return <GuideIntro look={look} on={on} available={available} route={introRoute(provider)} providerName={providerName} icons={icons} onEnable={onEnable} onLater={onLater} onSeen={onSeen} />;
  }
  const actions = <Actions on={on} available={available} onEnable={onEnable} onLater={onLater} onSeen={onSeen} />;
  const head = (
    <>
      <p className="morning-brief__kicker">{w.kicker}</p>
      <h2 className="morning-brief__headline mbi-title">{w.title}</h2>
    </>
  );
  // Second loop: split2 drops the lead (the three lines say it) and draws the briefing larger,
  // anchored on today's list; cover2 fades the sample further and keeps only what the sheet must say.
  if (look === "split" || look === "split2") {
    const second = look === "split2";
    return (
      <div className={"mbi mbi--split" + (second ? " mbi--split2" : "")}>
        <div className="mbi-copy">
          {head}
          {second ? null : <p className="mbi-lead">{w.lead}</p>}
          <Features />
          <Privacy providerName={providerName} />
          {actions}
        </div>
        <div className="mbi-visual">
          {second ? <SampleBriefing icons={icons} scale={0.66} size={[740, 600]} header /> : <SampleBriefing icons={icons} scale={0.62} header />}
        </div>
      </div>
    );
  }
  // cover3: the sheet in the middle over a dimmed sample, as a choice the person makes before the
  // briefing, rather than a strip along its foot.
  if (look === "cover" || look === "cover2" || look === "cover3") {
    const second = look !== "cover";
    return (
      <div className={"mbi mbi--cover" + (second ? " mbi--cover2" : "") + (look === "cover3" ? " mbi--cover3" : "")}>
        <div className="mbi-backdrop">
          <span className="mbi-badge">{w.sample}</span>
          <SampleBriefing icons={icons} header />
        </div>
        <div className="mbi-sheet">
          {head}
          {second ? null : <p className="mbi-lead">{w.lead}</p>}
          <Privacy providerName={providerName} />
          {actions}
        </div>
      </div>
    );
  }
  if (look === "steps") {
    const dots = (
      <span className="morning-brief__steps mbi-dots" aria-hidden="true">
        <span data-on={step === 0 || undefined} /><span data-on={step === 1 || undefined} />
      </span>
    );
    return (
      <div className="mbi mbi--steps" data-step={step}>
        <div className="mbi-band">
          {step === 0 ? <SampleBriefing icons={icons} scale={0.5} header /> : <Flow providerName={providerName} icons={icons} />}
        </div>
        <div className="mbi-copy">
          <p className="morning-brief__kicker">{w.kicker}</p>
          <h2 className="morning-brief__headline mbi-title">{step === 0 ? w.title : w.how}</h2>
          {step === 0 ? <Features /> : <Privacy providerName={providerName} />}
          {step === 0 ? (
            <div className="mbi-actions">
              {dots}
              {on ? null : <button type="button" className="morning-brief__link" onClick={onLater}>{w.later}</button>}
              <button type="button" className="modal-btn modal-btn--primary morning-brief__initial" onClick={() => setStep(1)}>{w.nextStep}</button>
            </div>
          ) : (
            <Actions on={on} available={available} onEnable={onEnable} onLater={() => setStep(0)} onSeen={onSeen} extra={dots} />
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="mbi mbi--type">
      <div className="mbi-copy">
        {head}
        <p className="mbi-lead">{w.lead}</p>
        <Features plain />
        <Privacy providerName={providerName} heading />
        {actions}
      </div>
    </div>
  );
}

/** The sample briefing as a window inside the guide card's stage. */
function BriefWindow({ icons, stage }: { readonly icons: AppIconLookup; readonly stage: boolean }) {
  return (
    <div className="mbg-window" data-stage={stage || undefined}>
      <SampleBriefing icons={icons} header size={[820, 640]} scale={0.46} />
    </div>
  );
}

/** Where the briefing is made: records and threads go to the person's own account and the briefing comes back; Drifty's servers are left out. */
function RoundTrip({ providerName, icons }: { readonly providerName: string; readonly icons: AppIconLookup }) {
  const w = useWords();
  const agent = providerName === "Claude Code" ? "Claude" : icons.Codex ? "Codex" : "ChatGPT";
  return (
    <div className="mbg-trip" aria-hidden="true">
      <div className="mbg-trip__row">
        <span className="mbg-trip__node">
          <span className="mbg-trip__tile"><img src={driftyMark} alt="" /></span>
          <strong>{w.computer}</strong>
          <em>{w.kept}</em>
        </span>
        <span className="mbg-trip__lanes">
          <span className="mbg-trip__lane" data-dir="out"><em>{w.sent}</em></span>
          <span className="mbg-trip__lane" data-dir="in"><em>{w.back2}</em></span>
        </span>
        <span className="mbg-trip__node">
          <span className="mbg-trip__tile"><AppGlyph appName={agent} iconSrc={icons[agent] ?? null} size="md" /></span>
          <strong>{w.account(providerName)}</strong>
          <em>{w.made}</em>
        </span>
      </div>
      <div className="mbg-trip__off">
        <svg className="mbg-trip__never" viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeWidth="1.4" />
          <path d="M3.6 12.4 12.4 3.6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
        <em>{w.notServer}</em>
      </div>
    </div>
  );
}

/**
 * The introduction in the onboarding guide's card: the same shell, progress dots, type and button pair
 * as the intro after onboarding, with the briefing itself on the stage. guide: two cards (what it gives,
 * then where it is made); guideOne: one card; guideStage: two cards on the sign-up screen's green stage.
 */
function GuideIntro({ look, on, available, route, providerName, icons, onEnable, onLater, onSeen }: {
  readonly look: IntroLook;
  readonly on: boolean;
  readonly available: boolean;
  readonly route: IntroRoute;
  readonly providerName: string;
  readonly icons: AppIconLookup;
  readonly onEnable: () => void;
  readonly onLater: () => void;
  readonly onSeen: () => void;
}) {
  const w = useWords();
  const { effectiveLanguage } = useLocalization();
  const language = effectiveLanguage === "ko" ? "ko" : "en";
  const single = look === "guideOne";
  const stage = look === "guideStage";
  const big = BIG_LOOKS.includes(look);
  // Design review: how the second card draws where the briefing is made (?briefTrip=).
  const tripValue = useBriefReviewValue("briefTrip");
  const trip: TripStyle = TRIP_STYLES.find((candidate) => candidate === tripValue) ?? "tile";
  // Design review: a whole scene for both cards, designed from scratch (?briefScene=).
  const sceneValue = useBriefReviewValue("briefScene");
  const scene: IntroScene | null = big ? INTRO_SCENES.find((candidate) => candidate === sceneValue) ?? null : null;
  const [step, setStep] = useState<0 | 1>(0);
  const [direction, setDirection] = useState<"initial" | "forward" | "backward">("initial");
  // Like the guide, the first button's focus ring shows only once the person uses the keyboard.
  const [keyboard, setKeyboard] = useState(false);
  useEffect(() => {
    if (keyboard) return undefined;
    const mark = (event: KeyboardEvent) => { if (!event.metaKey && !event.ctrlKey) setKeyboard(true); };
    window.addEventListener("keydown", mark, true);
    return () => window.removeEventListener("keydown", mark, true);
  }, [keyboard]);
  const go = (next: 0 | 1) => { setDirection(next > step ? "forward" : "backward"); setStep(next); };
  const last = single || step === 1;
  const primary = !last
    ? { label: w.nextStep, run: () => go(1) }
    : on ? { label: w.seen, run: onSeen } : available ? { label: w.enable, run: onEnable } : null;
  // Already on, a single card has nothing to skip to but the briefing itself: one button.
  const secondary = !single && step === 1
    ? { label: w.back, run: () => go(0) }
    : on ? (single ? null : { label: w.skip, run: onSeen }) : { label: w.later, run: onLater };
  // The second card names the route: the person's own CLI, Drifty Cloud, or neither yet.
  const title = single || step === 0 ? w.gTitle : route === "cloud" ? w.gCloudTitle : route === "none" ? w.gNoneTitle : w.gSendTitle(providerName);
  const body = single
    ? (route === "cli" ? w.gOneBody(providerName) : w.gOneBodyCloud)
    : step === 0 ? (route === "cli" ? w.gBody : w.gBodyCloud)
    : route === "cloud" ? w.gCloudBody : route === "none" ? w.gNoneBody : w.gSendBody;
  return (
    <div
      className="mbg"
      data-look={look}
      data-big={big || undefined}
      data-step={step}
      data-direction={direction}
      data-keyboard={keyboard || undefined}
      onKeyDown={(event) => {
        if (single || event.altKey || event.metaKey || event.ctrlKey) return;
        if (event.key === "ArrowRight" && step === 0) { event.preventDefault(); go(1); }
        else if (event.key === "ArrowLeft" && step === 1) { event.preventDefault(); go(0); }
      }}
    >
      <div className="post-onboarding-sidebar-guide__left">
        <div className="post-onboarding-sidebar-guide__header">
          {single ? (
            <span className="mbg-kicker">{w.kicker}</span>
          ) : (
            <div className="post-onboarding-sidebar-guide__dots" aria-label={w.progress(step + 1, 2)}>
              <i aria-hidden="true" data-active={step === 0 || undefined} />
              <i aria-hidden="true" data-active={step === 1 || undefined} />
            </div>
          )}
        </div>
        <div className="post-onboarding-sidebar-guide__copy" role="status" aria-live="polite" aria-atomic="true">
          <div className="mbg-page" key={step}>
            <h2><GuidePhrases text={title} language={language} /></h2>
            <p><GuidePhrases text={body} language={language} /></p>
            {last && !on && !available && route !== "none" ? <p className="mbg-fine">{w.needsCli}</p> : null}
          </div>
        </div>
        <div className="post-onboarding-sidebar-guide__actions">
          {secondary ? <button type="button" className="app-btn app-btn--quiet" onClick={secondary.run}>{secondary.label}</button> : <span />}
          {primary ? (
            <button type="button" className="app-btn app-btn--primary morning-brief__initial" onClick={primary.run}>
              {primary.label}
              {last ? null : (
                <svg className="post-onboarding-sidebar-guide__next-arrow" viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
            </button>
          ) : null}
        </div>
      </div>
      <div className="post-onboarding-sidebar-guide__visual mbg-visual" data-stage={stage || look === "guideReal" || undefined} data-tone={big && !scene ? look : undefined} data-scene={scene ?? undefined}>
        <div className="mbg-page mbg-page--visual" key={step}>
          {scene ? <SceneVisual scene={scene} step={step} route={route} providerName={providerName} />
            : !big
            ? (step === 0 ? <BriefWindow icons={icons} stage={stage} /> : <RoundTrip providerName={providerName} icons={icons} />)
            : step === 1 ? (trip === "tile" ? <BigTrip providerName={providerName} route={route} /> : <TripVisual style={trip} route={route} providerName={providerName} />)
            : look === "guideReal" ? <BigReal icons={icons} />
            : look.startsWith("guideNet") ? <NetVisual conversations={route === "cli"} clawd={trip === "clawd" || trip === "cardClawd"} />
            : <JoinVisual icons={icons} ribbon={look === "guideTint"} sources={look === "guideChips"} />}
        </div>
      </div>
    </div>
  );
}


function useSampleBrief() {
  const { effectiveLanguage } = useLocalization();
  return useMemo(() => {
    const today = new Date();
    const day = today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0") + "-" + String(today.getDate()).padStart(2, "0");
    return previewBriefDay(day, shiftIsoDate(day, -1), effectiveLanguage);
  }, [effectiveLanguage]);
}

function useClock() {
  const { effectiveLanguage } = useLocalization();
  return (iso: string | undefined) => iso ? new Intl.DateTimeFormat(effectiveLanguage === "ko" ? "ko-KR" : "en-US", { hour: "numeric", minute: "2-digit" }).format(new Date(iso)) : "";
}

const CHECK = <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 8.4 6.8 11 12 5.4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>;

function dateLabel(day: string, language: string): string {
  return new Intl.DateTimeFormat(language === "ko" ? "ko-KR" : "en-US", { month: "long", day: "numeric", weekday: "short" }).format(new Date(day + "T12:00:00"));
}

function agentIcon(app: string | undefined): string {
  return app === "claude" ? claudeIcon : codexIcon;
}

/**
 * Yesterday's finished work as three chips joining into the first thing to pick up today, drawn at
 * reading size from the sample briefing. ribbon adds yesterday's strip in the category colours.
 */
function JoinVisual({ icons, ribbon, sources = false }: { readonly icons: AppIconLookup; readonly ribbon: boolean; readonly sources?: boolean }) {
  const w = useWords();
  const { effectiveLanguage } = useLocalization();
  const clock = useClock();
  const brief = useSampleBrief();
  const done = (brief.done ?? []).slice(0, 3);
  const first = brief.items[0];
  const thread = first?.threads[0];
  const appIcon = first?.apps?.map((app) => icons[app]).find(Boolean) ?? null;
  const runs = brief.dayRuns ?? [];
  const start = runs[0]?.from ?? 0;
  const span = Math.max(1, (runs[runs.length - 1]?.to ?? 1440) - start);
  return (
    <div className="mbh-join" aria-hidden="true">
      <p className="mbh-join__label"><span>{w.done}</span><em>{dateLabel(brief.sourceDay, effectiveLanguage)}</em></p>
      {ribbon ? (
        <div className="mbh-ribbon">
          {runs.map((run) => <i key={run.from} style={{ left: ((run.from - start) / span) * 100 + "%", width: ((run.to - run.from) / span) * 100 + "%", background: "var(--category-" + run.category.replace(/_/g, "-") + ")" }} />)}
        </div>
      ) : null}
      <ul className="mbh-chips">
        {done.map((entry) => (
          <li key={entry.title}>
            {sources
              ? <span className="mbh-chips__source"><img src={agentIcon(entry.threads[0]?.app)} alt="" data-agent={entry.threads[0]?.app} /></span>
              : <span className="mbh-chips__check">{CHECK}</span>}
            <span className="mbh-chips__title">{entry.title}</span>
            <time>{clock(entry.threads[0]?.lastAt)}</time>
          </li>
        ))}
      </ul>
      <svg className="mbh-lines" viewBox="0 0 300 40" preserveAspectRatio="none" aria-hidden="true">
        <path d="M70 0 C70 24 150 16 150 40" vectorEffect="non-scaling-stroke" />
        <path d="M150 0 L150 40" vectorEffect="non-scaling-stroke" />
        <path d="M230 0 C230 24 150 16 150 40" vectorEffect="non-scaling-stroke" />
      </svg>
      {first ? (
        <div className="mbh-today">
          <span className="mbh-today__icon">{appIcon ? <img src={appIcon} alt="" /> : <img src={agentIcon(thread?.app)} alt="" data-agent={thread?.app} />}</span>
          <span className="mbh-today__body">
            <span className="mbh-today__kicker">{w.firstToday}</span>
            <strong>{first.title}</strong>
            <span className="mbh-today__left">{first.openSignal}</span>
            <span className="mbh-today__source"><img src={agentIcon(thread?.app)} alt="" data-agent={thread?.app} />{thread?.folder} · {clock(thread?.lastAt)}</span>
          </span>
        </div>
      ) : null}
    </div>
  );
}

/** The real sample briefing at reading size, opened on today's list and running off the stage's edges. */
function BigReal({ icons }: { readonly icons: AppIconLookup }) {
  return (
    <div className="mbh-real">
      <SampleBriefing icons={icons} header size={[1000, 640]} scale={0.74} />
    </div>
  );
}

/** Where it is made, in the apps' own icons at full size. */
function BigTrip({ providerName, route = "cli" }: { readonly providerName: string; readonly route?: IntroRoute }) {
  const w = useWords();
  const cloud = route === "cloud";
  const none = route === "none";
  return (
    <div className="mbh-trip" aria-hidden="true">
      <div className="mbh-trip__row">
        <span className="mbh-trip__node">
          <img className="mbh-trip__app" src={driftyIcon} alt="" />
          <strong>{w.computer}</strong>
          <em>{w.kept}</em>
        </span>
        <span className="mbg-trip__lanes mbh-trip__lanes" data-off={none || undefined}>
          <span className="mbg-trip__lane" data-dir="out"><em>{cloud ? w.sentCloud : w.sent}</em></span>
          <span className="mbg-trip__lane" data-dir="in"><em>{w.back2}</em></span>
        </span>
        {cloud ? (
          // Drifty Cloud: made by Claude on Drifty's account, charged to the person's credits.
          <span className="mbh-trip__node">
            <span className="mbh-trip__pair">
              <span className="mbh-trip__tile"><img src={claudeIcon} alt="" /></span>
              <span className="mbh-trip__tile mbh-trip__tile--alt mbh-trip__tile--mark"><img src={driftyMark} alt="" /></span>
            </span>
            <strong>Drifty Cloud</strong>
            <em>{w.cloudMade}</em>
          </span>
        ) : (
          <span className="mbh-trip__node" data-off={none || undefined}>
            <span className="mbh-trip__pair">
              <span className="mbh-trip__tile"><img src={providerName === "Claude Code" ? claudeIcon : codexIcon} alt="" /></span>
              {providerName === "Claude Code" ? null : <span className="mbh-trip__tile mbh-trip__tile--alt"><img src={claudeIcon} alt="" /></span>}
            </span>
            <strong>{none ? w.noneAccount : w.account(providerName)}</strong>
            <em>{none ? w.noneMade : providerName === "Claude Code" ? w.made : w.orClaude}</em>
          </span>
        )}
      </div>
      <p className="mbh-trip__never">
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeWidth="1.4" />
          <path d="M3.6 12.4 12.4 3.6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
        {cloud ? w.neverCloud : none ? w.noneNever : w.notServer}
      </p>
    </div>
  );
}


/* Where the briefing reads from, as Dayflow draws its sources: the conversations (Codex, Claude) and the
   apps and sites in yesterday's records, joining at Drifty on this computer and running into the briefing.
   Fixed coordinates in a 440 x 410 box. On the dev server the apps are review icons; the app itself would
   use the person's own most-used apps from yesterday. */
const NET_APPS = [
  { key: "Google Chrome", x: 56, y: 44 },
  { key: "site:github.com", x: 92, y: 138 },
  { key: "site:docs.google.com", x: 220, y: 150 },
  { key: "Notion", x: 348, y: 138 },
  { key: "Slack", x: 384, y: 44 },
] as const;
const NET_AGENTS = [{ app: "codex", x: 156, y: 64 }, { app: "claude", x: 284, y: 64 }] as const;
/** Drifty Cloud reads no conversations: two more of yesterday's apps take the agents' places. */
const NET_MORE_APPS = [{ key: "KakaoTalk", x: 156, y: 64 }, { key: "Microsoft PowerPoint", x: 284, y: 64 }] as const;
const NET_NODE = { x: 220, y: 228 };

function NetVisual({ conversations = true, clawd = false }: { readonly conversations?: boolean; readonly clawd?: boolean }) {
  const w = useWords();
  const { effectiveLanguage } = useLocalization();
  const brief = useSampleBrief();
  const icons = useMemo(() => previewAppIcons(["Google Chrome", "Slack", "Notion", "KakaoTalk", "Microsoft PowerPoint"], ["github.com", "docs.google.com"]), []);
  const first = brief.items[0];
  const apps = [...NET_APPS, ...(conversations ? [] : NET_MORE_APPS)].filter((app) => icons[app.key]);
  const agents = conversations ? NET_AGENTS : [];
  const curve = (x: number, y: number) => "M" + x + " " + y + " C" + x + " " + (y + NET_NODE.y) / 2 + " " + NET_NODE.x + " " + (NET_NODE.y - 60) + " " + NET_NODE.x + " " + NET_NODE.y;
  return (
    <div className="mbn" aria-hidden="true">
      <svg className="mbn__lines" viewBox="0 0 440 410">
        {[...apps, ...agents].map((point) => <path key={point.x + "-" + point.y} d={curve(point.x, point.y)} />)}
        <path d={"M" + NET_NODE.x + " " + NET_NODE.y + " L" + NET_NODE.x + " 268"} />
      </svg>
      {apps.map((app) => <span key={app.key} className="mbn__dot mbn__dot--app" style={{ left: app.x, top: app.y }}><img src={icons[app.key]} alt="" /></span>)}
      {agents.map((agent) => clawd && agent.app === "claude"
        ? <span key={agent.app} className="mbn__clawd" style={{ left: agent.x, top: agent.y }}><PixelClawd size={58} /></span>
        : <span key={agent.app} className="mbn__dot mbn__dot--agent" style={{ left: agent.x, top: agent.y }}><img src={agentIcon(agent.app)} alt="" data-agent={agent.app} /></span>)}
      <span className="mbn__dot mbn__dot--node" style={{ left: NET_NODE.x, top: NET_NODE.y }}><img src={driftyMark} alt="" /></span>
      {first ? (
        <div className="mbn__card">
          <span className="mbn__done"><span className="mbh-chips__check">{CHECK}</span>{w.doneCount((brief.done ?? []).length)}<em>{dateLabel(brief.sourceDay, effectiveLanguage)}</em></span>
          <span className="mbh-today__kicker">{w.firstToday}</span>
          <strong>{first.title}</strong>
          <span className="mbh-today__left">{first.openSignal}</span>
        </div>
      ) : null}
    </div>
  );
}


/* ---- Where it is made, without tiles (owner review 2026-12-11) ----
   circle: the same frosted circles as the first card; bare: the marks alone; clawd: Claude as a pixel
   creature, after the one Dayflow draws for Claude Code; cardClawd and cardCat: the made briefing as a
   card with a character beside it, as Dayflow's second card does, Claude's creature or Drifty's own cat. */
export const TRIP_STYLES = ["tile", "circle", "bare", "clawd", "cardClawd", "cardCat"] as const;
export type TripStyle = (typeof TRIP_STYLES)[number];

const CLAWD_ROWS = [
  ".XXXXXXXXXX.",
  ".XXEXXXXEXX.",
  ".XXEXXXXEXX.",
  "XXXXXXXXXXXX",
  "XXXXXXXXXXXX",
  ".XXXXXXXXXX.",
  ".XXXXXXXXXX.",
  ".X.X....X.X.",
  ".X.X....X.X.",
];

/** A pixel creature in Claude's orange: a body, two eyes, arms and four legs on a 12 x 9 grid. */
function PixelClawd({ size = 56 }: { readonly size?: number }) {
  return (
    <svg className="mb-clawd" viewBox="0 0 12 9" width={size} height={(size * 9) / 12} shapeRendering="crispEdges" aria-hidden="true">
      {CLAWD_ROWS.flatMap((row, y) => [...row].map((cell, x) => cell === "." ? null : (
        <rect key={x + "-" + y} x={x} y={y} width={1.02} height={1.02} fill={cell === "E" ? "#2b1f19" : "#d97757"} />
      )))}
    </svg>
  );
}

/** Drifty's own cat, sitting: the desktop pet's ivory coat. */
function SittingCat({ scale = 0.6, facing = "right", coat = "ivory" }: { readonly scale?: number; readonly facing?: "left" | "right"; readonly coat?: "ivory" | "charcoal" }) {
  return (
    <span className="mb-cat" style={{ ["--mb-cat-k" as string]: String(scale) }} aria-hidden="true">
      <span className="mb-cat__floor" />
      <span className="mb-cat__body" style={coat === "ivory" ? IVORY_CAT_STYLE : getPetModeCoatStyle(coat)}>
        <PetModeCat phase="idle" facing={facing} coat={coat} pawFrame={0} publishHitRegion={false} decorative />
      </span>
    </span>
  );
}

function NeverLine({ route }: { readonly route: IntroRoute }) {
  const w = useWords();
  return (
    <p className="mbh-trip__never">
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeWidth="1.4" />
        <path d="M3.6 12.4 12.4 3.6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
      {route === "cloud" ? w.neverCloud : route === "none" ? w.noneNever : w.notServer}
    </p>
  );
}

function TripVisual({ style, route, providerName }: { readonly style: TripStyle; readonly route: IntroRoute; readonly providerName: string }) {
  const w = useWords();
  const brief = useSampleBrief();
  const cloud = route === "cloud";
  const claude = cloud || providerName === "Claude Code";
  const makerMark = claude ? claudeIcon : codexIcon;
  const makerName = cloud ? "Drifty Cloud" : route === "none" ? w.noneAccount : w.account(providerName);
  const makerSub = cloud ? w.cloudMade : route === "none" ? w.noneMade : providerName === "Claude Code" ? w.made : w.orClaude;
  if (style === "cardClawd" || style === "cardCat") {
    const first = brief.items[0];
    const character = style === "cardCat" ? <SittingCat scale={0.56} facing="left" /> : claude ? <PixelClawd size={54} /> : null;
    return (
      <div className="mbt-card-wrap" data-style={style} aria-hidden="true">
        <div className="mbt-card">
          <span className="mbh-today__kicker">{w.firstToday}</span>
          <strong>{first?.title}</strong>
          <span className="mbh-today__left">{first?.openSignal}</span>
          <span className="mbt-card__foot">
            <img src={makerMark} alt="" data-agent={claude ? "claude" : "codex"} />
            {cloud ? w.madeCloud : w.madeWith(providerName)}
            <em>· {w.keptHere}</em>
          </span>
          {character ? <span className="mbt-card__character">{character}</span> : null}
        </div>
        <NeverLine route={route} />
      </div>
    );
  }
  const left = style === "bare"
    ? <img className="mbt-mark mbt-mark--drifty" src={driftyMark} alt="" />
    : <span className="mbt-dot"><img src={driftyMark} alt="" className="mbt-dot__drifty" /></span>;
  const right = style === "clawd" && claude
    ? <span className="mbt-clawd"><PixelClawd size={66} /></span>
    : style === "bare"
      ? <img className="mbt-mark" src={makerMark} alt="" data-agent={claude ? "claude" : "codex"} />
      : <span className="mbt-dot mbt-dot--maker"><img src={makerMark} alt="" data-agent={claude ? "claude" : "codex"} /></span>;
  return (
    <div className="mbh-trip mbt" data-style={style} aria-hidden="true">
      <div className="mbh-trip__row">
        <span className="mbh-trip__node">
          <span className="mbt-visual">{left}</span>
          <strong>{w.computer}</strong>
          <em>{w.kept}</em>
        </span>
        <span className="mbg-trip__lanes mbh-trip__lanes" data-off={route === "none" || undefined}>
          <span className="mbg-trip__lane" data-dir="out"><em>{cloud ? w.sentCloud : w.sent}</em></span>
          <span className="mbg-trip__lane" data-dir="in"><em>{w.back2}</em></span>
        </span>
        <span className="mbh-trip__node" data-off={route === "none" || undefined}>
          <span className="mbt-visual">{right}</span>
          <strong>{makerName}</strong>
          <em className="mbt-sub">{style === "clawd" && !claude && route === "cli" ? <PixelClawd size={14} /> : null}{makerSub}</em>
        </span>
      </div>
      <NeverLine route={route} />
    </div>
  );
}


/* ---- Scenes (owner review 2026-12-11: score the look, design again from scratch, loop) ----
   Quiet stage, one rich thing on it. stack: yesterday's finished work and today's first card as two
   sheets, the cat on top; ribbon: yesterday as Drifty's own day strip in category colours with the
   finished work pinned on it; orbit: the sources in one even arc joining at today's card; sheet: the
   briefing as one sheet of paper with the cat beside it. Both cards keep the same composition; the second
   adds who made it and what is never sent. */
export const INTRO_SCENES = ["stack", "ribbon", "orbit", "sheet", "ribbon2", "sheet2", "ribbon3", "sheet3"] as const;
export type IntroScene = (typeof INTRO_SCENES)[number];
type Words = ReturnType<typeof useWords>;

function sceneMaker(route: IntroRoute, providerName: string, w: Words) {
  const claude = route === "cloud" || providerName === "Claude Code";
  return { mark: claude ? claudeIcon : codexIcon, agent: claude ? "claude" : "codex", line: route === "cloud" ? w.madeCloud : w.madeWith(providerName) };
}

function SceneMade({ route, providerName }: { readonly route: IntroRoute; readonly providerName: string }) {
  const w = useWords();
  const m = sceneMaker(route, providerName, w);
  return <span className="mbs-made"><img src={m.mark} alt="" data-agent={m.agent} />{m.line}<em>· {w.keptHere}</em></span>;
}

function SceneToday({ className = "", made, route, providerName, kicker = true }: { readonly className?: string; readonly made: boolean; readonly route: IntroRoute; readonly providerName: string; readonly kicker?: boolean }) {
  const w = useWords();
  const first = useSampleBrief().items[0];
  return (
    <div className={"mbs-today " + className}>
      {kicker ? <span className="mbs-kicker">{w.firstToday}</span> : null}
      <strong>{first?.title}</strong>
      <span className="mbs-left">{first?.openSignal}</span>
      {made ? <SceneMade route={route} providerName={providerName} /> : null}
    </div>
  );
}

function SceneDone({ times = true, limit = 3 }: { readonly times?: boolean; readonly limit?: number }) {
  const brief = useSampleBrief();
  const clock = useClock();
  return (
    <ul className="mbs-done">
      {(brief.done ?? []).slice(0, limit).map((entry) => (
        <li key={entry.title}>
          <span className="mbs-check">{CHECK}</span>
          <span className="mbs-done__title">{entry.title}</span>
          {times ? <time>{clock(entry.threads[0]?.lastAt)}</time> : null}
        </li>
      ))}
    </ul>
  );
}

function useDayHead() {
  const { effectiveLanguage } = useLocalization();
  const brief = useSampleBrief();
  const ko = effectiveLanguage === "ko";
  const long = new Intl.DateTimeFormat(ko ? "ko-KR" : "en-US", { month: "long", day: "numeric", weekday: "long" }).format(new Date(brief.day + "T12:00:00"));
  return { yesterday: dateLabel(brief.sourceDay, effectiveLanguage), today: long, title: ko ? long + " 브리핑" : "Briefing, " + long, hour: (h: number) => ko ? h + "시" : (h % 12 || 12) + (h < 12 ? "am" : "pm") };
}

/** Yesterday as Drifty's day strip: category colours along the hours, the finished work pinned where it ended. */
function DayStrip({ from = 9, to = 22, pins = true, callouts = false }: { readonly from?: number; readonly to?: number; readonly pins?: boolean; readonly callouts?: boolean }) {
  const clock = useClock();
  const brief = useSampleBrief();
  const head = useDayHead();
  const start = from * 60;
  const span = (to - from) * 60;
  const at = (minutes: number) => Math.max(0, Math.min(100, ((minutes - start) / span) * 100));
  const ends = (brief.done ?? []).map((entry) => { const d = new Date(entry.threads[0]?.lastAt ?? ""); return d.getHours() * 60 + d.getMinutes(); }).filter((m) => Number.isFinite(m));
  return (
    <div className="mbs-strip">
      <div className="mbs-strip__bar">
        {(brief.dayRuns ?? []).map((run) => <i key={run.from} style={{ left: at(run.from) + "%", width: at(run.to) - at(run.from) + "%", background: "var(--category-" + run.category.replace(/_/g, "-") + ")" }} />)}
      </div>
      {pins ? ends.map((minutes) => <span key={minutes} className="mbs-strip__pin" style={{ left: at(minutes) + "%" }}>{CHECK}</span>) : null}
      {callouts ? (brief.done ?? []).map((entry, index) => {
        const d = new Date(entry.threads[0]?.lastAt ?? "");
        const left = at(d.getHours() * 60 + d.getMinutes());
        return (
          <span key={entry.title} className="mbs-callout" data-row={index % 2} data-side={left > 60 ? "end" : left < 30 ? "start" : "mid"} style={{ left: left + "%" }}>
            <b>{entry.title}</b><time>{clock(entry.threads[0]?.lastAt)}</time>
          </span>
        );
      }) : null}
      <div className="mbs-strip__hours">
        {[9, 12, 15, 18, 21].filter((h) => h >= from && h <= to).map((h) => <span key={h} style={{ left: at(h * 60) + "%" }}>{head.hour(h)}</span>)}
      </div>
    </div>
  );
}

const ORBIT_CLI = ["Google Chrome", "codex", "claude", "Slack", "Notion"] as const;
const ORBIT_CLOUD = ["Google Chrome", "Notion", "Slack", "KakaoTalk", "Microsoft PowerPoint"] as const;
const ORBIT_AT = [[44, 92], [122, 46], [200, 28], [278, 46], [356, 92]] as const;

function SceneVisual({ scene, step, route, providerName }: { readonly scene: IntroScene; readonly step: 0 | 1; readonly route: IntroRoute; readonly providerName: string }) {
  const w = useWords();
  const head = useDayHead();
  const made = step === 1;
  const apps = useMemo(() => previewAppIcons(["Google Chrome", "Slack", "Notion", "KakaoTalk", "Microsoft PowerPoint"], []), []);
  const brief = useSampleBrief();
  const never = made ? <NeverLine route={route} /> : null;
  if (scene === "stack") {
    return (
      <div className="mbs mbs--stack" aria-hidden="true">
        <div className="mbs-stack">
          <div className="mbs-paper mbs-paper--done">
            <p className="mbs-head"><span>{w.done}</span><em>{head.yesterday}</em></p>
            <SceneDone />
            <span className="mbs-stack__cat"><SittingCat scale={0.5} facing="left" /></span>
          </div>
          <SceneToday className="mbs-paper mbs-paper--today" made={made} route={route} providerName={providerName} />
        </div>
        {never}
      </div>
    );
  }
  if (scene === "ribbon" || scene === "ribbon2" || scene === "ribbon3") {
    const doneCount = (brief.done ?? []).length;
    return (
      <div className={"mbs mbs--ribbon mbs--" + scene} aria-hidden="true">
        <div className="mbs-paper mbs-paper--day">
          <p className="mbs-head"><span>{scene === "ribbon" ? w.done : w.doneCount(doneCount)}</span><em>{head.yesterday}</em></p>
          <DayStrip callouts={scene === "ribbon3"} pins={scene !== "ribbon3"} />
          {scene === "ribbon" ? <SceneDone /> : null}
        </div>
        <SceneToday className="mbs-paper mbs-paper--today" made={made} route={route} providerName={providerName} />
        {never}
      </div>
    );
  }
  if (scene === "orbit") {
    const keys = route === "cloud" ? ORBIT_CLOUD : ORBIT_CLI;
    const makerKey = route === "cli" ? (providerName === "Claude Code" ? "claude" : "codex") : null;
    return (
      <div className="mbs mbs--orbit" aria-hidden="true">
        <svg className="mbs-orbit__lines" viewBox="0 0 400 380">
          {ORBIT_AT.map(([x, y]) => <path key={x} d={"M" + x + " " + (y + 26) + " C" + x + " " + (y + 90) + " 200 120 200 176"} />)}
        </svg>
        {keys.map((key, index) => {
          const src = key === "codex" ? codexIcon : key === "claude" ? claudeIcon : apps[key];
          if (!src) return null;
          return (
            <span key={key} className="mbs-orbit__dot" style={{ left: ORBIT_AT[index][0], top: ORBIT_AT[index][1] }} data-dim={made && key !== makerKey ? true : undefined} data-maker={made && key === makerKey ? true : undefined}>
              <img src={src} alt="" data-agent={key === "codex" ? "codex" : undefined} />
            </span>
          );
        })}
        <span className="mbs-orbit__join"><img src={driftyMark} alt="" /></span>
        <SceneToday className="mbs-paper mbs-paper--today" made={made} route={route} providerName={providerName} />
        {made ? <span className="mbs-orbit__never">{never}</span> : null}
      </div>
    );
  }
  return (
    <div className={"mbs mbs--sheet mbs--" + scene} aria-hidden="true">
      <div className="mbs-sheet">
        <p className="mbs-sheet__date">{head.title}</p>
        {scene === "sheet3" ? <DayStrip pins={false} /> : null}
        <p className="mbs-sheet__label">{w.done}</p>
        <SceneDone times={false} limit={scene === "sheet3" ? 2 : 3} />
        <p className="mbs-sheet__label">{w.next}</p>
        <SceneToday className="mbs-sheet__first" made={false} kicker={false} route={route} providerName={providerName} />
        {made ? <SceneMade route={route} providerName={providerName} /> : null}
        {scene === "sheet"
          ? <span className="mbs-sheet__cat"><SittingCat scale={0.5} facing="left" /></span>
          : (
            // The charcoal cat on light, the ivory one on dark, so it always stands out from the stage.
            <>
              <span className="mbs-sheet__cat" data-for="light"><SittingCat scale={0.58} facing="left" coat="charcoal" /></span>
              <span className="mbs-sheet__cat" data-for="dark"><SittingCat scale={0.58} facing="left" /></span>
            </>
          )}
      </div>
      {scene === "sheet" ? never : null}
    </div>
  );
}
