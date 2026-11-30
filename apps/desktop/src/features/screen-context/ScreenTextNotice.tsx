import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { NoticeAction, NoticeCard } from "../../components/NoticeCard";
import { useFloatingNotice } from "../../components/useFloatingNotice";
import { useLocalization } from "../localization/LocalizationContext";
import type { ScreenContextClient } from "./screenContextClient";
import { decodeScreenStatus } from "./screenContextWire";
import { markScreenTextNoticed, screenTextNoticed } from "./screenTextUse";

const SCREEN_TEXT_NOTICE_MS = 8_000;

/**
 * Someone whose screen recording was already on before screen text joined classification
 * hears it once. Showing the notice is what starts the use; with recording off nothing is
 * shown, because turning recording on later says it in its own description.
 */
export function useScreenTextNotice(client: ScreenContextClient, enabled: boolean): { readonly visible: boolean; readonly dismiss: () => void } {
  const snapshot = useSyncExternalStore(client.subscribe, client.getSnapshot);
  const [visible, setVisible] = useState(false);
  const checked = useRef(false);
  useEffect(() => {
    if (!enabled || checked.current || !client.isDesktop() || snapshot.connection !== "ready" || screenTextNoticed()) return;
    checked.current = true;
    void client.consume("screen_context_get_status", {}, decodeScreenStatus, (value) => {
      if (!value.helperInstalled || !value.preferences.enabled || screenTextNoticed()) return;
      markScreenTextNoticed();
      setVisible(true);
    }).catch(() => { checked.current = false; });
  }, [client, enabled, snapshot.connection, snapshot.generation]);
  return { visible, dismiss: () => setVisible(false) };
}

export function ScreenTextNotice({ onDismiss, onManage }: { readonly onDismiss: () => void; readonly onManage: () => void }) {
  const { t } = useLocalization();
  const notice = useFloatingNotice(onDismiss, SCREEN_TEXT_NOTICE_MS);
  return (
    <NoticeCard
      tone="info"
      icon="text"
      title={t("screenRecording.textUse.notice")}
      ariaLabel={t("screenRecording.textUse.aria")}
      floating={notice}
      timerLabel={t("settings.deleteHistory.noticeTimer")}
    >
      <NoticeAction
        onClick={() => {
          onManage();
          notice.requestLeave();
        }}
      >
        {t("screenRecording.textUse.manage")}
      </NoticeAction>
    </NoticeCard>
  );
}
