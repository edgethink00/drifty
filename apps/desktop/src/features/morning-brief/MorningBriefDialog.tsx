import { useEffect, useId, useMemo, useState, type KeyboardEvent } from "react";
import { ModalCloseButton } from "../../components/ModalCloseButton";
import { useModalDismiss } from "../../lib/useModalDismiss";
import { useOverlayDismiss } from "../../lib/useOverlayDismiss";
import { useLocalization } from "../localization/LocalizationContext";
import { DISPLAY_LANGUAGES } from "../localization/languageCatalog";
import { BriefHeader, BriefIntro, Evidence, FeedbackButtons, PROVIDER_NAMES, PromptBox } from "./MorningBriefParts";
import type { MorningBriefController } from "./useMorningBrief";
import { BriefLayoutView, ItemLead, ScreenShot, resolveBriefLayout, useContentPanelRect, type AppIconLookup } from "./MorningBriefLayouts";
import type { BriefDay, BriefItem } from "./briefTypes";
import { previewAppIcons } from "./briefFixture";
import "./morningBrief.css";

function Detail({ day, item, position, total, controller, icons }: { readonly day: BriefDay; readonly item: BriefItem; readonly position: number; readonly total: number; readonly controller: MorningBriefController; readonly icons: AppIconLookup }) {
  const { t } = useLocalization();
  return (
    <article className="morning-brief__detail" aria-live="polite">
      <p className="morning-brief__detail-count">{position} / {total}</p>
      <h3 className="morning-brief__detail-title">{item.title}</h3>
      <p className="morning-brief__detail-why">{item.why}</p>
      <ScreenShot item={item} icons={icons} wide />
      <PromptBox item={item} onCopied={() => controller.reportCopy(position)} />
      <Evidence item={item} />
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
  /** App icons the dashboard already loaded, keyed by bundle id or app name. */
  readonly appIcons?: AppIconLookup;
};

/** The morning brief: the introduction until it is on, then today's list beside the chosen task. */
export function MorningBriefDialog({ controller, onClose, appIcons: loadedIcons = {} }: MorningBriefDialogProps) {
  const appIcons = useMemo(() => ({ ...loadedIcons, ...previewAppIcons() }), [loadedIcons]);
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
  const chosenLayout = resolveBriefLayout();
  const layout = !intro && !turnedOff && brief && items.length > 0 && chosenLayout !== "sheet" ? chosenLayout : null;
  // The introduction is a dialog; the list takes the content panel's place.
  const covered = !intro;
  const frameStyle = useContentPanelRect(covered);
  useEffect(() => {
    if (!intro && !layout && items.length > 0) controller.reportWhy(position + 1);
  }, [position]); // eslint-disable-line react-hooks/exhaustive-deps
  const onListKey = (event: KeyboardEvent<HTMLOListElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const next = Math.max(0, Math.min(items.length - 1, position + (event.key === "ArrowDown" ? 1 : -1)));
    setSelected(next);
    (event.currentTarget.querySelectorAll("button")[next] as HTMLButtonElement | undefined)?.focus();
  };

  return (
    <div className="auth-modal__overlay" data-brief-layout={layout ?? undefined} data-brief-frame={covered ? "cover" : undefined} {...overlayDismiss}>
      <section
        className="auth-modal modal-shell morning-brief"
        data-modal-variant="standard"
        data-modal-initial-selector=".morning-brief__initial"
        data-layout={intro ? "intro" : layout ?? "sheet"}
        data-frame={covered ? "cover" : undefined}
        style={frameStyle}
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
        ) : layout && brief ? (
          <BriefLayoutView
            layout={layout}
            brief={brief}
            items={items}
            controller={controller}
            onClose={close}
            icons={appIcons}
            extras={<>{showNotice ? <Notice controller={controller} providerName={providerName} onTurnOff={turnOff} /> : null}<Foot brief={brief} onTurnOff={showNotice ? null : turnOff} /></>}
          />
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
                        <ItemLead item={item} position={index + 1} icons={appIcons} />
                        <span className="morning-brief__rail-title">{item.title}</span>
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
                <Detail key={position} day={brief} item={items[position]} position={position + 1} total={items.length} controller={controller} icons={appIcons} />
              ) : <Status controller={controller} />}
              {turnedOff ? null : brief?.failedHosts.map((host) => <p key={host} className="morning-brief__fine">{t("brief.sshFailed", { host })}</p>)}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
