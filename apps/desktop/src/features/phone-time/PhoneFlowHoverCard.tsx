import { useAnchoredHoverCard, type HoverCardAnchor } from "../../components/hoverCardAnchor";
import { useLocalization } from "../localization/LocalizationContext";
import { PHONE_TIME_DEVICE_NAME, type PhoneTimeBlock } from "./phoneFlowCells";
import { phoneTimeDurationLabel, phoneTimeRangeLabel } from "./phoneTimeFormat";

export type PhoneFlowHoverState = {
  readonly block: PhoneTimeBlock;
  readonly anchor: HoverCardAnchor;
};

/** Says what a hatched iPhone or iPad block is: approximate, and outside the Mac's totals. */
export function PhoneFlowHoverCard({ hover }: { readonly hover: PhoneFlowHoverState }) {
  const { effectiveLanguage, t } = useLocalization();
  const cardRef = useAnchoredHoverCard(hover.anchor);
  const device = PHONE_TIME_DEVICE_NAME[hover.block.device];
  const groupLabel = hover.block.label.trim() || t("dashboard.today.phoneTimeDefaultGroup");
  return (
    <div ref={cardRef} className="flow-hover-card phone-flow-hover-card" role="tooltip">
      <div className="phone-flow-hover-card__head">
        <span className="phone-flow-hover-card__swatch" aria-hidden="true" />
        <strong>{device}</strong>
        <span>{phoneTimeRangeLabel(hover.block, effectiveLanguage)}</span>
      </div>
      <div className="phone-flow-hover-card__metric">
        <span>{groupLabel}</span>
        <strong>{t("dashboard.today.phoneTimeAbout", { duration: phoneTimeDurationLabel(hover.block, effectiveLanguage) })}</strong>
      </div>
      <p>{t("dashboard.today.phoneTimeNote", { device })}</p>
    </div>
  );
}
