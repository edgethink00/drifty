import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { shiftIsoDate } from "@drifty/domain";
import { ModalCloseButton } from "../../components/ModalCloseButton";
import { useModalDismiss } from "../../lib/useModalDismiss";
import { useOverlayDismiss } from "../../lib/useOverlayDismiss";
import { useLocalization } from "../localization/LocalizationContext";
import { BriefHeader, BriefIntro, Evidence, FeedbackButtons, PROVIDER_NAMES, PromptBox } from "./MorningBriefParts";
import type { MorningBriefController } from "./useMorningBrief";
import { BriefLayoutView, ItemLead, ScreenShot, resolveBriefLayout, resolveBriefMotion, useContentPanelRect, type AppIconLookup } from "./MorningBriefLayouts";
import type { BriefDay, BriefItem } from "./briefTypes";
import { previewAppIcons } from "./briefFixture";
import { BriefDayNavContext, type BriefDayNav } from "./MorningBriefDayNav";
import { BRIEF_STANDUP_LAYOUTS, StandupEmptyDay, type BriefStandupLayout } from "./MorningBriefStandup";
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
  const providerName = controller.provider ? PROVIDER_NAMES[controller.provider] : "Codex";
  if (brief?.status === "no_threads") return <p className="morning-brief__status">{t("brief.noThreads")}</p>;
  if (brief && brief.items.length === 0) return <p className="morning-brief__status">{t("brief.empty")}</p>;
  if (controller.error) {
    return (
      <div className="morning-brief__status morning-brief__status--error" role="alert" data-error={controller.error}>
        <p className="morning-brief__status-title">{t(`brief.error.${controller.error}.title`, { provider: providerName })}</p>
        <p className="morning-brief__status-body">{t(`brief.error.${controller.error}.body`, { provider: providerName })}</p>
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

export type MorningBriefDialogProps = {
  readonly controller: MorningBriefController;
  readonly onClose: () => void;
  /** App icons the dashboard already loaded, keyed by bundle id or app name. */
  readonly appIcons?: AppIconLookup;
};

/** The morning brief: the introduction until it is on, then today's list beside the chosen task. */
export function MorningBriefDialog({ controller, onClose, appIcons: loadedIcons = {} }: MorningBriefDialogProps) {
  const reviewApps = useMemo(() => {
    const entries = [...(controller.brief?.items ?? []), ...(controller.brief?.done ?? [])];
    return [...entries.flatMap((entry) => entry.apps ?? []), "ChatGPT", "Claude"];
  }, [controller.brief]);
  const appIcons = useMemo(() => ({ ...loadedIcons, ...previewAppIcons(reviewApps) }), [loadedIcons, reviewApps]);
  const { effectiveLanguage, t } = useLocalization();
  const titleId = useId();
  const close = onClose;
  useModalDismiss(close);
  const overlayDismiss = useOverlayDismiss(close);
  const [selected, setSelected] = useState(0);
  const { brief, provider, state } = controller;
  const providerName = provider ? PROVIDER_NAMES[provider] : "Codex";
  const intro = state.consent !== "on" && !controller.defaultOn;
  const items = brief?.status === "ready" ? brief.items : [];
  const sourceDay = brief?.sourceDay ?? controller.today;
  const position = Math.min(selected, Math.max(items.length - 1, 0));
  const chosenLayout = resolveBriefLayout();
  const standup = (BRIEF_STANDUP_LAYOUTS as readonly string[]).includes(chosenLayout);
  const layout = !intro && brief && items.length > 0 && chosenLayout !== "sheet" ? chosenLayout : null;
  // The standup steps through its days; it opens on today and follows today until stepped away from.
  const [picked, setPicked] = useState<string | null>(null);
  const day = picked ?? controller.today;
  const reportedPast = useRef(false);
  const sectionRef = useRef<HTMLElement>(null);
  // Stepping swaps the page under the day control, so focus returns to the control that was used.
  const focusAfterStep = useRef<string | null>(null);
  const go = (next: string) => {
    const active = document.activeElement instanceof HTMLElement && document.activeElement.closest(".sb-daynav") ? document.activeElement : null;
    focusAfterStep.current = active ? (active.dataset.day ? "[data-day='" + next + "']" : active.classList.contains("sb-daynav__today") ? ".sb-daynav__step" : "[aria-label='" + (active.getAttribute("aria-label") ?? "") + "']") : null;
    const clamped = next > controller.today ? controller.today : next < controller.earliestDay ? controller.earliestDay : next;
    setPicked(clamped === controller.today ? null : clamped);
    if (clamped < controller.today && !reportedPast.current) {
      reportedPast.current = true;
      controller.reportPastDay();
    }
  };
  const nav: BriefDayNav = { day, today: controller.today, earliest: controller.earliestDay, has: (entry) => controller.briefFor(entry) !== null, go };
  const shown = standup ? controller.briefFor(day) : null;
  const shownReady = shown?.status === "ready" && (shown.items.length > 0 || (shown.done?.length ?? 0) > 0) ? shown : null;
  const dataLayout = intro ? "intro" : standup ? chosenLayout : layout ?? "sheet";
  const goRef = useRef(go);
  goRef.current = go;
  const dayRef = useRef(day);
  dayRef.current = day;
  // ← and → step days from anywhere in the window while the standup is open, also after a step left focus on the page.
  useEffect(() => {
    if (!standup || intro) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      if (event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable='true']")) return;
      event.preventDefault();
      goRef.current(shiftIsoDate(dayRef.current, event.key === "ArrowLeft" ? -1 : 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [intro, standup]);
  useLayoutEffect(() => {
    const selector = focusAfterStep.current;
    focusAfterStep.current = null;
    if (!selector) return;
    const nav = sectionRef.current?.querySelector(".sb-daynav");
    const wanted = nav?.querySelector<HTMLButtonElement>(selector);
    (wanted && !wanted.disabled ? wanted : nav?.querySelector<HTMLButtonElement>(".sb-daynav__step:not(:disabled)"))?.focus();
  }, [day]);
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
    <div className="auth-modal__overlay" data-brief-layout={intro ? undefined : standup ? chosenLayout : layout ?? undefined} data-brief-frame={covered ? "cover" : undefined} {...overlayDismiss}>
      <section
        className="auth-modal modal-shell morning-brief"
        data-modal-variant="standard"
        data-modal-initial-selector=".morning-brief__initial"
        data-layout={dataLayout}
        data-frame={covered ? "cover" : undefined}
        data-motion={covered ? resolveBriefMotion() : undefined}
        style={frameStyle}
        lang={effectiveLanguage}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
        ref={sectionRef}
      >
        <ModalCloseButton label={t("brief.close")} onClick={close} />
        <span id={titleId} className="morning-brief__sr-title">{intro ? t("brief.intro.title") : t("brief.title")}</span>
        {intro ? (
          <BriefIntro available={controller.available} providerName={providerName} onEnable={controller.enable} onLater={() => { controller.later(); close(); }} />
        ) : standup ? (
          <BriefDayNavContext.Provider value={nav}>
            {shownReady ? (
              <BriefLayoutView key={day} layout={chosenLayout as BriefStandupLayout} brief={shownReady} items={shownReady.items} controller={controller} onClose={close} icons={appIcons} />
            ) : <StandupEmptyDay day={day} controller={controller} />}
          </BriefDayNavContext.Provider>
        ) : layout && brief ? (
          <BriefLayoutView
            layout={layout}
            brief={brief}
            items={items}
            controller={controller}
            onClose={close}
            icons={appIcons}
          />
        ) : (
          <div className="morning-brief__sheet">
            <aside className="morning-brief__rail">
              <BriefHeader today={controller.today} sourceDay={sourceDay} count={brief?.status === "ready" ? items.length : null} />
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
            </aside>
            <div className="morning-brief__pane">
              {items.length > 0 && brief ? (
                <Detail key={position} day={brief} item={items[position]} position={position + 1} total={items.length} controller={controller} icons={appIcons} />
              ) : <Status controller={controller} />}
              {brief?.failedHosts.map((host) => <p key={host} className="morning-brief__fine">{t("brief.sshFailed", { host })}</p>)}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
