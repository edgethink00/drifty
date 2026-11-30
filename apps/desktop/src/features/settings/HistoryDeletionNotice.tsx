import type { DeleteHistoryRangeResult } from "@drifty/domain";
import { NoticeCard } from "../../components/NoticeCard";
import { useFloatingNotice } from "../../components/useFloatingNotice";
import { useLocalization } from "../localization/LocalizationContext";
import { summarizeHistoryDeletion } from "./historyDeletionSummary";

type HistoryDeletionNoticeProps = {
  readonly result: DeleteHistoryRangeResult;
  readonly onDismiss: () => void;
};

export function HistoryDeletionNotice({ result, onDismiss }: HistoryDeletionNoticeProps) {
  const { effectiveLanguage, t } = useLocalization();
  const notice = useFloatingNotice(onDismiss);
  return (
    <NoticeCard
      tone="ok"
      icon="check"
      title={t("settings.deleteHistory.completedTitle")}
      detail={summarizeHistoryDeletion(result, effectiveLanguage, t)}
      floating={notice}
      timerLabel={t("settings.deleteHistory.noticeTimer")}
    />
  );
}
