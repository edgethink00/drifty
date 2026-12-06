import { useEffect } from "react";
import { createPortal } from "react-dom";
import driftyIcon from "../../assets/drifty-icon.png";
import { useLocalization } from "../localization/LocalizationContext";
import { notificationReachCopy } from "./notificationReachCopy";
import { openPreviewPermissionPrompt, usePreviewPermissionPrompt } from "./notificationReach";
import "./notificationReach.css";

/**
 * Development review only: a stand-in for the window macOS shows the first time an app asks to send
 * notifications, so the browser preview can walk each option to its end. The real app never renders it.
 */
export function NotificationPermissionPreviewAlert() {
  const { effectiveLanguage } = useLocalization();
  const copy = notificationReachCopy(effectiveLanguage);
  const { open, answer } = usePreviewPermissionPrompt();
  useEffect(() => {
    const host = window as Window & { __driftyPreviewNotificationPrompt?: () => Promise<unknown> };
    host.__driftyPreviewNotificationPrompt = openPreviewPermissionPrompt;
    return () => { delete host.__driftyPreviewNotificationPrompt; };
  }, []);
  if (!open) return null;
  return createPortal(
    <div className="reach-prompt-layer">
      <span className="reach-prompt__tag">{copy.previewTag}</span>
      <div className="reach-prompt" role="alertdialog" aria-label={copy.promptTitle}>
        <img className="reach-banner__icon" src={driftyIcon} alt="" width={32} height={32} />
        <div className="reach-prompt__copy">
          <strong>{copy.promptTitle}</strong>
          <span>{copy.promptBody}</span>
        </div>
        <div className="reach-prompt__actions">
          <button type="button" onClick={() => answer(true)}>{copy.promptAllow}</button>
          <button type="button" onClick={() => answer(false)}>{copy.promptDeny}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
