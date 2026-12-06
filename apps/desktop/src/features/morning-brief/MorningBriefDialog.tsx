import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { shiftIsoDate } from "@drifty/domain";
import { ModalCloseButton } from "../../components/ModalCloseButton";
import { useModalDismiss } from "../../lib/useModalDismiss";
import { useOverlayDismiss } from "../../lib/useOverlayDismiss";
import { useLocalization } from "../localization/LocalizationContext";
import { BriefIntro, PROVIDER_NAMES } from "./MorningBriefParts";
import { BriefDayNavContext, type BriefDayNav } from "./MorningBriefDayNav";
import { BriefStandupView, StandupEmptyDay, type AppIconLookup } from "./MorningBriefStandup";
import type { MorningBriefController } from "./useMorningBrief";
import { previewAppIcons } from "./briefFixture";
import "./morningBrief.css";

/**
 * The brief covers the Calendar's content panel: the sidebar stays visible and usable, and the
 * brief takes the panel's place until it is closed.
 */
function useContentPanelRect(active: boolean): CSSProperties | undefined {
  const [style, setStyle] = useState<CSSProperties | undefined>(undefined);
  useLayoutEffect(() => {
    if (!active) { setStyle(undefined); return; }
    const measure = () => {
      const panel = document.querySelector(".content");
      if (!panel) return setStyle(undefined);
      const rect = panel.getBoundingClientRect();
      setStyle({ top: rect.top, left: rect.left, width: rect.width, height: rect.height });
    };
    measure();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    const panel = document.querySelector(".content");
    if (observer && panel) observer.observe(panel);
    window.addEventListener("resize", measure);
    return () => { observer?.disconnect(); window.removeEventListener("resize", measure); };
  }, [active]);
  return style;
}

export type MorningBriefDialogProps = {
  readonly controller: MorningBriefController;
  readonly onClose: () => void;
  /** App icons the dashboard already loaded, keyed by bundle id or app name. */
  readonly appIcons?: AppIconLookup;
};

/** The morning brief: the introduction until it is on, then yesterday and today over the Calendar, a day at a time. */
export function MorningBriefDialog({ controller, onClose, appIcons: loadedIcons = {} }: MorningBriefDialogProps) {
  const reviewApps = useMemo(() => {
    const entries = controller.state.days.flatMap((entry) => [...entry.items, ...(entry.done ?? [])]);
    return [...entries.flatMap((entry) => entry.apps ?? []), "ChatGPT", "Claude"];
  }, [controller.state.days]);
  const appIcons = useMemo(() => ({ ...loadedIcons, ...previewAppIcons(reviewApps) }), [loadedIcons, reviewApps]);
  const { effectiveLanguage, t } = useLocalization();
  const titleId = useId();
  useModalDismiss(onClose);
  const overlayDismiss = useOverlayDismiss(onClose);
  const { provider, state } = controller;
  const providerName = provider ? PROVIDER_NAMES[provider] : "Codex";
  const intro = state.consent !== "on" && !controller.defaultOn;
  // The standup steps through its days; it opens on today and follows today until stepped away from.
  const [picked, setPicked] = useState<string | null>(null);
  const day = picked ?? controller.today;
  const reportedPast = useRef(false);
  const sectionRef = useRef<HTMLElement>(null);
  // Stepping swaps the page under the day control, so focus returns to the control that was used.
  const focusAfterStep = useRef<string | null>(null);
  const go = (next: string) => {
    const active = document.activeElement instanceof HTMLElement && document.activeElement.closest(".sb-daynav") ? document.activeElement : null;
    focusAfterStep.current = active ? (active.dataset.day ? "[data-day='" + next + "']" : active.dataset.nav === "today" ? "button:not(:disabled)" : "[aria-label='" + (active.getAttribute("aria-label") ?? "") + "']") : null;
    const clamped = next > controller.today ? controller.today : next < controller.earliestDay ? controller.earliestDay : next;
    setPicked(clamped === controller.today ? null : clamped);
    if (clamped < controller.today && !reportedPast.current) {
      reportedPast.current = true;
      controller.reportPastDay();
    }
  };
  const nav: BriefDayNav = { day, today: controller.today, earliest: controller.earliestDay, has: (entry) => controller.briefFor(entry) !== null, go };
  const shown = intro ? null : controller.briefFor(day);
  const standup = shown?.status === "ready" && (shown.items.length > 0 || (shown.done?.length ?? 0) > 0) ? shown : null;
  const goRef = useRef(go);
  goRef.current = go;
  const dayRef = useRef(day);
  dayRef.current = day;
  // ← and → step days from anywhere in the window while the standup is open, also after a step left focus on the page.
  useEffect(() => {
    if (intro) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      if (event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable='true']")) return;
      event.preventDefault();
      goRef.current(shiftIsoDate(dayRef.current, event.key === "ArrowLeft" ? -1 : 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [intro]);
  useLayoutEffect(() => {
    const selector = focusAfterStep.current;
    focusAfterStep.current = null;
    if (!selector) return;
    const control = sectionRef.current?.querySelector(".sb-daynav");
    const wanted = control?.querySelector<HTMLButtonElement>(selector);
    (wanted && !wanted.disabled ? wanted : control?.querySelector<HTMLButtonElement>("button:not(:disabled)"))?.focus();
  }, [day]);
  // The introduction is a dialog; the standup takes the content panel's place.
  const covered = !intro;
  const frameStyle = useContentPanelRect(covered);

  return (
    <div className="auth-modal__overlay" data-brief-frame={covered ? "cover" : undefined} {...overlayDismiss}>
      <section
        className="auth-modal modal-shell morning-brief"
        data-modal-variant="standard"
        data-modal-initial-selector=".morning-brief__initial"
        data-layout={intro ? "intro" : standup ? "standup" : "status"}
        data-frame={covered ? "cover" : undefined}
        style={frameStyle}
        lang={effectiveLanguage}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
        ref={sectionRef}
      >
        <ModalCloseButton label={t("brief.close")} onClick={onClose} />
        <span id={titleId} className="morning-brief__sr-title">{intro ? t("brief.intro.title") : t("brief.title")}</span>
        {intro ? (
          <BriefIntro available={controller.available} providerName={providerName} onEnable={controller.enable} onLater={() => { controller.later(); onClose(); }} />
        ) : (
          <BriefDayNavContext.Provider value={nav}>
            {standup
              ? <BriefStandupView key={day} brief={standup} controller={controller} icons={appIcons} />
              : <StandupEmptyDay day={day} controller={controller} />}
          </BriefDayNavContext.Provider>
        )}
      </section>
    </div>
  );
}

