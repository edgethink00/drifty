import { createPortal } from "react-dom";
import { LEGEND_HOVER_VARIANTS, setLegendHoverReview, type LegendHoverReview, type LegendHoverVariant } from "./legendHoverReview";

/* REVIEW ONLY (owner review 2026-12-19): the switch between the legend hover
   behaviours under comparison. It does not ship. */
const NAMES: Record<LegendHoverVariant, string> = {
  reset: "지금",
  sticky: "마지막 점 유지",
  nearest: "가까운 점",
  group: "사이는 그룹",
  tiers: "2단계",
};

export function LegendHoverReviewBar({ review }: { readonly review: LegendHoverReview }) {
  return createPortal(
    <div className="legend-hover-review" data-legend-review-bar>
      <div className="seg">
        {LEGEND_HOVER_VARIANTS.map((variant, index) => (
          <button
            key={variant}
            type="button"
            className={variant === review.variant ? "on" : undefined}
            aria-pressed={variant === review.variant}
            data-variant={variant}
            onClick={() => setLegendHoverReview({ variant })}
          >
            <kbd>{index + 1}</kbd>{NAMES[variant]}
          </button>
        ))}
      </div>
      <div className="seg">
        <button type="button" className={review.marks ? "on" : undefined} aria-pressed={review.marks} data-marks onClick={() => setLegendHoverReview({ marks: !review.marks })}>
          <kbd>0</kbd>범례에도 표시
        </button>
      </div>
    </div>,
    document.body,
  );
}
