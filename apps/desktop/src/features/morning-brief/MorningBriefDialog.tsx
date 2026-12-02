import { useEffect, useId, useState, type KeyboardEvent } from "react";
import { ModalCloseButton } from "../../components/ModalCloseButton";
import { useModalDismiss } from "../../lib/useModalDismiss";
import { useOverlayDismiss } from "../../lib/useOverlayDismiss";
import { useLocalization } from "../localization/LocalizationContext";
import { DISPLAY_LANGUAGES } from "../localization/languageCatalog";
import { AgentMark, BriefHeader, BriefIntro, FeedbackButtons, PROVIDER_NAMES, SourceChip } from "./MorningBriefParts";
import type { MorningBriefController } from "./useMorningBrief";
import type { BriefDay, BriefItem } from "./briefTypes";
import type { BriefButtonVariant } from "./briefButtonVariant";
import "./morningBrief.css";

function useCopy(onCopied: () => void) {
  const [copied, setCopied] = useState(false);
  return {
    copied,
    copy: (text: string) => {
      void navigator.clipboard?.writeText(text).then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1500);
      }).catch(() => undefined);
      onCopied();
    },
  };
}

function Evidence({ item }: { readonly item: BriefItem }) {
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
          <p className="morning-brief__said"><AgentMark app={said.app} /><span>{said.lastAgent}</span></p>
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

function Detail({ day, item, position, total, controller }: { readonly day: BriefDay; readonly item: BriefItem; readonly position: number; readonly total: number; readonly controller: MorningBriefController }) {
  const { t } = useLocalization();
  const { copied, copy } = useCopy(() => controller.reportCopy(position));
  return (
    <article className="morning-brief__detail" aria-live="polite">
      <p className="morning-brief__detail-count">{position} / {total}</p>
      <h3 className="morning-brief__detail-title">{item.title}</h3>
      <p className="morning-brief__detail-why">{item.why}</p>
      <Evidence item={item} />
      {item.prompt ? (
        <div className="morning-brief__prompt">
          <div className="morning-brief__prompt-head">
            <p className="morning-brief__label">{t("brief.detail.prompt")}</p>
            <button type="button" className="modal-btn modal-btn--primary morning-brief__copy" onClick={() => copy(item.prompt)}>
              {copied ? t("brief.copied") : t("brief.copyPrompt")}
            </button>
          </div>
          <p className="morning-brief__prompt-text">{item.prompt}</p>
        </div>
      ) : null}
      <div className="morning-brief__detail-feedback">
        <p className="morning-brief__label">{t("brief.feedback.question")}</p>
        <FeedbackButtons showLabels value={day.feedback[String(position)]} onChange={(next) => controller.setFeedback(day.day, position, next)} />
      </div>
    </article>
  );
}

function Status({ controller }: { readonly controller: MorningBriefController }) {
  const { t } = useLocalization();
  const { brief } = controller;
  if (brief?.status === "no_threads") return <p className="morning-brief__status">{t("brief.noThreads")}</p>;
  if (brief && brief.items.length === 0) return <p className="morning-brief__status">{t("brief.empty")}</p>;
  if (controller.error) {
    return (
      <div className="morning-brief__status" role="alert">
        <p>{t("brief.failed")}</p>
        <button type="button" className="modal-btn modal-btn--secondary" onClick={controller.retry} disabled={controller.running}>{t("brief.retry")}</button>
      </div>
    );
  }
  return (
    <p className="morning-brief__status morning-brief__status--waiting" role="status">
      {controller.available ? t("brief.preparing") : t("brief.needsCli")}
    </p>
  );
}

function Notice({ controller, providerName, onTurnOff }: { readonly controller: MorningBriefController; readonly providerName: string; readonly onTurnOff: () => void }) {
  const { t } = useLocalization();
  return (
    <div className="morning-brief__notice" role="note">
      <p>{t("brief.notice", { provider: providerName })}</p>
      <div className="morning-brief__notice-actions">
        <button type="button" className="modal-btn modal-btn--secondary" onClick={controller.dismissNotice}>{t("brief.noticeOk")}</button>
        <button type="button" className="morning-brief__link" onClick={onTurnOff}>{t("brief.turnOff")}</button>
      </div>
    </div>
  );
}

function Foot({ brief, onTurnOff }: { readonly brief: BriefDay | null; readonly onTurnOff: (() => void) | null }) {
  const { effectiveLanguage, t } = useLocalization();
  const locale = DISPLAY_LANGUAGES.find((entry) => entry.value === effectiveLanguage)?.locale ?? "en-US";
  return (
    <div className="morning-brief__foot">
      {brief ? (
        <span>{t("brief.madeWith", {
          provider: PROVIDER_NAMES[brief.provider],
          time: new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).format(new Date(brief.generatedAt)),
        })}</span>
      ) : <span />}
      {onTurnOff ? <button type="button" className="morning-brief__link" onClick={onTurnOff}>{t("brief.turnOff")}</button> : null}
    </div>
  );
}

export type MorningBriefDialogProps = {
  readonly controller: MorningBriefController;
  readonly onClose: () => void;
};

/** The morning brief: the introduction until it is on, then today's list beside the chosen task. */
export function MorningBriefDialog({ controller, onClose }: MorningBriefDialogProps) {
  const { effectiveLanguage, t } = useLocalization();
  const titleId = useId();
  // Closing the list counts as reading its one-time note.
  const close = () => {
    if (controller.noticePending) controller.dismissNotice();
    onClose();
  };
  useModalDismiss(close);
  const overlayDismiss = useOverlayDismiss(close);
  const [turnedOff, setTurnedOff] = useState(false);
  const [selected, setSelected] = useState(0);
  const { brief, provider, state } = controller;
  const providerName = provider ? PROVIDER_NAMES[provider] : "Codex";
  const intro = state.consent !== "on" && !controller.defaultOn;
  const showNotice = controller.noticePending && state.consent !== "off" && !turnedOff;
  const items = brief?.status === "ready" && !turnedOff ? brief.items : [];
  const turnOff = () => { controller.turnOff(); setTurnedOff(true); };
  const sourceDay = brief?.sourceDay ?? controller.today;
  const position = Math.min(selected, Math.max(items.length - 1, 0));
  useEffect(() => {
    if (!intro && items.length > 0) controller.reportWhy(position + 1);
  }, [position]); // eslint-disable-line react-hooks/exhaustive-deps
  const onListKey = (event: KeyboardEvent<HTMLOListElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const next = Math.max(0, Math.min(items.length - 1, position + (event.key === "ArrowDown" ? 1 : -1)));
    setSelected(next);
    (event.currentTarget.querySelectorAll("button")[next] as HTMLButtonElement | undefined)?.focus();
  };

  return (
    <div className="auth-modal__overlay" {...overlayDismiss}>
      <section
        className="auth-modal modal-shell morning-brief"
        data-modal-variant="standard"
        data-modal-initial-selector=".morning-brief__initial"
        data-layout={intro ? "intro" : "sheet"}
        lang={effectiveLanguage}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <ModalCloseButton label={t("brief.close")} onClick={close} />
        <span id={titleId} className="morning-brief__sr-title">{intro ? t("brief.intro.title") : t("brief.title")}</span>
        {intro ? (
          <BriefIntro available={controller.available} providerName={providerName} onEnable={controller.enable} onLater={() => { controller.later(); close(); }} />
        ) : (
          <div className="morning-brief__sheet">
            <aside className="morning-brief__rail">
              <BriefHeader today={controller.today} sourceDay={sourceDay} count={brief?.status === "ready" && !turnedOff ? items.length : null} />
              {items.length > 0 && brief ? (
                <ol className="morning-brief__rail-list" onKeyDown={onListKey}>
                  {items.map((item, index) => (
                    <li key={brief.day + index}>
                      <button
                        type="button"
                        className={"morning-brief__rail-item" + (index === position ? " morning-brief__initial" : "")}
                        aria-current={index === position || undefined}
                        data-feedback={brief.feedback[String(index + 1)] ?? undefined}
                        onClick={() => setSelected(index)}
                      >
                        <span className="morning-brief__num">{index + 1}</span>
                        <span className="morning-brief__rail-title">{item.title}</span>
                        {item.threads[0] ? <AgentMark app={item.threads[0].app} /> : null}
                      </button>
                    </li>
                  ))}
                </ol>
              ) : null}
              {showNotice ? <Notice controller={controller} providerName={providerName} onTurnOff={turnOff} /> : null}
              {turnedOff ? null : <Foot brief={brief} onTurnOff={showNotice ? null : turnOff} />}
            </aside>
            <div className="morning-brief__pane">
              {turnedOff ? (
                <p className="morning-brief__status" role="status">{t("brief.turnedOff")}</p>
              ) : items.length > 0 && brief ? (
                <Detail key={position} day={brief} item={items[position]} position={position + 1} total={items.length} controller={controller} />
              ) : <Status controller={controller} />}
              {turnedOff ? null : brief?.failedHosts.map((host) => <p key={host} className="morning-brief__fine">{t("brief.sshFailed", { host })}</p>)}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

/** Opens today's list from the Calendar header. The variants are review candidates. */
export function MorningBriefHeaderButton({ variant, active, unseen, count, firstTitle, onOpen }: {
  readonly variant: BriefButtonVariant;
  readonly active: boolean;
  readonly unseen: boolean;
  /** Today's open items once the list is ready, otherwise null. */
  readonly count: number | null;
  readonly firstTitle: string | null;
  readonly onOpen: () => void;
}) {
  const { t } = useLocalization();
  const label = t("brief.nav");
  const countText = count === null ? null : count === 1 ? t("brief.header.countOne") : t("brief.header.count", { count: String(count) });
  const accessible = countText ? label + " · " + countText : label;
  const dot = unseen ? <span className="morning-brief__dot morning-brief__entry-dot" aria-hidden="true" /> : null;
  const badge = count !== null && count > 0 ? <span className="morning-brief__entry-badge" aria-hidden="true">{count}</span> : null;
  const common = { type: "button" as const, "aria-label": accessible, "aria-pressed": active, title: accessible, onClick: onOpen, "data-variant": variant };
  if (variant === "line") {
    return (
      <button {...common} className="morning-brief__entry-line">
        {dot ?? <span className="morning-brief__entry-line-mark" aria-hidden="true" />}
        <span>{countText && count ? countText : label}</span>
        <ChevronRight />
      </button>
    );
  }
  if (variant === "peek" && firstTitle) {
    return (
      <button {...common} className="app-btn app-btn--secondary app-btn--header-action morning-brief__entry morning-brief__entry--peek">
        <span className="morning-brief__entry-badge" aria-hidden="true">1</span>
        <span className="morning-brief__entry-text">{firstTitle}</span>
        {count && count > 1 ? <span className="morning-brief__entry-more" aria-hidden="true">+{count - 1}</span> : null}
        {dot}
      </button>
    );
  }
  if (variant === "icon" || variant === "cat") {
    return (
      <button {...common} className="app-btn app-btn--secondary app-btn--header-action app-btn--icon morning-brief__entry">
        {variant === "cat" ? <CatHead /> : <ListCheck />}
        {badge ? <span className="morning-brief__entry-corner">{badge}</span> : dot}
      </button>
    );
  }
  return (
    <button {...common} className="app-btn app-btn--secondary app-btn--header-action morning-brief__entry">
      {variant === "count" ? null : <ListCheck />}
      <span className="morning-brief__entry-text">{variant === "count" && count ? t("brief.entry.count", { count: String(count) }) : label}</span>
      {variant === "label" ? badge ?? dot : dot}
    </button>
  );
}

function ListCheck() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" width={16} height={16} aria-hidden="true">
      <path d="m4 6.5 1.5 1.5L8 5.5" />
      <path d="M11 7h9M11 12h9M11 17h6" />
      <path d="M5 12h2M5 17h2" />
    </svg>
  );
}

function CatHead() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" width={17} height={17} aria-hidden="true">
      <path d="M5 9.5V4.5l4 3a8.5 8.5 0 0 1 6 0l4-3v5a7 7 0 0 1 .5 3c0 4-3.4 6.5-7.5 6.5S4.5 16.5 4.5 12.5a7 7 0 0 1 .5-3z" />
      <path d="M9 12.5h.01M15 12.5h.01" strokeWidth="2.4" />
      <path d="M11 15.5c.6.5 1.4.5 2 0" />
    </svg>
  );
}

function ChevronRight() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width={12} height={12} aria-hidden="true">
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}
