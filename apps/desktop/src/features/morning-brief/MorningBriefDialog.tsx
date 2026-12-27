import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { shiftIsoDate } from "@drifty/domain";
import { ModalCloseButton } from "../../components/ModalCloseButton";
import { useModalDismiss } from "../../lib/useModalDismiss";
import { useOverlayDismiss } from "../../lib/useOverlayDismiss";
import { useLocalization } from "../localization/LocalizationContext";
import { BriefDayNavContext, type BriefDayNav } from "./MorningBriefDayNav";
import { useBriefReviewValue } from "./briefReview";
import { BriefStandupView, StandupEmptyDay, type AppIconLookup } from "./MorningBriefStandup";
import type { MorningBriefController } from "./useMorningBrief";
import { previewAppIcons } from "./briefFixture";
import { INTRO_LAYOUTS, MorningBriefIntro } from "./MorningBriefIntro";
import "./morningBrief.css";
import "./morningBriefIntro.css";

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

/** Under the Calendar's briefing button, its right edges in line, kept inside the window. */
function useEntryAnchor(active: boolean): CSSProperties | undefined {
  const [style, setStyle] = useState<CSSProperties | undefined>(undefined);
  useLayoutEffect(() => {
    if (!active) { setStyle(undefined); return; }
    const measure = () => {
      const rect = document.querySelector(".morning-brief__entry")?.getBoundingClientRect();
      if (!rect) return setStyle(undefined);
      const width = Math.min(392, window.innerWidth - 32);
      const left = Math.max(16, Math.min(rect.left - 24, window.innerWidth - width - 16));
      setStyle({ top: rect.bottom + 10, left, width, maxHeight: window.innerHeight - rect.bottom - 26, transformOrigin: rect.left + rect.width / 2 - left + "px top" });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [active]);
  return style;
}

export type MorningBriefDialogProps = {
  readonly controller: MorningBriefController;
  readonly onClose: () => void;
  /** App icons the dashboard already loaded, keyed by bundle id or app name. */
  readonly appIcons?: AppIconLookup;
};

/** The morning brief: the introduction until it is on, then yesterday and today over the Calendar, a morning at a time. */
export function MorningBriefDialog({ controller, onClose, appIcons: loadedIcons = {} }: MorningBriefDialogProps) {
  const reviewApps = useMemo(() => {
    const entries = controller.state.days.flatMap((entry) => [...entry.items, ...(entry.done ?? [])]);
    const screens = entries.flatMap((entry) => entry.screens ?? []);
    return {
      apps: [...entries.flatMap((entry) => entry.apps ?? []), ...screens.map((screen) => screen.app), "ChatGPT", "Claude"],
      sites: screens.map((screen) => screen.site).filter(Boolean),
    };
  }, [controller.state.days]);
  const appIcons = useMemo(() => ({ ...loadedIcons, ...previewAppIcons(reviewApps.apps, reviewApps.sites) }), [loadedIcons, reviewApps]);
  const { effectiveLanguage, t } = useLocalization();
  const titleId = useId();
  useModalDismiss(onClose);
  const overlayDismiss = useOverlayDismiss(onClose);
  const { state } = controller;
  // Asked before it is turned on; shown once to someone it is already on for.
  const intro = controller.introducing || (state.consent !== "on" && !controller.defaultOn);
  // It opens on this morning and follows it until the person steps to another.
  const [picked, setPicked] = useState<string | null>(null);
  const day = picked ?? controller.today;
  const reportedPast = useRef(false);
  const sectionRef = useRef<HTMLElement>(null);
  // Stepping can swap the page under the header, so focus goes back to the control that was used.
  const focusAfterStep = useRef<string | null>(null);
  const go = (next: string) => {
    const used = document.activeElement instanceof HTMLElement ? document.activeElement.closest<HTMLElement>(".sb-head [data-nav]") : null;
    focusAfterStep.current = used?.dataset.nav ?? null;
    const clamped = next > controller.today ? controller.today : next < controller.earliestDay ? controller.earliestDay : next;
    setPicked(clamped === controller.today ? null : clamped);
    if (clamped < controller.today && !reportedPast.current) {
      reportedPast.current = true;
      controller.reportPastDay();
    }
  };
  const nav: BriefDayNav = { day, today: controller.today, earliest: controller.earliestDay, go };
  const shown = intro ? null : controller.briefFor(day);
  // Design review: a forced empty-day state shows over a made list too (?briefEmptyState=).
  const forcedEmpty = useBriefReviewValue("briefEmptyState");
  const standup = !forcedEmpty && shown?.status === "ready" && (shown.items.length > 0 || (shown.done?.length ?? 0) > 0) ? shown : null;
  const goRef = useRef(go);
  goRef.current = go;
  const dayRef = useRef(day);
  dayRef.current = day;
  // ← and → step a morning from anywhere in the window while the standup is open.
  useEffect(() => {
    if (intro) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      if (event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable='true'], .date-jump")) return;
      event.preventDefault();
      goRef.current(shiftIsoDate(dayRef.current, event.key === "ArrowLeft" ? -1 : 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [intro]);
  useLayoutEffect(() => {
    const used = focusAfterStep.current;
    focusAfterStep.current = null;
    if (!used) return;
    const head = sectionRef.current?.querySelector(".sb-head");
    const wanted = head?.querySelector<HTMLButtonElement>(used === "pick" ? ".date-jump__trigger" : "[data-nav='" + used + "']");
    const target = wanted && !wanted.disabled ? wanted : head?.querySelector<HTMLButtonElement>(".sb-daynav button:not(:disabled)");
    target?.focus();
  }, [day]);
  // Design review: a review page shows the morning it asks for.
  useEffect(() => {
    if (controller.reviewDay) setPicked(controller.reviewDay === controller.today ? null : controller.reviewDay);
  }, [controller.reviewDay, controller.today]);
  const layoutValue = useBriefReviewValue("briefIntro");
  const layout = INTRO_LAYOUTS.find((candidate) => candidate === layoutValue) ?? INTRO_LAYOUTS[0];
  const frame = !intro ? "cover" : layout === "anchor" ? "anchor" : "card";
  const panelStyle = useContentPanelRect(frame === "cover");
  const anchorStyle = useEntryAnchor(frame === "anchor");
  const frameStyle = frame === "anchor" ? anchorStyle : frame === "cover" ? panelStyle : undefined;

  return (
    <div className="auth-modal__overlay" data-brief-frame={frame} {...overlayDismiss}>
      <section
        className="auth-modal modal-shell morning-brief"
        data-modal-variant="standard"
        // The briefing opens on itself (its title for a screen reader), with no row looking chosen;
        // Tab reaches the controls. The introduction starts on its button.
        data-modal-initial-selector={intro ? ".morning-brief__initial" : ".morning-brief"}
        data-layout={intro ? "intro" : standup ? "standup" : "status"}
        data-frame={frame}
        data-intro={frame === "card" ? layout : undefined}
        style={frameStyle}
        lang={effectiveLanguage}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
        ref={sectionRef}
      >
        {/* The introduction has no close button: its quiet button and Escape leave it. */}
        {intro ? null : <ModalCloseButton label={t("brief.close")} onClick={onClose} />}
        <span id={titleId} className="morning-brief__sr-title">{intro ? t("brief.intro.title") : t("brief.title")}</span>
        {intro ? (
          <MorningBriefIntro
            layout={layout}
            icons={appIcons}
            controller={controller}
            on={controller.defaultOn}
            onEnable={controller.enable}
            onLater={() => { controller.later(); onClose(); }}
            onShow={controller.showBrief}
          />
        ) : (
          <BriefDayNavContext.Provider value={nav}>
            {standup
              ? <BriefStandupView brief={standup} controller={controller} icons={appIcons} />
              : <StandupEmptyDay day={day} controller={controller} icons={appIcons} />}
          </BriefDayNavContext.Provider>
        )}
      </section>
    </div>
  );
}

