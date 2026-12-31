import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from "react";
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
import { INTRO_LAST_PAGE, MorningBriefIntro } from "./MorningBriefIntro";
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

type EntryPlace = { readonly around: string; readonly origin: string };

/** The whole window but the button, its corners rounded as the button's are. */
function windowAround(rect: DOMRect, radius: number): string {
  const { left: x, top: y, right, bottom } = rect;
  const corner = `a${radius} ${radius} 0 0 1`;
  return `path(evenodd, "M0 0H${window.innerWidth}V${window.innerHeight}H0ZM${x + radius} ${y}H${right - radius}${corner} ${radius} ${radius}V${bottom - radius}${corner} ${-radius} ${radius}H${x + radius}${corner} ${-radius} ${-radius}V${y + radius}${corner} ${radius} ${-radius}Z")`;
}

/** Where the Calendar's briefing button is: the introduction grows out of it and goes back into it. */
function useEntryPlace(active: boolean, panel: RefObject<HTMLElement>): EntryPlace | null {
  const [place, setPlace] = useState<EntryPlace | null>(null);
  useLayoutEffect(() => {
    if (!active) { setPlace(null); return; }
    const measure = () => {
      const entry = document.querySelector<HTMLElement>(".morning-brief__entry");
      const card = panel.current;
      const rect = entry?.getBoundingClientRect();
      if (!entry || !card || !rect || rect.width === 0) return setPlace(null);
      setPlace({
        around: windowAround(rect, parseFloat(getComputedStyle(entry).borderTopLeftRadius) || 0),
        // Layout offsets, so the card's own growing does not move the point it grows from.
        origin: `${rect.left + rect.width / 2 - card.offsetLeft}px ${rect.top + rect.height / 2 - card.offsetTop}px`,
      });
    };
    measure();
    // The header moves the button as its own numbers arrive.
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    const entry = document.querySelector(".morning-brief__entry");
    if (observer) for (const element of [entry, entry?.parentElement, panel.current]) if (element) observer.observe(element);
    window.addEventListener("resize", measure);
    return () => { observer?.disconnect(); window.removeEventListener("resize", measure); };
  }, [active, panel]);
  return place;
}

/** Turned on, the card opens out into the briefing from where it stood. */
function useOpenOut(panel: RefObject<HTMLElement>, frame: "card" | "cover", placed: boolean) {
  const card = useRef<{ readonly rect: DOMRect; readonly shade: string } | null>(null);
  useLayoutEffect(() => {
    const element = panel.current;
    const from = card.current?.rect;
    if (!element || !from || frame !== "cover" || !placed) return;
    const shade = card.current?.shade ?? "";
    card.current = null;
    if (typeof element.animate !== "function" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { delete element.dataset.opening; return; }
    const to = element.getBoundingClientRect();
    const inset = [from.top - to.top, to.right - from.right, to.bottom - from.bottom, from.left - to.left].map((value) => Math.max(0, value) + "px").join(" ");
    const motion = element.animate([{ clipPath: `inset(${inset} round 26px)` }, { clipPath: "inset(0px round 12px)" }], { duration: 480, easing: "cubic-bezier(.4, 0, .1, 1)" });
    // The sheet is as solid as the card was, and turns to glass once the Calendar under it has gone (420ms, see [data-opening]).
    element.animate([{ backgroundColor: "var(--brief-panel)" }, { backgroundColor: "var(--brief-panel)", offset: 0.64 }, {}], { duration: 680 });
    // The dim lifts as the sheet grows, which keeps the sheet's edge in sight.
    if (shade) element.parentElement?.animate([{ backgroundColor: shade }, { backgroundColor: "transparent" }], { duration: 360, easing: "ease-in" });
    motion.onfinish = motion.oncancel = () => { delete element.dataset.opening; };
  }, [frame, panel, placed]);
  return (open: () => void) => () => {
    const element = panel.current;
    const dim = element?.parentElement?.querySelector(".mbn-dim");
    card.current = element ? { rect: element.getBoundingClientRect(), shade: dim ? getComputedStyle(dim).backgroundColor : "" } : null;
    // Marked before the change, so the Calendar stays until the sheet covers it (see [data-opening]).
    if (element) element.dataset.opening = "";
    open();
  };
}

/** Mornings read ahead of the one shown, so stepping back finds its record already there. */
const MORNINGS_READ_AHEAD = 3;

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
  const { state } = controller;
  // Until it is turned on, the button opens the introduction, which asks.
  const intro = state.consent !== "on";
  const [introPage, setIntroPage] = useState(0);
  const [skipped, setSkipped] = useState(false);
  // Turned off, its button goes too, so the card does not go back into it.
  const [turnedOff, setTurnedOff] = useState(false);
  const skipIntro = () => { setSkipped(true); setIntroPage(INTRO_LAST_PAGE); };
  // As in the introduction after setup, leaving early still passes the page with the choice.
  const dismiss = !intro ? onClose : introPage < INTRO_LAST_PAGE ? skipIntro : () => { controller.later(); onClose(); };
  useModalDismiss(dismiss);
  const overlayDismiss = useOverlayDismiss(dismiss);
  // It opens on this morning and follows it until the person steps to another.
  const [picked, setPicked] = useState<string | null>(null);
  // The parts settle in as the briefing opens; a morning stepped to is simply there.
  const [stepped, setStepped] = useState(false);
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
    setStepped(true);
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
  // Once this morning has what it shows, the ones before it are read, from this computer's records only.
  const { earliestDay, readRecord } = controller;
  const settled = !intro && (standup !== null || controller.recordFor(day) !== null);
  useEffect(() => {
    if (!settled) return;
    for (let back = 1; back <= MORNINGS_READ_AHEAD; back += 1) {
      const earlier = shiftIsoDate(day, -back);
      if (earlier >= earliestDay) readRecord(earlier);
    }
  }, [day, earliestDay, readRecord, settled]);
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
  const frame = intro ? "card" : "cover";
  const panelStyle = useContentPanelRect(frame === "cover");
  const entry = useEntryPlace(frame === "card", sectionRef);
  const openOut = useOpenOut(sectionRef, frame, panelStyle !== undefined);

  return (
    <div className="auth-modal__overlay" data-brief-frame={frame} data-leaves={turnedOff ? "off" : undefined} {...overlayDismiss}>
      {intro ? <div className="mbn-dim" style={entry ? { clipPath: entry.around } : undefined} aria-hidden="true" /> : null}
      <section
        className="auth-modal modal-shell morning-brief"
        data-modal-variant="standard"
        // The briefing opens on itself (its title for a screen reader), with no row looking chosen;
        // Tab reaches the controls. The introduction starts on its button.
        data-modal-initial-selector={intro ? ".morning-brief__initial" : ".morning-brief"}
        data-layout={intro ? "intro" : standup ? "standup" : "status"}
        data-frame={frame}
        data-stepped={stepped || undefined}
        style={intro ? (entry ? { "--mbn-from": entry.origin } as CSSProperties : undefined) : panelStyle}
        lang={effectiveLanguage}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
        ref={sectionRef}
      >
        {/* The introduction has no close button: its last page turns it on or off. */}
        {intro ? null : <ModalCloseButton label={t("brief.close")} onClick={onClose} />}
        <span id={titleId} className="morning-brief__sr-title">{t("brief.title")}</span>
        {intro ? (
          <MorningBriefIntro
            page={introPage}
            skipped={skipped}
            onPage={(next) => { setIntroPage(next); if (next < INTRO_LAST_PAGE) setSkipped(false); }}
            onSkip={skipIntro}
            controller={controller}
            onEnable={openOut(controller.enable)}
            onOff={() => { setTurnedOff(true); controller.setEnabled(false); onClose(); }}
            onLater={() => { controller.later(); onClose(); }}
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

