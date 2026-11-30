import { NoticeCard } from "../../components/NoticeCard";
import { useFloatingNotice } from "../../components/useFloatingNotice";
import { useLocalization } from "../localization/LocalizationContext";
import type { AiClassificationRunNoticeModel } from "./aiClassificationRunNoticeModel";

/** The result of a manual AI classification command, as a five-second app notice. */
export function AiClassificationRunNotice({ notice, onDismiss }: { readonly notice: AiClassificationRunNoticeModel; readonly onDismiss: () => void }) {
  const { t } = useLocalization();
  const floating = useFloatingNotice(onDismiss);
  return (
    <NoticeCard
      tone={notice.tone}
      icon={notice.tone === "warn" ? "warn" : notice.tone === "ok" ? "check" : "info"}
      role={notice.role}
      title={notice.title}
      detail={notice.detail}
      floating={floating}
      timerLabel={t("settings.deleteHistory.noticeTimer")}
    />
  );
}
