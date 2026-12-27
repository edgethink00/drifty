import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { useLocalization } from "../localization/LocalizationContext";
import { supplementalText } from "../localization/supplementalCopy";
import { RecentHistoryDeleteDialog, type RecentHistoryDeleteProps } from "./RecentHistoryDeleteDialog";
import { formatRecentHistoryPeriod } from "./recentHistoryWindow";

type Alert = { title: string; body: string; confirm?: string; destructive?: boolean };

/**
 * macOS confirmation for a tray deletion. It appears over whatever the user is
 * doing and leaves the Drifty window as it was. The in-app dialog takes over
 * when the system alert cannot be shown.
 */
export function RecentHistoryNativePrompt({ id, ...props }: RecentHistoryDeleteProps & { id: string }) {
  const { effectiveLanguage: language, t } = useLocalization();
  const [inApp, setInApp] = useState(false);
  const latest = useRef(props);
  latest.current = props;
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const copy = (en: string, ko: string, es: string) => language === "ko" ? ko : language === "es" ? es : supplementalText(language, en);
    const ask = ({ title, body, confirm, destructive = false }: Alert) => invoke<boolean>("recent_history_alert", {
      id, title, body, confirm: confirm ?? null, destructive,
      dismiss: t(confirm && destructive ? "settings.deleteHistory.cancel" : "settings.deleteHistory.close"),
    });
    const refuse = (body: string) => ask({ title: copy("Nothing was deleted", "아무것도 삭제하지 않았습니다", "No se eliminó nada"), body });
    const refuseHere = () => refuse(copy(
      "Exact deletion is unavailable for this sync setup.",
      "현재 동기화 상태에서는 이 시간대만 삭제할 수 없습니다.",
      "La eliminación exacta no está disponible con esta configuración de sincronización.",
    ));

    let answered = false;
    async function run() {
      const { window: period, scope, onConfirm, onRefresh } = latest.current;
      if (scope === "unavailable") return void await refuseHere();

      const hour = Date.parse(period.end) - Date.parse(period.start) === 60 * 60_000;
      // The macOS alert is narrow and would split the Korean verb across lines.
      const effect = copy(
        "Activity from {{period}} will be permanently deleted.",
        "{{period}}의 기록이\n영구 삭제됩니다.",
        "La actividad de {{period}} se eliminará de forma permanente.",
      ).replace("{{period}}", formatRecentHistoryPeriod(period, language))
        // A range past midnight carries both dates; keep each end on its own line.
        .replace(/^(\d+월 .+?) ~ (?=\d+월)/, "$1 ~\n");
      const elsewhere = copy(
        "It will also be deleted from your other devices after they sync.",
        "다른 기기에서도 동기화 후 삭제됩니다.",
        "También se eliminará de tus otros dispositivos cuando se sincronicen.",
      );
      const confirmed = await ask({
        title: hour
          ? copy("Delete the last hour?", "최근 1시간 기록을 삭제할까요?", "¿Eliminar la última hora?")
          : copy("Delete the last 10 minutes?", "최근 10분 기록을 삭제할까요?", "¿Eliminar los últimos 10 minutos?"),
        body: scope === "synced" ? `${effect}\n${elsewhere}` : effect,
        confirm: copy("Delete", "삭제", "Eliminar"),
        destructive: true,
      });
      answered = true;
      if (!confirmed) return;
      // The account can change while the alert is open. Never delete under a
      // different scope than the one the alert described.
      if (latest.current.scope !== scope) return void await refuseHere();

      let outcome;
      try {
        outcome = await onConfirm();
      } catch {
        // The write may have committed before losing its reply.
        return void await ask({
          title: copy("Deletion could not be confirmed", "삭제 결과를 확인하지 못했습니다", "No se pudo confirmar la eliminación"),
          body: copy("Check your history before trying again.", "다시 시도하기 전에 기록을 확인하세요.", "Revisa el historial antes de volver a intentarlo."),
        });
      }
      if (outcome === "unsupported") return void await refuseHere();
      if (outcome === "deviceUnsupported") return void await refuse(copy(
        "Update Drifty on your other computers and let them sync, then try again.",
        "다른 컴퓨터의 Drifty를 업데이트하고 동기화한 뒤 다시 시도하세요.",
        "Actualiza Drifty en tus otros ordenadores, deja que se sincronicen y vuelve a intentarlo.",
      ));
      for (;;) {
        try {
          return await onRefresh();
        } catch {
          const retry = await ask({ title: t("settings.deleteHistory.refreshFailed"), body: "", confirm: t("history.refreshView") });
          if (!retry) return;
        }
      }
    }

    run().then(() => latest.current.onClose(), () => {
      // Before the answer nothing has happened, so ask again inside the app.
      if (answered) return latest.current.onClose();
      void invoke("app_reveal_main_window").catch(() => undefined);
      setInApp(true);
    });
    // One tray selection is asked about once; a new one mounts a new prompt.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return inApp ? <RecentHistoryDeleteDialog {...props} /> : null;
}
