import { useId, useState } from "react";
import { ModalCloseButton } from "../../components/ModalCloseButton";
import { useModalDismiss } from "../../lib/useModalDismiss";
import { useOverlayDismiss } from "../../lib/useOverlayDismiss";
import { useLocalization } from "../localization/LocalizationContext";
import { DISPLAY_LANGUAGES } from "../localization/languageCatalog";
import { briefDayLabel, type MorningBriefController } from "./useMorningBrief";
import type { BriefDay, BriefFeedback, BriefItem } from "./briefTypes";
import "./morningBrief.css";

const PROVIDER_NAMES = { codex: "Codex", claude: "Claude Code" } as const;

function BriefItemCard({ day, item, position, feedback, controller }: {
  readonly day: string;
  readonly item: BriefItem;
  readonly position: number;
  readonly feedback: BriefFeedback | undefined;
  readonly controller: MorningBriefController;
}) {
  const { t } = useLocalization();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const choices: readonly [BriefFeedback, string][] = [
    ["useful", t("brief.useful")],
    ["not_useful", t("brief.notUseful")],
    ["done", t("brief.done")],
  ];
  return (
    <li className="morning-brief__item" data-feedback={feedback ?? undefined}>
      <p className="morning-brief__item-title">{item.title}</p>
      <p className="morning-brief__item-why">{item.why}</p>
      {open ? (
        <dl className="morning-brief__evidence">
          {item.openSignal ? (<div><dt>{t("brief.openSignal")}</dt><dd>{item.openSignal}</dd></div>) : null}
          {item.threads.map((thread, index) => (
            <div key={"t" + index}>
              <dt>{t("brief.thread")}</dt>
              <dd>{PROVIDER_NAMES[thread.app]} · {thread.title}{thread.folder ? " · " + thread.folder : ""}{thread.host && thread.host !== "local" ? " · " + thread.host : ""}</dd>
            </div>
          ))}
          {item.activity.map((title, index) => (<div key={"c" + index}><dt>{t("brief.onScreen")}</dt><dd>{title}</dd></div>))}
        </dl>
      ) : null}
      <div className="morning-brief__actions">
        <div className="morning-brief__feedback" role="group">
          {choices.map(([value, label]) => (
            <button
              key={value}
              type="button"
              className="morning-brief__chip"
              aria-pressed={feedback === value}
              onClick={() => controller.setFeedback(day, position, feedback === value ? null : value)}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="morning-brief__link"
          aria-expanded={open}
          onClick={() => { if (!open) controller.reportWhy(position); setOpen(!open); }}
        >
          {open ? t("brief.hideWhy") : t("brief.showWhy")}
        </button>
        {item.prompt ? (
          <button
            type="button"
            className="modal-btn modal-btn--secondary morning-brief__copy"
            onClick={() => {
              void navigator.clipboard?.writeText(item.prompt).then(() => {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1500);
              }).catch(() => undefined);
              controller.reportCopy(position);
            }}
          >
            {copied ? t("brief.copied") : t("brief.copyPrompt")}
          </button>
        ) : null}
      </div>
    </li>
  );
}

function BriefList({ brief, controller }: { readonly brief: BriefDay; readonly controller: MorningBriefController }) {
  const { t } = useLocalization();
  if (brief.status === "no_threads") return <p className="morning-brief__status">{t("brief.noThreads")}</p>;
  if (brief.items.length === 0) return <p className="morning-brief__status">{t("brief.empty")}</p>;
  return (
    <ol className="morning-brief__items">
      {brief.items.map((item, index) => (
        <BriefItemCard key={brief.day + index} day={brief.day} item={item} position={index + 1} feedback={brief.feedback[String(index + 1)]} controller={controller} />
      ))}
    </ol>
  );
}

export type MorningBriefDialogProps = {
  readonly controller: MorningBriefController;
  readonly onClose: () => void;
};

/** The morning brief: the introduction until it is turned on, then today's list. */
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
  const [showEarlier, setShowEarlier] = useState(false);
  const showNotice = controller.noticePending && controller.state.consent !== "off";
  const { brief, provider, state } = controller;
  const providerName = provider ? PROVIDER_NAMES[provider] : "Codex";
  const intro = state.consent !== "on" && !controller.defaultOn;
  const locale = DISPLAY_LANGUAGES.find((entry) => entry.value === effectiveLanguage)?.locale ?? "en-US";
  const earlier = state.days.filter((day) => day.day !== controller.today && day.items.length > 0).slice(0, 6);

  return (
    <div className="auth-modal__overlay" {...overlayDismiss}>
      <section
        className="auth-modal modal-shell morning-brief"
        data-modal-variant="standard"
        data-mode={intro ? "intro" : "list"}
        lang={effectiveLanguage}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <ModalCloseButton label={t("brief.close")} onClick={close} />
        <div className="auth-modal__header morning-brief__header">
          <h2 id={titleId}>
            {intro ? t("brief.intro.title") : t("brief.title")}
            <span className="status-badge status-badge--beta morning-brief__badge">{t("common.beta")}</span>
          </h2>
          {!intro ? <p className="morning-brief__subtitle">{t("brief.subtitle", { date: briefDayLabel(brief?.sourceDay ?? controller.today, effectiveLanguage) })}</p> : null}
        </div>
        {intro ? (
          <div className="morning-brief__intro">
            <p>{t("brief.intro.what")}</p>
            <p>{t("brief.intro.where", { provider: providerName })}</p>
            <p className="morning-brief__fine">{t("brief.intro.limits")}</p>
            {controller.available ? (
              <div className="morning-brief__intro-actions">
                <button type="button" className="modal-btn modal-btn--primary" onClick={controller.enable}>{t("brief.intro.enable")}</button>
                <button type="button" className="modal-btn modal-btn--ghost" onClick={() => { controller.later(); close(); }}>{t("brief.intro.later")}</button>
              </div>
            ) : (
              <p className="morning-brief__status" role="status">{t("brief.needsCli")}</p>
            )}
          </div>
        ) : turnedOff ? (
          <p className="morning-brief__status" role="status">{t("brief.turnedOff")}</p>
        ) : (
          <div className="morning-brief__body">
            {showNotice ? (
              <div className="morning-brief__notice" role="note">
                <p>{t("brief.notice", { provider: providerName })}</p>
                <div className="morning-brief__notice-actions">
                  <button type="button" className="modal-btn modal-btn--secondary" onClick={controller.dismissNotice}>{t("brief.noticeOk")}</button>
                  <button type="button" className="morning-brief__link" onClick={() => { controller.turnOff(); setTurnedOff(true); }}>{t("brief.turnOff")}</button>
                </div>
              </div>
            ) : null}
            {brief ? <BriefList brief={brief} controller={controller} /> : controller.error ? (
              <div className="morning-brief__status" role="alert">
                <p>{t("brief.failed")}</p>
                <button type="button" className="modal-btn modal-btn--ghost" onClick={controller.retry} disabled={controller.running}>{t("brief.retry")}</button>
              </div>
            ) : (
              <p className="morning-brief__status" role="status">{controller.available ? t("brief.preparing") : t("brief.needsCli")}</p>
            )}
            {brief?.failedHosts.map((host) => <p key={host} className="morning-brief__fine">{t("brief.sshFailed", { host })}</p>)}
            {earlier.length > 0 ? (
              <div className="morning-brief__earlier">
                <button type="button" className="morning-brief__link" aria-expanded={showEarlier} onClick={() => setShowEarlier(!showEarlier)}>{t("brief.earlier")}</button>
                {showEarlier ? earlier.map((day) => (
                  <section key={day.day} className="morning-brief__earlier-day">
                    <h3>{briefDayLabel(day.day, effectiveLanguage)}</h3>
                    <BriefList brief={day} controller={controller} />
                  </section>
                )) : null}
              </div>
            ) : null}
            <div className="morning-brief__foot">
              {brief ? (
                <span>{t("brief.madeWith", {
                  provider: PROVIDER_NAMES[brief.provider],
                  time: new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).format(new Date(brief.generatedAt)),
                })}</span>
              ) : <span />}
              <button type="button" className="morning-brief__link" onClick={() => { controller.turnOff(); setTurnedOff(true); }}>{t("brief.turnOff")}</button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

export function MorningBriefNavItem({ collapsed, active, unseen, onOpen }: {
  readonly collapsed: boolean;
  readonly active: boolean;
  readonly unseen: boolean;
  readonly onOpen: () => void;
}) {
  const { t } = useLocalization();
  const label = t("brief.nav");
  return (
    <button type="button" className={"nav-item" + (active ? " active" : "")} aria-description={t("common.beta")} onClick={onOpen}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" width={18} height={18} aria-hidden="true">
        <path d="M4 18h10" />
        <path d="M4 12h7" />
        <path d="M4 6h12" />
        <path d="m15 13 3 3-3 3" />
        <path d="M18 16h-3.5" />
      </svg>
      <span>{label}</span>
      {unseen ? <span className="morning-brief__dot" aria-hidden="true" /> : null}
      <span className="status-badge status-badge--beta nav-item__badge" aria-hidden="true">{t("common.beta")}</span>
      {collapsed ? <span className="nav-item__hover-label" aria-hidden="true">{label}</span> : null}
    </button>
  );
}

