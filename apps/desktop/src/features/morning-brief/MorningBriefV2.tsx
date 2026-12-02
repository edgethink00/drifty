import { useState, type ReactNode } from "react";
import { useLocalization } from "../localization/LocalizationContext";
import { DISPLAY_LANGUAGES } from "../localization/languageCatalog";
import { ItemLead, ScreenShot, type BriefLayoutProps } from "./MorningBriefLayouts";
import { PROVIDER_NAMES, ThreadGlyph, useCopy } from "./MorningBriefParts";
import { briefDayLabel, type MorningBriefController } from "./useMorningBrief";
import type { BriefDay, BriefFeedback, BriefItem } from "./briefTypes";

/**
 * v2.0 review candidates, one per narrative taken from the reference research:
 * hand-off (Dayflow, Agent HQ), morning ritual (Sunsama, Notion, Slack),
 * resume where you stopped (Recall, Chrome, Word), project pulse (Linear) and
 * review a proposed plan (Sunsama's Review Plan with its agent's explanation).
 * Dev server only (?briefLayout=v2-*), like the v1 candidates.
 */
export const BRIEF_V2_LAYOUTS = ["v2-handoff", "v2-ritual", "v2-resume", "v2-pulse", "v2-review"] as const;
export type BriefV2Layout = (typeof BRIEF_V2_LAYOUTS)[number];

const V2_COPY = {
  ko: {
    yesterday: (threads: number, items: number) => "어제 에이전트 대화 " + threads + "개를 읽고, 이어서 할 일 " + items + "가지를 찾았어요.",
    cadenceTitle: "이 목록을 언제 받을까요?",
    cadenceBody: "아침에 Drifty를 열면 준비돼 있어요. 나중에 설정에서 바꿀 수 있어요.",
    cadence: { weekdays: "평일 아침", daily: "매일 아침", off: "받지 않기" },
    cadenceSaved: (choice: string) => choice + "으로 정했어요. 설정에서 언제든 바꿀 수 있어요.",
    cadenceOff: "다음부터 만들지 않을게요. 설정에서 다시 켤 수 있어요.",
    resume: (app: string) => app + "에서 이어가기",
    resumed: "복사했어요. 붙여 넣으면 이어져요",
    copy: "프롬프트만 복사",
    copied: "복사했어요",
    skip: "치우기",
    skipAsk: "왜 치우나요? 내일 목록에 반영할게요.",
    reasons: { unrelated: "지금 하는 일과 상관없어요", done: "이미 끝냈어요", wrong: "내용이 틀렸어요", prompt: "프롬프트가 별로예요" },
    undo: "되돌리기",
    skipped: (reason: string) => "치웠어요 · " + reason,
    finished: "끝냈어요",
    agentSaid: "에이전트가 남긴 말",
    nextStep: "다음 할 일",
    prompt: "붙여 넣을 프롬프트",
    hoursAgo: (hours: number) => hours <= 0 ? "방금" : hours + "시간 전",
    yesterdayAt: (time: string) => "어제 " + time,
    handoffTitle: (count: number) => "에이전트에게 맡겨 둔 일 " + count + "가지",
    handoffSub: "어제 대화가 멈춘 곳이에요. 고르면 그 대화로 이어가요.",
    ritualYesterday: "어제",
    ritualThreads: "에이전트 대화",
    ritualOpen: "남은 일",
    ritualDone: "끝낸 일",
    ritualTitle: "오늘 이어서 할 일을 골라 주세요",
    ritualSub: "고른 것만 오늘 목록에 남겨요. 나머지는 내일 다시 보여줄게요.",
    ritualPick: "오늘 할래요",
    ritualPicked: "골랐어요",
    ritualStart: (count: number) => count + "가지로 오늘 시작",
    ritualNone: "하나 이상 골라 주세요",
    ritualToday: "오늘 할 일",
    ritualBack: "다시 고르기",
    resumeHello: "좋은 아침이에요",
    resumeLatest: "가장 최근에 멈춘 곳",
    resumeOthers: "다른 멈춘 곳",
    pulseTitle: "어제 프로젝트 소식",
    pulseSub: "에이전트 대화가 끝난 자리를 프로젝트별로 모았어요.",
    status: { decide: "결정 기다림", check: "확인 필요", open: "이어서 할 일" },
    groups: { morning: "어제 오전", afternoon: "어제 오후", evening: "어제 저녁", unknown: "어제" },
    reviewTitle: "오늘 이어갈 계획",
    reviewSub: (count: number) => "어제 대화에서 남은 일 " + count + "가지를 오늘 계획에 넣었어요. 빼거나 되돌릴 수 있어요.",
    reviewProposed: "Drifty가 넣은 것",
    reviewAdded: (count: number) => count + "가지 넣음",
    undoAll: "모두 되돌리기",
    replan: "다시 만들기",
    reviewEmpty: "오늘 계획이 비었어요. 왼쪽에서 다시 넣을 수 있어요.",
    explainTitle: "왜 이렇게 짰나요",
    explainHide: "설명 닫기",
    explainRead: (threads: number, items: number) => "어제 에이전트 대화 " + threads + "개를 읽었어요. 끝나지 않고 멈춘 곳이 " + items + "군데 있어서 오늘 계획에 넣었어요.",
    explainOrder: "순서",
    explainStatus: { decide: "대화가 질문으로 끝나서 답을 기다리고 있어요. 그래서 맨 앞에 뒀어요.", check: "에이전트가 한 번 확인해 달라고 했어요.", open: "에이전트가 남은 일을 정리해 뒀어요." },
    explainStopped: (when: string) => when + "에 멈췄어요.",
    explainEvidence: "근거",
    explainWeak: (title: string) => "‘" + title + "’ — 대화에만 근거가 있고, 어제 화면 기록에서는 확인되지 않았어요.",
    explainAllGood: "모두 에이전트 대화와 어제 화면 기록 양쪽에서 확인됐어요.",
    explainNoTime: "걸리는 시간은 알 수 없어서 넣지 않았어요.",
    ask: "이 계획에 대해 묻거나 고쳐 달라고 하기",
    askSent: "시안에서는 여기서 멈춰요. 실제로는 Drifty 채팅으로 이어져요.",
  },
  en: {
    yesterday: (threads: number, items: number) => "Read " + threads + " agent threads from yesterday and found " + items + " things to pick up.",
    cadenceTitle: "When should this list be ready?",
    cadenceBody: "It waits for you when you open Drifty in the morning. You can change this in Settings.",
    cadence: { weekdays: "Weekday mornings", daily: "Every morning", off: "Don't make it" },
    cadenceSaved: (choice: string) => choice + " it is. You can change this in Settings any time.",
    cadenceOff: "It won't be made from now on. You can turn it back on in Settings.",
    resume: (app: string) => "Continue in " + app,
    resumed: "Copied. Paste it to continue",
    copy: "Copy prompt only",
    copied: "Copied",
    skip: "Dismiss",
    skipAsk: "Why dismiss it? Tomorrow's list will learn from this.",
    reasons: { unrelated: "Not related to what I'm doing", done: "Already done", wrong: "This is wrong", prompt: "The prompt isn't helpful" },
    undo: "Undo",
    skipped: (reason: string) => "Dismissed · " + reason,
    finished: "Done",
    agentSaid: "The agent's last words",
    nextStep: "Next step",
    prompt: "Prompt to paste",
    hoursAgo: (hours: number) => hours <= 0 ? "Just now" : hours + "h ago",
    yesterdayAt: (time: string) => "Yesterday " + time,
    handoffTitle: (count: number) => count + " things left with your agents",
    handoffSub: "Where yesterday's threads stopped. Pick one to continue in that thread.",
    ritualYesterday: "Yesterday",
    ritualThreads: "Agent threads",
    ritualOpen: "Left open",
    ritualDone: "Finished",
    ritualTitle: "Pick what to pick up today",
    ritualSub: "Only what you pick stays on today's list. The rest comes back tomorrow.",
    ritualPick: "Do it today",
    ritualPicked: "Picked",
    ritualStart: (count: number) => "Start the day with " + count,
    ritualNone: "Pick at least one",
    ritualToday: "Today",
    ritualBack: "Pick again",
    resumeHello: "Good morning",
    resumeLatest: "Where you stopped last",
    resumeOthers: "Other places you stopped",
    pulseTitle: "Yesterday's project updates",
    pulseSub: "Where your agent threads ended, grouped by project.",
    status: { decide: "Waiting on you", check: "Needs a check", open: "Next step" },
    groups: { morning: "Yesterday morning", afternoon: "Yesterday afternoon", evening: "Yesterday evening", unknown: "Yesterday" },
    reviewTitle: "Today's plan to pick up",
    reviewSub: (count: number) => "Put " + count + " things left open in yesterday's threads on today's plan. Take any out, or undo it all.",
    reviewProposed: "Added by Drifty",
    reviewAdded: (count: number) => count + " added",
    undoAll: "Undo all",
    replan: "Make again",
    reviewEmpty: "Today's plan is empty. Add items back from the left.",
    explainTitle: "Why this plan",
    explainHide: "Hide",
    explainRead: (threads: number, items: number) => "Read " + threads + " agent threads from yesterday. " + items + " stopped before they were finished, so they are on today's plan.",
    explainOrder: "Order",
    explainStatus: { decide: "The thread ended on a question, so it is waiting on you. That's why it comes first.", check: "The agent asked you to check something.", open: "The agent wrote down what was left." },
    explainStopped: (when: string) => "Stopped " + when.toLowerCase() + ".",
    explainEvidence: "Evidence",
    explainWeak: (title: string) => "“" + title + "” comes from the thread only; yesterday's screen recording does not show it.",
    explainAllGood: "Each one shows in both an agent thread and yesterday's screen recording.",
    explainNoTime: "How long each takes is unknown, so no times are set.",
    ask: "Ask about this plan or ask to change it",
    askSent: "The review stops here. In the app this continues in Drifty Chat.",
  },
};

type V2Copy = (typeof V2_COPY)["en"];
type SkipReason = keyof V2Copy["reasons"];

function useV2Copy(): V2Copy {
  const { effectiveLanguage } = useLocalization();
  return effectiveLanguage === "ko" ? V2_COPY.ko : V2_COPY.en;
}

function lastAt(item: BriefItem): string | undefined {
  const values = item.threads.map((thread) => thread.lastAt).filter((value): value is string => Boolean(value)).sort();
  return values[values.length - 1] ?? item.screen?.at;
}

/** "7시간 전" within half a day, otherwise "어제 오후 6:40", as Word's "Welcome back" and Chrome's cards do. */
function useWhen() {
  const c = useV2Copy();
  const { effectiveLanguage } = useLocalization();
  const locale = DISPLAY_LANGUAGES.find((entry) => entry.value === effectiveLanguage)?.locale ?? "en-US";
  const format = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" });
  return (item: BriefItem): string | null => {
    const at = lastAt(item);
    if (!at) return null;
    const hours = Math.floor((Date.now() - new Date(at).getTime()) / 3_600_000);
    return hours < 12 ? c.hoursAgo(hours) : c.yesterdayAt(format.format(new Date(at)));
  };
}

function Kicker({ today }: { readonly today: string }) {
  const { effectiveLanguage, t } = useLocalization();
  return (
    <p className="morning-brief__kicker">
      {t("brief.header.kicker", { date: briefDayLabel(today, effectiveLanguage) })}
      <span className="status-badge status-badge--beta morning-brief__badge">{t("common.beta")}</span>
    </p>
  );
}

function YesterdayLine({ brief, items }: { readonly brief: BriefDay; readonly items: readonly BriefItem[] }) {
  const c = useV2Copy();
  return <p className="v2-yesterday">{c.yesterday(brief.threadCount, items.length)}</p>;
}

/** Asked once, at the top of the first list, as Linear Pulse and Sunsama ask on first use. Review only: not saved. */
function CadenceCard() {
  const c = useV2Copy();
  const [choice, setChoice] = useState<keyof V2Copy["cadence"] | null>(null);
  const [gone, setGone] = useState(false);
  if (gone) return null;
  if (choice) {
    return (
      <div className="v2-cadence v2-cadence--saved" role="status">
        <span>{choice === "off" ? c.cadenceOff : c.cadenceSaved(c.cadence[choice])}</span>
        <button type="button" className="morning-brief__link" onClick={() => setGone(true)}>OK</button>
      </div>
    );
  }
  return (
    <div className="v2-cadence">
      <div className="v2-cadence__text"><strong>{c.cadenceTitle}</strong><span>{c.cadenceBody}</span></div>
      <div className="v2-cadence__choices" role="group" aria-label={c.cadenceTitle}>
        {(["weekdays", "daily", "off"] as const).map((key) => (
          <button key={key} type="button" className={"v2-chip" + (key === "weekdays" ? " v2-chip--strong" : "")} onClick={() => setChoice(key)}>{c.cadence[key]}</button>
        ))}
      </div>
    </div>
  );
}

function appName(item: BriefItem): string {
  const app = item.threads[0]?.app;
  return app ? PROVIDER_NAMES[app] : "Codex";
}

/** The first action: back into the thread. Opening the thread itself is not wired yet, so it copies the prompt to paste there. */
function ResumeButton({ item, onCopied, size = "md" }: { readonly item: BriefItem; readonly onCopied: () => void; readonly size?: "md" | "lg" }) {
  const c = useV2Copy();
  const { copied, copy } = useCopy(onCopied);
  if (!item.prompt) return null;
  return (
    <button type="button" className={"modal-btn modal-btn--primary v2-resume-btn" + (size === "lg" ? " v2-resume-btn--lg" : "")} onClick={() => copy(item.prompt)}>
      <svg viewBox="0 0 24 24" width={14} height={14} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
      {copied ? c.resumed : c.resume(appName(item))}
    </button>
  );
}

function CopyLink({ item, onCopied }: { readonly item: BriefItem; readonly onCopied: () => void }) {
  const c = useV2Copy();
  const { copied, copy } = useCopy(onCopied);
  if (!item.prompt) return null;
  return <button type="button" className="morning-brief__link" onClick={() => copy(item.prompt)}>{copied ? c.copied : c.copy}</button>;
}

/** Dismiss with a reason, as Dayflow asks after a left swipe. "Already done" counts as done. */
function SkipControl({ brief, position, controller }: { readonly brief: BriefDay; readonly position: number; readonly controller: MorningBriefController }) {
  const c = useV2Copy();
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState<SkipReason | null>(null);
  const current = brief.feedback[String(position)];
  const set = (value: BriefFeedback | null) => controller.setFeedback(brief.day, position, value);
  if (current === "done" || current === "not_useful") {
    return (
      <span className="v2-skipped">
        {current === "done" ? c.finished : c.skipped(reason ? c.reasons[reason] : c.skip)}
        <button type="button" className="morning-brief__link" onClick={() => { set(null); setReason(null); }}>{c.undo}</button>
      </span>
    );
  }
  if (!asking) return <button type="button" className="morning-brief__link v2-skip" onClick={() => setAsking(true)}>{c.skip}</button>;
  return (
    <div className="v2-reasons" role="group" aria-label={c.skipAsk}>
      <p>{c.skipAsk}</p>
      <div>
        {(Object.keys(c.reasons) as SkipReason[]).map((key) => (
          <button key={key} type="button" className="v2-chip" onClick={() => { setReason(key); setAsking(false); set(key === "done" ? "done" : "not_useful"); }}>{c.reasons[key]}</button>
        ))}
      </div>
    </div>
  );
}

function AgentSaid({ item, label = true }: { readonly item: BriefItem; readonly label?: boolean }) {
  const c = useV2Copy();
  const said = item.threads.find((thread) => thread.lastAgent)?.lastAgent;
  if (!said) return null;
  return (
    <blockquote className="v2-said">
      {label ? <span className="v2-label">{c.agentSaid}</span> : null}
      <p>{said.replace(/^…/, "")}</p>
    </blockquote>
  );
}

function ThreadMeta({ item, when }: { readonly item: BriefItem; readonly when: string | null }) {
  const thread = item.threads[0];
  return (
    <span className="v2-meta">
      {thread ? <><ThreadGlyph /><span>{PROVIDER_NAMES[thread.app]}</span>{thread.folder ? <span>{thread.folder}</span> : null}</> : null}
      {when ? <span>{when}</span> : null}
    </span>
  );
}

/** 1. Hand-off: agent threads first, like Agent HQ's session list; the agent's last words lead each one. */
function HandoffLayout({ brief, items, controller, extras, icons }: BriefLayoutProps) {
  const c = useV2Copy();
  const when = useWhen();
  const [open, setOpen] = useState(0);
  return (
    <div className="v2 v2-handoff">
      <header className="v2-head">
        <Kicker today={controller.today} />
        <h2 className="v2-title">{c.handoffTitle(items.length)}</h2>
        <p className="v2-sub">{c.handoffSub}</p>
        <YesterdayLine brief={brief} items={items} />
      </header>
      <CadenceCard />
      <ol className="v2-handoff__list">
        {items.map((item, index) => {
          const isOpen = open === index;
          return (
            <li key={index} className="v2-handoff__item" data-open={isOpen || undefined} data-feedback={brief.feedback[String(index + 1)] ?? undefined}>
              <button type="button" className={"v2-handoff__row" + (index === 0 ? " morning-brief__initial" : "")} aria-expanded={isOpen} onClick={() => { setOpen(isOpen ? -1 : index); if (!isOpen) controller.reportWhy(index + 1); }}>
                <ItemLead item={item} position={index + 1} icons={icons} />
                <span className="v2-handoff__titles"><strong>{item.title}</strong><ThreadMeta item={item} when={when(item)} /></span>
              </button>
              {isOpen ? (
                <div className="v2-handoff__body">
                  <div className="v2-handoff__main">
                    <AgentSaid item={item} />
                    <div className="v2-prompt"><span className="v2-label">{c.prompt}</span><p>{item.prompt}</p></div>
                    <div className="v2-actions">
                      <ResumeButton item={item} onCopied={() => controller.reportCopy(index + 1)} />
                      <CopyLink item={item} onCopied={() => controller.reportCopy(index + 1)} />
                      <span className="morning-brief__spacer" />
                      <SkipControl brief={brief} position={index + 1} controller={controller} />
                    </div>
                  </div>
                  <div className="v2-handoff__side"><ScreenShot item={item} icons={icons} /></div>
                </div>
              ) : null}
            </li>
          );
        })}
      </ol>
      {extras}
    </div>
  );
}

/** 2. Morning ritual: yesterday in numbers, then pick today's work, then start. Sunsama's plan, Notion's "yesterday → today". */
function RitualLayout({ brief, items, controller, extras, icons }: BriefLayoutProps) {
  const c = useV2Copy();
  const when = useWhen();
  const [picked, setPicked] = useState<readonly number[]>(() => items.map((_, index) => index).slice(0, 2));
  const [started, setStarted] = useState(false);
  const done = Object.values(brief.feedback).filter((value) => value === "done").length;
  const toggle = (index: number) => setPicked(picked.includes(index) ? picked.filter((value) => value !== index) : [...picked, index].sort());
  const yesterday = (
    <aside className="v2-ritual__yesterday">
      <p className="v2-label">{c.ritualYesterday}</p>
      <dl className="v2-stats">
        <div><dt>{c.ritualThreads}</dt><dd>{brief.threadCount}</dd></div>
        <div><dt>{c.ritualOpen}</dt><dd>{items.length}</dd></div>
        <div><dt>{c.ritualDone}</dt><dd>{done}</dd></div>
      </dl>
      <YesterdayLine brief={brief} items={items} />
    </aside>
  );
  if (started) {
    return (
      <div className="v2 v2-ritual">
        <header className="v2-head"><Kicker today={controller.today} /><h2 className="v2-title">{c.ritualToday}</h2></header>
        <div className="v2-ritual__grid">
          {yesterday}
          <ol className="v2-ritual__today">
            {picked.map((index) => {
              const item = items[index];
              return (
                <li key={index} className="v2-card" data-feedback={brief.feedback[String(index + 1)] ?? undefined}>
                  <div className="v2-card__head"><ItemLead item={item} position={index + 1} icons={icons} /><strong>{item.title}</strong></div>
                  <p className="v2-why">{item.why}</p>
                  <div className="v2-actions">
                    <ResumeButton item={item} onCopied={() => controller.reportCopy(index + 1)} />
                    <span className="morning-brief__spacer" />
                    <SkipControl brief={brief} position={index + 1} controller={controller} />
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
        <div className="v2-ritual__bar"><button type="button" className="morning-brief__link" onClick={() => setStarted(false)}>{c.ritualBack}</button></div>
        {extras}
      </div>
    );
  }
  return (
    <div className="v2 v2-ritual">
      <header className="v2-head"><Kicker today={controller.today} /><h2 className="v2-title">{c.ritualTitle}</h2><p className="v2-sub">{c.ritualSub}</p></header>
      <CadenceCard />
      <div className="v2-ritual__grid">
        {yesterday}
        <ol className="v2-ritual__pick">
          {items.map((item, index) => {
            const on = picked.includes(index);
            return (
              <li key={index}>
                <button type="button" className={"v2-pick" + (index === 0 ? " morning-brief__initial" : "")} aria-pressed={on} onClick={() => toggle(index)}>
                  <span className="v2-pick__box" aria-hidden="true">{on ? <svg viewBox="0 0 24 24" width={12} height={12} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg> : null}</span>
                  <span className="v2-pick__text"><strong>{item.title}</strong><span>{item.why}</span><ThreadMeta item={item} when={when(item)} /></span>
                  <span className="v2-pick__state">{on ? c.ritualPicked : c.ritualPick}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
      <div className="v2-ritual__bar">
        <span className="v2-sub">{picked.length === 0 ? c.ritualNone : null}</span>
        <button type="button" className="modal-btn modal-btn--primary" disabled={picked.length === 0} onClick={() => setStarted(true)}>{c.ritualStart(picked.length)}</button>
      </div>
      {extras}
    </div>
  );
}

/** 3. Resume: the screen where you stopped last leads, the rest wait below with how long ago. Recall's home, Chrome's cards. */
function ResumeLayout({ brief, items, controller, extras, icons }: BriefLayoutProps) {
  const c = useV2Copy();
  const when = useWhen();
  const order = items.map((item, index) => ({ item, index })).sort((a, b) => (lastAt(b.item) ?? "").localeCompare(lastAt(a.item) ?? ""));
  const [focus, setFocus] = useState(order[0]?.index ?? 0);
  const item = items[focus];
  if (!item) return null;
  return (
    <div className="v2 v2-resume">
      <header className="v2-head">
        <Kicker today={controller.today} />
        <h2 className="v2-title">{c.resumeHello}</h2>
        <YesterdayLine brief={brief} items={items} />
      </header>
      <CadenceCard />
      <section className="v2-resume__hero" data-feedback={brief.feedback[String(focus + 1)] ?? undefined}>
        <div className="v2-resume__shot"><ScreenShot item={item} icons={icons} wide /></div>
        <div className="v2-resume__info">
          <p className="v2-label">{focus === order[0]?.index ? c.resumeLatest : when(item)}</p>
          <h3>{item.title}</h3>
          <ThreadMeta item={item} when={when(item)} />
          <p className="v2-why">{item.why}</p>
          <AgentSaid item={item} />
          <div className="v2-actions">
            <ResumeButton item={item} size="lg" onCopied={() => controller.reportCopy(focus + 1)} />
            <span className="morning-brief__spacer" />
            <SkipControl brief={brief} position={focus + 1} controller={controller} />
          </div>
        </div>
      </section>
      <p className="v2-label v2-resume__others-label">{c.resumeOthers}</p>
      <ol className="v2-resume__others">
        {order.filter((entry) => entry.index !== focus).map(({ item: other, index }) => (
          <li key={index}>
            <button type="button" className="v2-resume__thumb" data-feedback={brief.feedback[String(index + 1)] ?? undefined} onClick={() => { setFocus(index); controller.reportWhy(index + 1); }}>
              <ScreenShot item={other} icons={icons} />
              <span className="v2-resume__thumb-text"><strong>{other.title}</strong><span>{when(other)}</span></span>
            </button>
          </li>
        ))}
      </ol>
      {extras}
    </div>
  );
}

type Status = keyof V2Copy["status"];

/** A rough label from the agent's last words: a question waits on you, "check" asks for a look. */
function statusOf(item: BriefItem): Status {
  const said = item.threads.find((thread) => thread.lastAgent)?.lastAgent ?? "";
  if (/[?？]\s*$/.test(said.trim())) return "decide";
  if (/확인|check|review|verify/i.test(said)) return "check";
  return "open";
}

function groupOf(item: BriefItem): keyof V2Copy["groups"] {
  const at = lastAt(item);
  if (!at) return "unknown";
  const hour = new Date(at).getHours();
  return hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
}

/** 4. Pulse: a feed of project updates, written by where each thread ended. Linear Pulse. */
function PulseLayout({ brief, items, controller, extras, icons }: BriefLayoutProps) {
  const c = useV2Copy();
  const when = useWhen();
  const entries = items.map((item, index) => ({ item, index })).sort((a, b) => (lastAt(b.item) ?? "").localeCompare(lastAt(a.item) ?? ""));
  const groups: { key: keyof V2Copy["groups"]; entries: typeof entries }[] = [];
  for (const entry of entries) {
    const key = groupOf(entry.item);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.entries.push(entry); else groups.push({ key, entries: [entry] });
  }
  return (
    <div className="v2 v2-pulse">
      <header className="v2-head">
        <Kicker today={controller.today} />
        <h2 className="v2-title">{c.pulseTitle}</h2>
        <p className="v2-sub">{c.pulseSub}</p>
      </header>
      <CadenceCard />
      {groups.map((group) => (
        <section key={group.key} className="v2-pulse__group">
          <p className="v2-pulse__day"><span>{c.groups[group.key]}</span></p>
          {group.entries.map(({ item, index }) => {
            const status = statusOf(item);
            const thread = item.threads[0];
            return (
              <article key={index} className="v2-post" data-feedback={brief.feedback[String(index + 1)] ?? undefined}>
                <h3 className="v2-post__project">{thread?.title || thread?.folder || item.title}</h3>
                <p className="v2-post__meta">
                  <span className="v2-status" data-status={status}>{c.status[status]}</span>
                  <ThreadMeta item={item} when={when(item)} />
                </p>
                <AgentSaid item={item} label={false} />
                <div className="v2-post__next">
                  <ItemLead item={item} position={index + 1} icons={icons} />
                  <span><span className="v2-label">{c.nextStep}</span><strong>{item.title}</strong></span>
                </div>
                <div className="v2-actions">
                  <ResumeButton item={item} onCopied={() => controller.reportCopy(index + 1)} />
                  <CopyLink item={item} onCopied={() => controller.reportCopy(index + 1)} />
                  <span className="morning-brief__spacer" />
                  <SkipControl brief={brief} position={index + 1} controller={controller} />
                </div>
              </article>
            );
          })}
        </section>
      ))}
      {extras}
    </div>
  );
}

const STATUS_ORDER: Record<Status, number> = { decide: 0, check: 1, open: 2 };

const PLUS = <svg viewBox="0 0 24 24" width={12} height={12} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>;
const CHECK = <svg viewBox="0 0 24 24" width={12} height={12} fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;

/** The plan's reasoning in one place, like Sunsama's planning agent: conditions, order, evidence, and what it left out. */
function Explanation({ brief, entries, onHide }: { readonly brief: BriefDay; readonly entries: readonly { readonly item: BriefItem; readonly status: Status }[]; readonly onHide: () => void }) {
  const c = useV2Copy();
  const when = useWhen();
  const [ask, setAsk] = useState("");
  const [sent, setSent] = useState(false);
  const weak = entries.filter((entry) => entry.item.activity.length === 0);
  return (
    <aside className="v2-explain" aria-label={c.explainTitle}>
      <header className="v2-explain__head">
        <strong>{c.explainTitle}</strong>
        <button type="button" className="morning-brief__link" onClick={onHide}>{c.explainHide}</button>
      </header>
      <div className="v2-explain__body">
        <p>{c.explainRead(brief.threadCount, entries.length)}</p>
        <p className="v2-explain__h">{c.explainOrder}</p>
        <ol>
          {entries.map(({ item, status }, index) => {
            const at = when(item);
            return <li key={index}><b>{item.title}</b> {c.explainStatus[status]}{at ? " " + c.explainStopped(at) : ""}</li>;
          })}
        </ol>
        <p className="v2-explain__h">{c.explainEvidence}</p>
        {weak.length ? weak.map((entry, index) => <p key={index}>{c.explainWeak(entry.item.title)}</p>) : <p>{c.explainAllGood}</p>}
        <p className="v2-explain__note">{c.explainNoTime}</p>
      </div>
      <form className="v2-explain__ask" onSubmit={(event) => { event.preventDefault(); if (ask.trim()) setSent(true); }}>
        {sent ? <p className="v2-explain__sent" role="status">{c.askSent}</p> : null}
        <input type="text" value={ask} placeholder={c.ask} aria-label={c.ask} onChange={(event) => { setAsk(event.target.value); setSent(false); }} />
      </form>
    </aside>
  );
}

/** 5. Review a proposed plan: what Drifty added (undoable), today's plan beside it, and why. Sunsama's Review Plan. */
function ReviewLayout({ brief, items, controller, extras, icons }: BriefLayoutProps) {
  const c = useV2Copy();
  const when = useWhen();
  const entries = items
    .map((item, index) => ({ item, index, status: statusOf(item) }))
    .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || (lastAt(b.item) ?? "").localeCompare(lastAt(a.item) ?? ""));
  const [added, setAdded] = useState<readonly number[]>(() => entries.map((entry) => entry.index));
  const [explain, setExplain] = useState(true);
  const toggle = (index: number) => setAdded(added.includes(index) ? added.filter((value) => value !== index) : [...added, index]);
  const today = entries.filter((entry) => added.includes(entry.index));
  return (
    <div className="v2 v2-review" data-explain={explain || undefined}>
      <header className="v2-head">
        <Kicker today={controller.today} />
        <h2 className="v2-title">{c.reviewTitle}</h2>
        <p className="v2-sub">{c.reviewSub(items.length)}</p>
      </header>
      <CadenceCard />
      <div className="v2-review__grid">
        <section className="v2-review__proposals" aria-label={c.reviewProposed}>
          <p className="v2-label">{c.reviewProposed} · {entries.length}</p>
          <ul className="v2-proposals">
            {entries.map(({ item, index }, position) => {
              const on = added.includes(index);
              return (
                <li key={index}>
                  <button type="button" className={"v2-proposal" + (position === 0 ? " morning-brief__initial" : "")} aria-pressed={on} onClick={() => toggle(index)}>
                    <span className="v2-proposal__mark">{on ? CHECK : PLUS}</span>
                    <span className="v2-proposal__title">{item.title}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="v2-review__undo">
            <span>{c.reviewAdded(added.length)}</span>
            <span className="morning-brief__spacer" />
            <button type="button" className="morning-brief__link" onClick={controller.retry} disabled={controller.running}>{c.replan}</button>
            <button type="button" className="morning-brief__link" onClick={() => setAdded([])} disabled={added.length === 0}>{c.undoAll}</button>
          </div>
        </section>
        <section className="v2-review__today" aria-label={c.ritualToday}>
          <div className="v2-review__today-head">
            <p className="v2-label">{c.ritualToday}</p>
            {!explain ? <button type="button" className="morning-brief__link" onClick={() => setExplain(true)}>{c.explainTitle}</button> : null}
          </div>
          {today.length === 0 ? <p className="v2-review__empty">{c.reviewEmpty}</p> : (
            <ol className="v2-review__cards">
              {today.map(({ item, index, status }) => (
                <li key={index} className="v2-card v2-review__card" data-status={status} data-feedback={brief.feedback[String(index + 1)] ?? undefined}>
                  <div className="v2-card__head"><ItemLead item={item} position={index + 1} icons={icons} /><strong>{item.title}</strong></div>
                  <p className="v2-post__meta"><span className="v2-status" data-status={status}>{c.status[status]}</span><ThreadMeta item={item} when={when(item)} /></p>
                  <div className="v2-actions">
                    <ResumeButton item={item} onCopied={() => controller.reportCopy(index + 1)} />
                    <span className="morning-brief__spacer" />
                    <SkipControl brief={brief} position={index + 1} controller={controller} />
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>
        {explain ? <Explanation brief={brief} entries={entries} onHide={() => setExplain(false)} /> : null}
      </div>
      {extras}
    </div>
  );
}

export function BriefV2View({ layout, ...props }: BriefLayoutProps & { readonly layout: BriefV2Layout }): ReactNode {
  switch (layout) {
    case "v2-handoff": return <HandoffLayout {...props} />;
    case "v2-ritual": return <RitualLayout {...props} />;
    case "v2-resume": return <ResumeLayout {...props} />;
    case "v2-pulse": return <PulseLayout {...props} />;
    case "v2-review": return <ReviewLayout {...props} />;
  }
}
