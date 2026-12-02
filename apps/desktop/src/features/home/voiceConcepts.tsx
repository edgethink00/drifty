import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { AppIconMap } from "@drifty/domain";
import { ModalPresence } from "../../components/ModalPresence";
import { ModalCloseButton } from "../../components/ModalCloseButton";
import { useModalDismiss } from "../../lib/useModalDismiss";
import { useOverlayDismiss } from "../../lib/useOverlayDismiss";
import { PillBrandMark, PillDismissIcon } from "../companion/CompanionPillIcons";
import type { HomeModel, HomeSession } from "./homeModel";
import { formatClock, formatDuration, threadCards, topCard, type HomeCard, type HomeCardAction, type HomeLang } from "./homeCards";
import { ItemIcon, VoiceDetail, voiceCopy } from "./homeVoice";
import "../insights/read/readPage.css";
import "../day-note/dayNote.css";
import "../chat/chat.css";
import "./home-ds.css";
import "./voice-concepts.css";

/*
 * When and where Drifty talks (owner review 2026-12-02, after Y1–Y3: a
 * standing line on Your Day says too little). Five concepts on the real app,
 * each with the app's own parts:
 *   c1  a morning moment card under the menu bar (the day note's moment)
 *   c2  Chat opens with Drifty speaking first
 *   c3  a once-a-day briefing sheet on first open, then Your Day
 *   c4  Drifty's notes pinned on the timeline at the moments they are about
 *   c5  a Drifty feed: what Drifty said today, newest first
 * Dev-server preview only.
 */

export type VoiceConcept = "c1" | "c2" | "c3" | "c4" | "c5";
export const VOICE_CONCEPTS: readonly VoiceConcept[] = ["c1", "c2", "c3", "c4", "c5"];

const L = (lang: HomeLang, ko: string, en: string) => (lang === "ko" ? ko : en);

function askOf(card: HomeCard): Extract<HomeCardAction, { kind: "ask" }> | null {
  return (card.actions.find((action) => action.kind === "ask") as Extract<HomeCardAction, { kind: "ask" }> | undefined) ?? null;
}

/** c1: the morning moment, the same card the day note arrives in. */
export function ConceptMoment({ model, lang, appIcons, onAsk, onOpenDay }: { readonly model: HomeModel; readonly lang: HomeLang; readonly appIcons: AppIconMap; readonly onAsk: (q: string) => void; readonly onOpenDay: () => void }) {
  const [shown, setShown] = useState(true);
  const [open, setOpen] = useState(false);
  const c = voiceCopy(lang);
  const card = topCard(model, lang);
  const items = (card.items ?? []).slice(0, 3);
  if (!shown) return null;
  return (
    <>
      <aside className="dn dn-moment vc-moment" aria-label="Drifty">
        <header className="dn-moment__head">
          <span className="dn-moment__brand"><PillBrandMark /></span>
          <b>Drifty</b>
          <span className="dn-moment__meta">{formatClock(card.atMs)}</span>
          <button type="button" className="dn-moment__close" aria-label={c.close} title={c.close} onClick={() => setShown(false)}><PillDismissIcon /></button>
        </header>
        <p className="dn-moment__headline">{card.title}</p>
        {items.length > 0 ? (
          <ul className="dn-moment__items">
            {items.map((item) => <li key={item.id}><span className="vc-item"><ItemIcon item={item} appIcons={appIcons} />{item.label}</span><em>{formatDuration(item.seconds, lang)}</em></li>)}
          </ul>
        ) : null}
        <div className="dn-moment__actions">
          <button type="button" className="vc-moment__link" onClick={() => setOpen(true)}>{c.details}</button>
          <button type="button" className="dn-moment__open" onClick={() => { setShown(false); onOpenDay(); }}>{L(lang, "오늘 보기", "See today")}</button>
        </div>
      </aside>
      <ModalPresence onDismiss={() => setOpen(false)}>
        {open ? <VoiceDetail card={card} model={model} c={c} appIcons={appIcons} onAsk={onAsk} onClose={() => setOpen(false)} /> : null}
      </ModalPresence>
    </>
  );
}

/** c3: once a day on first open, a short briefing; closing it leaves Your Day. */
function BriefingSheet({ model, lang, appIcons, onAsk, onClose }: { readonly model: HomeModel; readonly lang: HomeLang; readonly appIcons: AppIconMap; readonly onAsk: (q: string) => void; readonly onClose: () => void }) {
  const titleId = useId();
  useModalDismiss(onClose);
  const overlayDismiss = useOverlayDismiss(onClose);
  const cards = threadCards(model, lang).slice(-3).reverse();
  const date = new Date(model.today + "T12:00:00");
  const day = lang === "ko" ? (date.getMonth() + 1) + "월 " + date.getDate() + "일" : date.toLocaleDateString("en-US", { month: "long", day: "numeric" });
  return (
    <div className="auth-modal__overlay" {...overlayDismiss}>
      <section className="auth-modal modal-shell vc-sheet" data-modal-variant="standard" role="dialog" aria-modal="true" aria-labelledby={titleId} onClick={(event) => event.stopPropagation()}>
        <ModalCloseButton label={voiceCopy(lang).close} onClick={onClose} />
        <div className="auth-modal__header vc-sheet__header">
          <span className="insight-section__label">{day + " · Drifty"}</span>
          <h2 id={titleId}>{L(lang, "오늘 브리핑", "Today's briefing")}</h2>
        </div>
        <div className="vc-sheet__cards">
          {cards.map((card) => {
            const ask = askOf(card);
            return (
              <article key={card.id} className="vc-card">
                <span className="vc-card__kicker">{card.kicker}</span>
                <p className="vc-card__title">{card.title}</p>
                {card.body ? <p className="vc-card__body">{card.body}</p> : null}
                {card.items && card.items.length > 0 ? (
                  <div className="vc-card__items">{card.items.slice(0, 3).map((item) => <span key={item.id} className="vc-item"><ItemIcon item={item} appIcons={appIcons} />{item.label}</span>)}</div>
                ) : null}
                {ask ? <button type="button" className="chat-suggestion vc-card__ask" onClick={() => { onClose(); onAsk(ask.question); }}>{ask.label}</button> : null}
              </article>
            );
          })}
        </div>
        <div className="vc-sheet__foot">
          <button type="button" className="app-btn app-btn--primary" onClick={onClose}>{L(lang, "오늘 시작하기", "Start the day")}</button>
        </div>
      </section>
    </div>
  );
}

export function ConceptSheet(props: { readonly model: HomeModel; readonly lang: HomeLang; readonly appIcons: AppIconMap; readonly onAsk: (q: string) => void }) {
  const [open, setOpen] = useState(true);
  return <ModalPresence onDismiss={() => setOpen(false)}>{open ? <BriefingSheet {...props} onClose={() => setOpen(false)} /> : null}</ModalPresence>;
}

type Mark = { readonly key: string; readonly atMs: number; readonly text: string; readonly tone: "focus" | "drift" | "now" };

function marksOf(model: HomeModel, lang: HomeLang): Mark[] {
  const marks: Mark[] = [];
  const longest = model.pattern.longestFocus;
  if (longest) {
    const item = model.sessions.find((session) => session.kind === "focus" && Math.abs(session.startMs - longest.startMs) < 60_000)?.item;
    marks.push({ key: "longest", atMs: longest.startMs, tone: "focus", text: L(lang, "오늘 가장 긴 집중 " + formatDuration(longest.seconds, lang) + (item ? " · " + item.label : ""), "Longest focus today, " + formatDuration(longest.seconds, lang)) });
  }
  const drifts = model.sessions.filter((session): session is HomeSession => session.kind === "drift").sort((a, b) => b.seconds - a.seconds);
  if (drifts[0]) marks.push({ key: "drift", atMs: drifts[0].startMs, tone: "drift", text: L(lang, "여기서 " + formatDuration(drifts[0].seconds, lang) + " 딴짓" + (drifts[0].item ? " · " + drifts[0].item.label : ""), formatDuration(drifts[0].seconds, lang) + " of drift here") });
  const card = topCard(model, lang);
  marks.push({ key: "now", atMs: model.asOfMs, tone: "now", text: card.title });
  return marks;
}

/** c4: Drifty's notes pinned beside the hours they are about. */
export function ConceptMarks({ model, lang, appIcons, onAsk }: { readonly model: HomeModel; readonly lang: HomeLang; readonly appIcons: AppIconMap; readonly onAsk: (q: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [spots, setSpots] = useState<{ readonly right: number; readonly tops: Record<string, number> }>({ right: 0, tops: {} });
  const [open, setOpen] = useState(false);
  const marks = useMemo(() => marksOf(model, lang), [model, lang]);
  useLayoutEffect(() => {
    const root = ref.current?.closest(".day-split__main");
    if (!root) return;
    const place = () => {
      const base = root.getBoundingClientRect();
      const labels = [...root.querySelectorAll(".flow-chart-row-label")] as HTMLElement[];
      const aside = root.querySelector(".flow-chart-row-aside:not(.flow-chart-row-aside--head)") as HTMLElement | null;
      const wanted = marks.flatMap((mark) => {
        const date = new Date(mark.atMs);
        const label = labels.find((element) => element.textContent?.trim() === date.getHours() + "시" || element.textContent?.trim() === String(date.getHours()));
        if (!label) return [];
        const box = label.getBoundingClientRect();
        const nextLabel = labels[labels.indexOf(label) + 1];
        const rowHeight = nextLabel ? nextLabel.getBoundingClientRect().top - box.top : box.height;
        return [{ key: mark.key, top: box.top - base.top + (date.getMinutes() / 60) * rowHeight }];
      }).sort((a, b) => a.top - b.top);
      // Keep the notes apart: each sits at least one note's height below the one above.
      const tops: Record<string, number> = {};
      let last = -Infinity;
      for (const entry of wanted) { const top = Math.max(entry.top, last + 38); tops[entry.key] = top; last = top; }
      setSpots({ right: aside ? base.right - aside.getBoundingClientRect().left + 10 : 16, tops });
    };
    place();
    const scroller = root.querySelector(".flow-chart-scroll-area");
    scroller?.addEventListener("scroll", place, { passive: true });
    window.addEventListener("resize", place);
    const timer = window.setTimeout(place, 600);
    return () => { scroller?.removeEventListener("scroll", place); window.removeEventListener("resize", place); window.clearTimeout(timer); };
  }, [marks]);
  const card = topCard(model, lang);
  return (
    <div ref={ref} className="vc-marks" aria-label="Drifty">
      {marks.map((mark) => spots.tops[mark.key] === undefined ? null : (
        <button key={mark.key} type="button" className={"vc-mark vc-mark--" + mark.tone} style={{ top: spots.tops[mark.key], right: spots.right }} onClick={() => mark.tone === "now" ? setOpen(true) : onAsk(L(lang, formatClock(mark.atMs) + " 무렵 무엇을 했는지 알려 줘", "What was I doing around " + formatClock(mark.atMs) + "?"))}>
          <span className="vc-mark__who"><PillBrandMark /></span>
          <span className="vc-mark__text">{mark.text}</span>
        </button>
      ))}
      <ModalPresence onDismiss={() => setOpen(false)}>
        {open ? <VoiceDetail card={card} model={model} c={voiceCopy(lang)} appIcons={appIcons} onAsk={onAsk} onClose={() => setOpen(false)} /> : null}
      </ModalPresence>
    </div>
  );
}

/** c2: Chat that opens with Drifty speaking first. */
export function ConceptChat({ model, lang, appIcons, onAsk }: { readonly model: HomeModel; readonly lang: HomeLang; readonly appIcons: AppIconMap; readonly onAsk: (q: string) => void }) {
  const card = topCard(model, lang);
  const asks = threadCards(model, lang).flatMap((entry) => entry.actions).filter((action): action is Extract<HomeCardAction, { kind: "ask" }> => action.kind === "ask").slice(0, 3);
  const [text, setText] = useState("");
  return (
    <div className="page chat-page vc-chat">
      <div className="vc-chat__thread">
        <div className="chat-turn">
          <div className="chat-answer">
            <span className="vc-chat__who"><span className="vc-mark__who"><PillBrandMark /></span>Drifty · {formatClock(card.atMs)}</span>
            <div className="chat-answer__text">
              <p><strong>{card.title}</strong></p>
              {card.body ? <p>{card.body}</p> : null}
            </div>
            {card.items && card.items.length > 0 ? (
              <div className="vc-card__items">{card.items.slice(0, 3).map((item) => <span key={item.id} className="vc-item"><ItemIcon item={item} appIcons={appIcons} />{item.label} · {formatDuration(item.seconds, lang)}</span>)}</div>
            ) : null}
          </div>
          <div className="chat-followups">
            <div className="chat-followups__list">
              {asks.map((ask) => <button key={ask.id + ask.label} type="button" className="chat-suggestion" onClick={() => onAsk(ask.question)}>{ask.label}</button>)}
            </div>
          </div>
        </div>
      </div>
      <form className="chat-composer" onSubmit={(event) => { event.preventDefault(); if (text.trim()) onAsk(text.trim()); }}>
        <div className="chat-composer__box">
          <textarea value={text} onChange={(event) => setText(event.target.value)} placeholder={L(lang, "Drifty에게 답하거나 물어보세요", "Reply to Drifty or ask anything")} rows={2} />
        </div>
      </form>
    </div>
  );
}

/** c5: what Drifty said today, newest first, each with its own way to answer. */
export function ConceptFeed({ model, lang, appIcons, onAsk, onOpenDay }: { readonly model: HomeModel; readonly lang: HomeLang; readonly appIcons: AppIconMap; readonly onAsk: (q: string) => void; readonly onOpenDay: () => void }) {
  const cards = [...threadCards(model, lang)].reverse();
  const [replied, setReplied] = useState<Record<string, string>>({});
  return (
    <div className="page hf vc-feed">
      <div className="pg-head"><h1>Drifty</h1></div>
      <ol className="vc-feed__list">
        {cards.map((card, index) => (
          <li key={card.id + card.atMs} className={"vc-feed__item" + (index === 0 ? " is-latest" : "")}>
            <span className="vc-feed__time">{formatClock(card.atMs)}</span>
            <article className="vc-card vc-feed__card">
              <span className="vc-card__kicker">{card.kicker}</span>
              <p className="vc-card__title">{card.title}</p>
              {card.body ? <p className="vc-card__body">{card.body}</p> : null}
              {card.items && card.items.length > 0 ? (
                <div className="vc-card__items">{card.items.slice(0, 3).map((item) => <span key={item.id} className="vc-item"><ItemIcon item={item} appIcons={appIcons} />{item.label}</span>)}</div>
              ) : null}
              {replied[card.id] ? <p className="vc-card__reply">{replied[card.id]}</p> : card.actions.length > 0 ? (
                <div className="hf-pills vc-card__actions">
                  {card.actions.map((action) => (
                    <button key={action.id} type="button" className="chat-suggestion" onClick={() => {
                      if (action.kind === "ack") setReplied((current) => ({ ...current, [card.id]: action.reply }));
                      else if (action.kind === "ask") onAsk(action.question);
                      else onOpenDay();
                    }}>{action.label}</button>
                  ))}
                </div>
              ) : null}
            </article>
          </li>
        ))}
      </ol>
    </div>
  );
}
