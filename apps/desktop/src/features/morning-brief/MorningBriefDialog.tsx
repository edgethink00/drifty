import { useId, useLayoutEffect, useMemo, useState, type CSSProperties } from "react";
import { ModalCloseButton } from "../../components/ModalCloseButton";
import { useModalDismiss } from "../../lib/useModalDismiss";
import { useOverlayDismiss } from "../../lib/useOverlayDismiss";
import { useLocalization } from "../localization/LocalizationContext";
import { BriefIntro, PROVIDER_NAMES } from "./MorningBriefParts";
import { BriefStandupStatus, BriefStandupView, type AppIconLookup } from "./MorningBriefStandup";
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

function Status({ controller }: { readonly controller: MorningBriefController }) {
  const { t } = useLocalization();
  const { brief } = controller;
  const providerName = controller.provider ? PROVIDER_NAMES[controller.provider] : "Codex";
  if (brief?.status === "no_threads") return <p className="morning-brief__status">{t("brief.noThreads")}</p>;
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

/** The morning brief: the introduction until it is on, then yesterday and today over the Calendar. */
export function MorningBriefDialog({ controller, onClose, appIcons: loadedIcons = {} }: MorningBriefDialogProps) {
  const reviewApps = useMemo(() => {
    const entries = [...(controller.brief?.items ?? []), ...(controller.brief?.done ?? [])];
    const screens = entries.flatMap((entry) => entry.screens ?? []);
    return {
      apps: [...entries.flatMap((entry) => entry.apps ?? []), ...screens.map((screen) => screen.app), "ChatGPT", "Claude"],
      sites: screens.map((screen) => screen.site).filter(Boolean),
    };
  }, [controller.brief]);
  const appIcons = useMemo(() => ({ ...loadedIcons, ...previewAppIcons(reviewApps.apps, reviewApps.sites) }), [loadedIcons, reviewApps]);
  const { effectiveLanguage, t } = useLocalization();
  const titleId = useId();
  useModalDismiss(onClose);
  const overlayDismiss = useOverlayDismiss(onClose);
  const { brief, provider, state } = controller;
  const providerName = provider ? PROVIDER_NAMES[provider] : "Codex";
  const intro = state.consent !== "on" && !controller.defaultOn;
  const standup = !intro && brief?.status === "ready" ? brief : null;
  // The introduction is a dialog; the standup takes the content panel's place.
  const covered = !intro;
  const frameStyle = useContentPanelRect(covered);

  return (
    <div className="auth-modal__overlay" data-brief-frame={covered ? "cover" : undefined} {...overlayDismiss}>
      <section
        className="auth-modal modal-shell morning-brief"
        data-modal-variant="standard"
        // The briefing opens on itself (its title for a screen reader), with no row looking chosen;
        // Tab reaches the controls. The introduction starts on its button.
        data-modal-initial-selector={intro ? ".morning-brief__initial" : ".morning-brief"}
        data-layout={intro ? "intro" : standup ? "standup" : "status"}
        data-frame={covered ? "cover" : undefined}
        style={frameStyle}
        lang={effectiveLanguage}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <ModalCloseButton label={t("brief.close")} onClick={onClose} />
        <span id={titleId} className="morning-brief__sr-title">{intro ? t("brief.intro.title") : t("brief.title")}</span>
        {intro ? (
          <BriefIntro available={controller.available} providerName={providerName} onEnable={controller.enable} onLater={() => { controller.later(); onClose(); }} />
        ) : standup ? (
          <BriefStandupView brief={standup} controller={controller} icons={appIcons} />
        ) : (
          <BriefStandupStatus morning={controller.today}><Status controller={controller} /></BriefStandupStatus>
        )}
      </section>
    </div>
  );
}

