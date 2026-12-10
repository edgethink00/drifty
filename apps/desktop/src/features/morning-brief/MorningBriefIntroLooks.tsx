import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { shiftIsoDate } from "@drifty/domain";
import { AppGlyph } from "../../components/AppGlyph";
import driftyMark from "../../assets/drifty-mark.svg";
import { useLocalization } from "../localization/LocalizationContext";
import { previewBriefDay } from "./briefFixture";
import { BriefStandupView, type AppIconLookup } from "./MorningBriefStandup";
import type { MorningBriefController } from "./useMorningBrief";

/**
 * Design review only (?briefIntro=, dev server): four ways to introduce the briefing, each with a
 * real briefing drawn from made-up sample data in place of a drawing. ?briefIntroFor=on shows the
 * once-only version for someone whose briefing is already on (a connected Codex or Claude Code).
 */
export const INTRO_LOOKS = ["split", "cover", "steps", "type", "split2", "cover2", "cover3"] as const;
export type IntroLook = (typeof INTRO_LOOKS)[number];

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

export function IntroLookView({ look, on, available, providerName, icons, onEnable, onLater, onSeen }: {
  readonly look: IntroLook;
  /** The briefing is already on: this is the once-only introduction before the first one. */
  readonly on: boolean;
  readonly available: boolean;
  readonly providerName: string;
  readonly icons: AppIconLookup;
  readonly onEnable: () => void;
  readonly onLater: () => void;
  readonly onSeen: () => void;
}) {
  const w = useWords();
  const [step, setStep] = useState<0 | 1>(0);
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
