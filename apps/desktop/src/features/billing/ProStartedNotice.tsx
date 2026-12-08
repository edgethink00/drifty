import { useFloatingNotice } from "../../components/useFloatingNotice";
import { NoticeCard } from "../../components/NoticeCard";
import { useLocalization } from "../localization/LocalizationContext";
import { localizedProLookLabel } from "../pro-looks/proLookCatalog";
import type { ProLook } from "../pro-looks/proLooks";

type ProStartedNoticeProps = {
  readonly onDismiss: () => void;
  /** A Pro look the purchase was made for; the detail then says it was applied. */
  readonly look?: ProLook | null;
};

/**
 * Confirms a Pro purchase made from the app, as a five-second app notice,
 * like the trial-start one, paused on hover or focus. One line for
 * everyone; a Local AI user was told before paying that the route would switch.
 * A purchase started from a locked Pro look names that look instead, since it
 * is already in the Dock or on the desktop pet by the time this shows.
 */
export function ProStartedNotice({ onDismiss, look = null }: ProStartedNoticeProps) {
  const { t } = useLocalization();
  const notice = useFloatingNotice(onDismiss);
  return (
    <NoticeCard
      tone="info"
      icon="spark"
      title={t("billing.proStarted.title")}
      ariaLabel={t("billing.proStarted.aria")}
      detail={look
        ? t(look.kind === "icon" ? "billing.proStarted.lookIconDetail"
          : look.kind === "accent" ? "billing.proStarted.lookAccentDetail"
            : look.kind === "accessory" ? "billing.proStarted.lookAccessoryDetail"
              : "billing.proStarted.lookCoatDetail", { name: localizedProLookLabel(look, t) })
        : t("billing.proStarted.detail")}
      floating={notice}
      timerLabel={t("billing.proStarted.timerAria")}
    />
  );
}
