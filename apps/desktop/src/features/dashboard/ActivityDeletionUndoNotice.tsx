import { NoticeAction, NoticeCard } from "../../components/NoticeCard";
import { useFloatingNotice } from "../../components/useFloatingNotice";
import { useLocalization } from "../localization/LocalizationContext";
import type { PendingActivityDeletionEntry } from "./pendingActivityDeletion";

type ActivityDeletionUndoNoticeProps = {
  readonly entry: PendingActivityDeletionEntry;
  readonly onUndo: (id: number) => void;
  /** The notice has left: commit the deletion unless it was undone. */
  readonly onClosed: (id: number) => void;
};

/**
 * The app notice with Undo for the "Delete, then Undo" candidate. Its
 * five-second window pauses under the pointer or keyboard focus.
 */
export function ActivityDeletionUndoNotice({ entry, onUndo, onClosed }: ActivityDeletionUndoNoticeProps) {
  const { t } = useLocalization();
  const { id } = entry;
  const count = entry.ids.length;
  const undone = entry.phase === "undone";
  const notice = useFloatingNotice(() => onClosed(id));
  const title = count > 1
    ? t("dashboard.activityDetail.deletedMany", { count })
    : t("dashboard.activityDetail.deletedOne");
  return (
    <NoticeCard
      tone="soft"
      icon="trash"
      title={title}
      detail={t("dashboard.activityDetail.deletedDetail")}
      floating={notice}
      timerLabel={t("settings.deleteHistory.noticeTimer")}
    >
      <NoticeAction
        icon="undo"
        disabled={undone}
        onClick={() => {
          onUndo(id);
          notice.requestLeave();
        }}
      >
        {t("dashboard.week.inspector.undo")}
      </NoticeAction>
    </NoticeCard>
  );
}
