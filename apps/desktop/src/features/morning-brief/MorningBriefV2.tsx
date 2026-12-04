import { useState, type ReactNode } from "react";
import { useLocalization } from "../localization/LocalizationContext";
import { DISPLAY_LANGUAGES } from "../localization/languageCatalog";
import { ItemLead, Reveal, ScreenShot, type BriefLayoutProps } from "./MorningBriefLayouts";
import { FeedbackButtons, PromptBox, SourceChip, ThreadGlyph, useCopy } from "./MorningBriefParts";
import { briefDayLabel, type MorningBriefController } from "./useMorningBrief";
import type { BriefDay, BriefItem } from "./briefTypes";

/**
 * v2.0 review candidates, rebuilt from what is decided: the content-panel cover, app icons,
 * the screen where work stopped, no agent marks, every item on one screen, copy prompt and
 * the three feedback buttons. Each one follows one reference screen we used ourselves:
 * Dayflow's brief page, Sunsama's Review Plan, Windows Recall's home and Linear Pulse.
 * Dev server only (?briefLayout=v2-*), like the v1 candidates.
 */
export const BRIEF_V2_LAYOUTS = ["v2-dayflow", "v2-sunsama", "v2-recall", "v2-linear"] as const;
export type BriefV2Layout = (typeof BRIEF_V2_LAYOUTS)[number];

const COPY = {
  ko: {
    stopped: (time: string) => time + "에 멈춤",
    dfLede: "프롬프트를 붙여 넣으면 어제 대화에 이어서 시작돼요.",
    dfCols: { task: "할 일", prompt: "붙여 넣을 프롬프트", status: "상태" },
    status: { new: "새 일", useful: "유용함", not_useful: "별로", done: "이미 함" },
    dfScreens: "어제 멈춘 화면",
    dfSaid: "에이전트가 남긴 말",
    ssReview: "가져온 일",
    ssReviewSub: (count: number) => "Drifty가 어제 대화에서 " + count + "가지를 가져왔어요.",
    ssToday: "오늘",
    ssTodaySub: "오늘 이어갈 일",
    ssCount: (count: number) => count + "가지 가져옴",
    ssUndoAll: "모두 되돌리기",
    ssConfirm: "확인했어요",
    ssEmpty: "오늘로 가져온 일이 없어요. 왼쪽에서 다시 넣을 수 있어요.",
    ssCalendar: "어제",
    rcRecent: "최근 멈춘 곳",
    lnTitle: "어제 대화 소식",
    lnDay: "어제",
    lnNext: "이어서 할 일",
  },
  en: {
    stopped: (time: string) => "Stopped at " + time,
    dfLede: "Paste the prompt and the work picks up where yesterday's thread left it.",
    dfCols: { task: "Task", prompt: "Prompt to paste", status: "Status" },
    status: { new: "New", useful: "Useful", not_useful: "Not useful", done: "Already done" },
    dfScreens: "Where you stopped",
    dfSaid: "The agents' last words",
    ssReview: "Brought over",
    ssReviewSub: (count: number) => "Drifty brought " + count + " things over from yesterday's threads.",
    ssToday: "Today",
    ssTodaySub: "What to pick up today",
    ssCount: (count: number) => count + " brought over",
    ssUndoAll: "Undo all",
    ssConfirm: "Looks right",
    ssEmpty: "Nothing brought over to today. Add items back on the left.",
    ssCalendar: "Yesterday",
    rcRecent: "Recently stopped",
    lnTitle: "Yesterday's threads",
    lnDay: "Yesterday",
    lnNext: "Next",
  },
};

type Copy = (typeof COPY)["en"];

function useV2(): Copy {
  const { effectiveLanguage } = useLocalization();
  return effectiveLanguage === "ko" ? COPY.ko : COPY.en;
}

function lastAt(item: BriefItem): string | undefined {
  const values = item.threads.map((thread) => thread.lastAt).filter((value): value is string => Boolean(value)).sort();
  return values[values.length - 1] ?? item.screen?.at;
}

function useClock() {
  const { effectiveLanguage } = useLocalization();
  const locale = DISPLAY_LANGUAGES.find((entry) => entry.value === effectiveLanguage)?.locale ?? "en-US";
  const format = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" });
  return (item: BriefItem): string | null => {
    const at = lastAt(item);
    return at ? format.format(new Date(at)) : null;
  };
}

function useHeadline(count: number): string {
  const { t } = useLocalization();
  return count === 0 ? t("brief.header.countNone") : count === 1 ? t("brief.header.countOne") : t("brief.header.count", { count: String(count) });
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

function lastWords(item: BriefItem): string | null {
  const said = item.threads.find((thread) => thread.lastAgent)?.lastAgent;
  return said ? said.replace(/^…\s*/, "") : null;
}

function CopyPill({ item, onCopied }: { readonly item: BriefItem; readonly onCopied: () => void }) {
  const { t } = useLocalization();
  const { copied, copy } = useCopy(onCopied);
  if (!item.prompt) return null;
  return (
    <button type="button" className="v2-pill" onClick={() => copy(item.prompt ?? "")}>
      <svg viewBox="0 0 24 24" width={13} height={13} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" /></svg>
      {copied ? t("brief.copied") : t("brief.copyPrompt")}
    </button>
  );
}

function Feedback({ brief, position, controller, labels = false }: { readonly brief: BriefDay; readonly position: number; readonly controller: MorningBriefController; readonly labels?: boolean }) {
  return <FeedbackButtons showLabels={labels} value={brief.feedback[String(position)]} onChange={(next) => controller.setFeedback(brief.day, position, next)} />;
}

/**
 * 1. Dayflow's brief page: a big date, one line, the task list (its List view, a row opens in
 * place), then sections with the title on the left: the screens and the agents' last words.
 */
function DayflowLayout({ brief, items, controller, icons }: BriefLayoutProps) {
  const c = useV2();
  const { effectiveLanguage } = useLocalization();
  const clock = useClock();
  const headline = useHeadline(items.length);
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div className="v2 v2-df">
      <header className="v2-df__head">
        <p className="v2-df__date">{briefDayLabel(controller.today, effectiveLanguage)}</p>
        <h2 className="v2-df__headline">{headline}</h2>
        <p className="v2-df__lede">{c.dfLede}</p>
      </header>
      <div className="v2-df__table">
        <div className="v2-df__cols" aria-hidden="true"><span>{c.dfCols.task}</span><span>{c.dfCols.prompt}</span><span>{c.dfCols.status}</span></div>
        {items.map((item, index) => {
          const isOpen = open === index;
          const feedback = brief.feedback[String(index + 1)];
          const time = clock(item);
          return (
            <div key={index} className="v2-df__row" data-open={isOpen || undefined} data-feedback={feedback}>
              <button type="button" className={"v2-df__summary" + (index === 0 ? " morning-brief__initial" : "")} aria-expanded={isOpen} onClick={() => { setOpen(isOpen ? null : index); if (!isOpen) controller.reportWhy(index + 1); }}>
                <span className="v2-df__task">
                  <ItemLead item={item} position={index + 1} icons={icons} />
                  <span><strong>{item.title}</strong>{time ? <em>{c.stopped(time)}</em> : null}</span>
                </span>
                <span className="v2-df__prompt">{item.prompt}</span>
                <span className="v2-df__status" data-status={feedback ?? "new"}>{c.status[feedback ?? "new"]}</span>
              </button>
              <Reveal open={isOpen}>
                <div className="v2-df__detail">
                  <div className="v2-df__why">
                    <p>{item.why}</p>
                    <div className="morning-brief__sources">{item.threads.map((thread, key) => <SourceChip key={key} thread={thread} />)}</div>
                  </div>
                  <div className="v2-df__full">
                    <p>{item.prompt}</p>
                    <div className="v2-row-actions">
                      <CopyPill item={item} onCopied={() => controller.reportCopy(index + 1)} />
                      <span className="morning-brief__spacer" />
                      <Feedback brief={brief} position={index + 1} controller={controller} />
                    </div>
                  </div>
                </div>
              </Reveal>
            </div>
          );
        })}
      </div>
      <section className="v2-df__section">
        <h3>{c.dfScreens}</h3>
        <ol className="v2-df__shots">
          {items.map((item, index) => (
            <li key={index} className="v2-df__shot">
              <p className="v2-df__shot-title"><ItemLead item={item} position={index + 1} icons={icons} /><span>{item.title}</span></p>
              <ScreenShot item={item} icons={icons} />
            </li>
          ))}
        </ol>
      </section>
      <section className="v2-df__section">
        <h3>{c.dfSaid}</h3>
        <ol className="v2-df__said">
          {items.map((item, index) => {
            const said = lastWords(item);
            const time = clock(item);
            if (!said) return null;
            return (
              <li key={index}>
                <span className="v2-df__said-time">{time}</span>
                <div><p>{said}</p>{item.threads[0] ? <SourceChip thread={item.threads[0]} /> : null}</div>
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}

const PLUS = <svg viewBox="0 0 24 24" width={11} height={11} fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>;
const CHECK = <svg viewBox="0 0 24 24" width={11} height={11} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;
/** Hours of the day as a fraction, in local time. */
function stopHour(item: BriefItem): number | null {
  const at = lastAt(item);
  if (!at) return null;
  const date = new Date(at);
  return date.getHours() + date.getMinutes() / 60;
}

const HOUR_PX = 44;
const STOP_PX = 32;

/**
 * Sunsama's calendar column, where today's plan lands. Drifty does not schedule, so the same
 * column shows yesterday's hours with each item at the time its work stopped.
 */
function SsCalendar({ brief, items, kept, picked, icons, onPick }: {
  readonly brief: BriefDay;
  readonly items: readonly BriefItem[];
  readonly kept: readonly number[];
  readonly picked: number | null;
  readonly icons: BriefLayoutProps["icons"];
  readonly onPick: (index: number) => void;
}) {
  const c = useV2();
  const { effectiveLanguage } = useLocalization();
  const locale = DISPLAY_LANGUAGES.find((entry) => entry.value === effectiveLanguage)?.locale ?? "en-US";
  const hourLabel = new Intl.DateTimeFormat(locale, { hour: "numeric" });
  const stops = items
    .map((item, index) => ({ item, index, at: stopHour(item) }))
    .filter((entry): entry is { item: BriefItem; index: number; at: number } => entry.at !== null)
    .sort((a, b) => a.at - b.at);
  if (stops.length === 0) return null;
  const first = Math.max(0, Math.floor(stops[0].at) - 1);
  const last = Math.min(24, Math.ceil(stops[stops.length - 1].at) + 1);
  const hours = Array.from({ length: last - first + 1 }, (_, offset) => first + offset);
  // Items that stopped close together stack instead of covering each other.
  let floor = -Infinity;
  const placed = stops.map((stop) => {
    const top = Math.max((stop.at - first) * HOUR_PX, floor);
    floor = top + STOP_PX + 2;
    return { ...stop, top };
  });
  return (
    <section className="v2-ss__cal" aria-label={c.ssCalendar}>
      <p className="v2-ss__cal-head">{c.ssCalendar} · {briefDayLabel(brief.sourceDay, effectiveLanguage)}</p>
      <div className="v2-ss__cal-grid" style={{ height: Math.max((last - first) * HOUR_PX, floor) }}>
        {hours.map((hour) => (
          <div key={hour} className="v2-ss__cal-hour" style={{ top: (hour - first) * HOUR_PX }}>
            <span>{hourLabel.format(new Date(2000, 0, 1, hour))}</span>
          </div>
        ))}
        {placed.map(({ item, index, top }) => (
          <button
            key={index}
            type="button"
            className="v2-ss__cal-stop"
            style={{ top, height: STOP_PX }}
            data-kept={kept.includes(index)}
            data-picked={picked === index || undefined}
            data-feedback={brief.feedback[String(index + 1)] ?? undefined}
            title={item.title}
            onClick={() => onPick(index)}
          >
            <ItemLead item={item} position={index + 1} icons={icons} />
            <span className="v2-ss__cal-title">{item.title}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

/**
 * 2. Sunsama's Review Plan: what Drifty brought over (each can be taken back), today's plan
 * beside it, and the day's hours on the right where Sunsama keeps its calendar.
 */
function SunsamaLayout({ brief, items, controller, icons, onClose }: BriefLayoutProps) {
  const c = useV2();
  const { t } = useLocalization();
  const clock = useClock();
  const [kept, setKept] = useState<readonly number[]>(() => items.map((_, index) => index));
  const [picked, setPicked] = useState<number | null>(null);
  const toggle = (index: number) => setKept(kept.includes(index) ? kept.filter((value) => value !== index) : [...kept, index].sort((a, b) => a - b));
  const pick = (index: number) => {
    if (!kept.includes(index)) toggle(index);
    setPicked(index);
    requestAnimationFrame(() => document.getElementById("v2-ss-card-" + index)?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  };
  const today = items.map((item, index) => ({ item, index })).filter((entry) => kept.includes(entry.index));
  return (
    <div className="v2 v2-ss">
      <Kicker today={controller.today} />
      <div className="v2-ss__cols">
        <section className="v2-ss__review">
          <h2 className="v2-ss__title">{c.ssReview}</h2>
          <p className="v2-ss__sub">{c.ssReviewSub(items.length)}</p>
          <p className="v2-ss__label"><b>{c.ssToday}</b> · {c.ssCount(kept.length)}</p>
          <ul className="v2-ss__added">
            {items.map((item, index) => {
              const on = kept.includes(index);
              const time = clock(item);
              return (
                <li key={index}>
                  <button type="button" className={index === 0 ? "morning-brief__initial" : undefined} aria-pressed={on} onClick={() => toggle(index)}>
                    <span className="v2-ss__mark">{on ? CHECK : PLUS}</span>
                    <span className="v2-ss__added-title">{item.title}</span>
                    {time ? <span className="v2-ss__added-time">{time}</span> : null}
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="v2-ss__undo">
            <span>{c.ssCount(kept.length)}</span>
            <button type="button" className="morning-brief__link" disabled={kept.length === 0} onClick={() => setKept([])}>{c.ssUndoAll}</button>
          </div>
          <button type="button" className="modal-btn modal-btn--secondary v2-ss__confirm" onClick={onClose}>{c.ssConfirm}</button>
        </section>
        <section className="v2-ss__today">
          <h2 className="v2-ss__title">{c.ssToday}</h2>
          <p className="v2-ss__sub v2-ss__sub--soft">{c.ssTodaySub}</p>
          {today.length === 0 ? <p className="v2-ss__empty">{c.ssEmpty}</p> : (
            <ol className="v2-ss__cards">
              {today.map(({ item, index }) => {
                const time = clock(item);
                const thread = item.threads[0];
                const done = brief.feedback[String(index + 1)] === "done";
                return (
                  <li key={index} id={"v2-ss-card-" + index} className="v2-ss__card" data-feedback={brief.feedback[String(index + 1)]} data-picked={picked === index || undefined}>
                    <div className="v2-ss__card-top"><span>{time ? c.stopped(time) : ""}</span><ItemLead item={item} position={index + 1} icons={icons} /></div>
                    <strong className="v2-ss__card-title">{item.title}</strong>
                    {thread ? <p className="v2-ss__card-sub"><ThreadGlyph /><span>{thread.title}</span></p> : null}
                    <div className="v2-ss__card-foot">
                      <button type="button" className="v2-ss__check" aria-pressed={done} aria-label={t("brief.done")} title={t("brief.done")} onClick={() => controller.setFeedback(brief.day, index + 1, done ? null : "done")}>{CHECK}</button>
                      <CopyPill item={item} onCopied={() => controller.reportCopy(index + 1)} />
                      <span className="morning-brief__spacer" />
                      {thread?.folder ? <span className="v2-ss__tag">{thread.folder}</span> : null}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
        <SsCalendar brief={brief} items={items} kept={kept} picked={picked} icons={icons} onPick={pick} />
      </div>
    </div>
  );
}

/**
 * 3. Windows Recall's home: the screens come first, newest first, each with its app in the corner.
 * Picking one shows what was left there and the prompt to pick it up.
 */
function RecallLayout({ brief, items, controller, icons }: BriefLayoutProps) {
  const c = useV2();
  const clock = useClock();
  const headline = useHeadline(items.length);
  const order = items.map((item, index) => ({ item, index })).sort((a, b) => (lastAt(b.item) ?? "").localeCompare(lastAt(a.item) ?? ""));
  const [picked, setPicked] = useState(order[0]?.index ?? 0);
  const item = items[picked];
  if (!item) return null;
  const thread = item.threads[0];
  const said = lastWords(item);
  const time = clock(item);
  return (
    <div className="v2 v2-rc">
      <header className="v2-rc__head"><Kicker today={controller.today} /><h2>{headline}</h2></header>
      <section className="v2-rc__recent">
        <p className="v2-rc__label">{c.rcRecent}</p>
        <ol className="v2-rc__strip">
          {order.map(({ item: snap, index }) => (
            <li key={index}>
              <button type="button" className={"v2-rc__snap" + (index === order[0]?.index ? " morning-brief__initial" : "")} aria-pressed={picked === index} data-feedback={brief.feedback[String(index + 1)]} onClick={() => { setPicked(index); controller.reportWhy(index + 1); }}>
                <span className="v2-rc__frame"><ScreenShot item={snap} icons={icons} /><span className="v2-rc__badge"><ItemLead item={snap} position={index + 1} icons={icons} /></span></span>
                <span className="v2-rc__cap"><strong>{snap.title}</strong>{clock(snap) ? <em>{c.stopped(clock(snap) ?? "")}</em> : null}</span>
              </button>
            </li>
          ))}
        </ol>
      </section>
      <section className="v2-rc__detail" data-feedback={brief.feedback[String(picked + 1)]}>
        <div className="v2-rc__detail-head">
          <h3>{item.title}</h3>
          <p className="v2-rc__meta">
            {thread ? <><ThreadGlyph /><span>{thread.title}</span>{thread.folder ? <span>{thread.folder}</span> : null}</> : null}
            {time ? <span>{c.stopped(time)}</span> : null}
          </p>
        </div>
        {said ? <blockquote className="v2-rc__said">{said}</blockquote> : <p className="v2-rc__why">{item.why}</p>}
        <PromptBox item={item} compact onCopied={() => controller.reportCopy(picked + 1)} />
        <Feedback brief={brief} position={picked + 1} controller={controller} labels />
      </section>
    </div>
  );
}

/**
 * 4. Linear Pulse: a feed of updates under a day divider. Each thread is a post: its title,
 * where and when, the agent's last words as the body, and what to pick up next.
 */
function LinearLayout({ brief, items, controller, icons }: BriefLayoutProps) {
  const c = useV2();
  const clock = useClock();
  const entries = items.map((item, index) => ({ item, index })).sort((a, b) => (lastAt(b.item) ?? "").localeCompare(lastAt(a.item) ?? ""));
  return (
    <div className="v2 v2-ln">
      <header className="v2-ln__bar"><h2>{c.lnTitle}</h2><Kicker today={controller.today} /></header>
      <p className="v2-ln__day"><span>{c.lnDay}</span></p>
      {entries.map(({ item, index }, position) => {
        const thread = item.threads[0];
        const said = lastWords(item);
        const time = clock(item);
        return (
          <article key={index} className="v2-ln__post" data-feedback={brief.feedback[String(index + 1)]}>
            <h3 className={position === 0 ? "morning-brief__initial" : undefined} tabIndex={position === 0 ? -1 : undefined}>{thread?.title ?? item.title}</h3>
            <p className="v2-ln__meta">
              <ItemLead item={item} position={index + 1} icons={icons} />
              {thread?.folder ? <span>{thread.folder}</span> : null}
              {time ? <span>{time}</span> : null}
            </p>
            <p className="v2-ln__body">{said ?? item.why}</p>
            <p className="v2-ln__next"><span>{c.lnNext}</span><strong>{item.title}</strong></p>
            <div className="v2-ln__actions">
              <CopyPill item={item} onCopied={() => controller.reportCopy(index + 1)} />
              <Feedback brief={brief} position={index + 1} controller={controller} />
            </div>
          </article>
        );
      })}
    </div>
  );
}

export function BriefV2View({ layout, ...props }: BriefLayoutProps & { readonly layout: BriefV2Layout }): ReactNode {
  switch (layout) {
    case "v2-dayflow": return <DayflowLayout {...props} />;
    case "v2-sunsama": return <SunsamaLayout {...props} />;
    case "v2-recall": return <RecallLayout {...props} />;
    case "v2-linear": return <LinearLayout {...props} />;
  }
}
