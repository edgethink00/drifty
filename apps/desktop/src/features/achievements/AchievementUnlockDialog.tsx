import { useId, useState } from "react";
import { ModalCloseButton } from "../../components/ModalCloseButton";
import { useModalDismiss } from "../../lib/useModalDismiss";
import { useOverlayDismiss } from "../../lib/useOverlayDismiss";
import { useLocalization } from "../localization/LocalizationContext";
import { orderNewAchievements } from "./achievementAnnouncement";
import { c15Layout } from "./layouts/c15";
import type { AchievementItem } from "./useAchievements";
import type { AppStepArrival } from "./appMilestones";

export { orderNewAchievements };

export type AchievementUnlockDialogProps = {
  /** Achievements not shown before, most notable first. */
  readonly items: readonly AchievementItem[];
  /** Apps' new steps of focus on the same card. */
  readonly apps?: readonly AppStepArrival[];
  /** The first look-back found these together. */
  readonly firstLook: boolean;
  /** Every achievement, so a single new one can point at the next step up. */
  readonly allItems?: readonly AchievementItem[];
  /** The logical day today, so yesterday's achievement says so. */
  readonly today?: string;
  /** Open the day the leading achievement was earned. */
  readonly onOpenDay?: (day: string) => void;
  /** The leading achievement's share image was copied, saved or posted. */
  readonly onShared?: () => void;
  readonly onClose: () => void;
  readonly onView: () => void;
};

/** Opens with the app when achievements arrived since it was last shown. */
export function AchievementUnlockDialog({ items, apps = [], firstLook, allItems, today, onOpenDay, onShared, onClose, onView }: AchievementUnlockDialogProps) {
  const { effectiveLanguage, t } = useLocalization();
  const titleId = useId();
  // Sharing turns the card into the share dialog; its × closes both, as the day share does.
  const [sharing, setSharing] = useState<AchievementItem | null>(null);
  useModalDismiss(onClose);
  const overlayDismiss = useOverlayDismiss(onClose);
  const { Card, Share, dialogVariant } = c15Layout;
  const ordered = orderNewAchievements(items);
  const lead = ordered[0];
  const total = ordered.length + apps.length;
  if (total === 0) return null;
  const showFirstLook = firstLook && total > 1;
  const others = ordered.slice(1);

  if (sharing) {
    // Every achievement on the card can be shared from here; apps' steps never are.
    const shareable = showFirstLook ? [sharing] : ordered;
    return (
      <div className="auth-modal__overlay" {...overlayDismiss}>
        <Share items={shareable} initial={Math.max(0, shareable.indexOf(sharing))} onClose={onClose} onShared={onShared} />
      </div>
    );
  }

  return (
    <div className="auth-modal__overlay" {...overlayDismiss}>
      <section
        className="auth-modal modal-shell achievement-unlock"
        data-modal-variant={dialogVariant ?? "compact"}
        data-layout="c15"
        data-kind={showFirstLook ? "first-look" : total > 1 ? "several" : "single"}
        lang={effectiveLanguage}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <ModalCloseButton label={t("achievements.dialog.close")} onClick={onClose} />
        <Card ordered={ordered} lead={lead} others={others} apps={apps} showFirstLook={showFirstLook} titleId={titleId} allItems={allItems} today={today} onOpenDay={onOpenDay} onShared={onShared} onShare={setSharing} onClose={onClose} onView={onView} />
      </section>
    </div>
  );
}
