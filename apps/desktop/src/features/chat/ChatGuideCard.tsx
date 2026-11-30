import type { HostPlatform } from "../../lib/api/accessibilityClient";
import type { AutoCloseMode } from "../focus-session/focusSession";
import { useLocalization } from "../localization/LocalizationContext";
import { AutomaticCloseSettingsRow } from "../settings/AutomaticCloseSettingsRow";
import { SETTINGS_SEARCH_ENTRIES } from "../settings/settingsSearchCatalog";
import type { ChatLanguage } from "./chatCopy";
import type { ChatGuide } from "./chatOutcome";
import { CHAT_RECOVERY_COPY } from "./chatRecoveryCopy";

/** This device's Automatic close, read live by the app, with the same control Settings uses. */
export type ChatAutomaticClose = {
  readonly mode: AutoCloseMode;
  readonly phase: "focus" | "break" | null;
  readonly enabledNow: boolean;
  readonly quietHours: boolean;
  readonly trackingPaused: boolean;
  readonly onModeChange: (mode: AutoCloseMode) => void;
  readonly petEnabled?: boolean;
  readonly hostPlatform?: HostPlatform;
};

type CloseStatus = "active" | "noSession" | "onBreak" | "quietHours" | "paused";

function closeStatus(state: ChatAutomaticClose): CloseStatus | null {
  if (state.mode === "off") return null;
  if (state.trackingPaused) return "paused";
  if (state.quietHours) return "quietHours";
  if (state.enabledNow) return "active";
  if (state.phase === "break") return "onBreak";
  return state.mode === "session" ? "noSession" : null;
}

/**
 * The setting a product-help answer is about, shown under the answer the way
 * Settings shows it. The person can change it here; "View in Settings" lands on
 * the same row, and Export opens its dialog over the chat. Any other setting
 * shows its name and description with a button to that row.
 */
export function ChatGuideCard({ guide, lang, automaticClose, onOpenGuide }: {
  readonly guide: ChatGuide;
  readonly lang: ChatLanguage;
  readonly automaticClose?: ChatAutomaticClose;
  readonly onOpenGuide: (guide: ChatGuide) => void;
}) {
  const { t } = useLocalization();
  const copy = CHAT_RECOVERY_COPY[lang];
  if (guide.startsWith("setting:")) {
    const entry = SETTINGS_SEARCH_ENTRIES.find((candidate) => `setting:${candidate.id}` === guide);
    if (!entry) return null;
    return (
      <div className="chat-guide-card">
        <div className="settings-row chat-guide-card__row">
          <div>
            <div className="lbl">{t(entry.titleKey)}</div>
            {entry.descriptionKey ? <div className="desc">{t(entry.descriptionKey)}</div> : null}
          </div>
          <div className="ctrl">
            <button type="button" className="app-btn app-btn--secondary" onClick={() => onOpenGuide(guide)}>
              {copy.viewInSettings}
            </button>
          </div>
        </div>
      </div>
    );
  }
  if (guide === "export_records") {
    return (
      <div className="chat-guide-card">
        <div className="settings-row chat-guide-card__row">
          <div>
            <div className="lbl">{t("settings.privacy.exportTitle")}</div>
            <div className="desc">{t("settings.privacy.exportDescription")}</div>
          </div>
          <div className="ctrl">
            {/* WebKit does not focus a clicked button; focus it so closing the dialog returns here. */}
            <button type="button" className="app-btn app-btn--secondary" aria-haspopup="dialog"
              onClick={(event) => { event.currentTarget.focus({ preventScroll: true }); onOpenGuide(guide); }}>
              {t("settings.privacy.exportAction")}
            </button>
          </div>
        </div>
      </div>
    );
  }
  if (!automaticClose) {
    return <button type="button" className="settings-inline-link chat-answer__guide" onClick={() => onOpenGuide(guide)}>{copy.closeSettings}</button>;
  }
  const status = closeStatus(automaticClose);
  return (
    <div className="chat-guide-card">
      <AutomaticCloseSettingsRow
        className="chat-guide-card__row"
        mode={automaticClose.mode}
        onModeChange={automaticClose.onModeChange}
        petEnabled={automaticClose.petEnabled}
        hostPlatform={automaticClose.hostPlatform}
      >
        <div className="chat-guide-card__meta">
          {status ? (
            <p className="chat-guide-card__status" data-active={status === "active"}>
              <span className="chat-guide-card__dot" aria-hidden="true" />
              {copy[status]}
            </p>
          ) : null}
          <button type="button" className="settings-inline-link" onClick={() => onOpenGuide(guide)}>{copy.viewInSettings}</button>
        </div>
      </AutomaticCloseSettingsRow>
    </div>
  );
}
