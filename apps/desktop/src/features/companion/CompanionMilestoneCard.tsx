import type { CSSProperties, DOMAttributes } from "react";
import type { CompanionMilestoneChoice, CompanionPillMilestoneEvent } from "./CompanionPillMoment";
import { PillCardIcon, PillDismissIcon, PillOpenArrowIcon } from "./CompanionPillIcons";
import { useLocalization } from "../localization/LocalizationContext";
import "./companionMilestoneCard.css";

/**
 * The Companion's result and session cards. They share the decision cards'
 * format: a title, one line, and the actions under it (owner review
 * 2026-12-28). A small mark in front of the words is the only decoration. The
 * close button's ring counts down.
 *
 * Each kind has one native size (companionPillLayout.ts, watcher.rs):
 * "breakCard" with an action, "noteCard" with words only.
 */
export function milestoneCardState(event: CompanionPillMilestoneEvent): "milestone" | "breakCard" | "noteCard" {
  if (event.frame !== "card") return "milestone";
  return event.choices?.length || event.destination ? "breakCard" : "noteCard";
}

export type MilestoneCardDestination = { readonly label: string; readonly ariaLabel: string; readonly onOpen: () => void };

export function CompanionMilestoneCardView({
  event,
  isActive,
  autoDismissState,
  autoDismissStyle,
  onDismiss,
  onChoose,
  holdHandlers,
  destination = null,
}: {
  readonly event: CompanionPillMilestoneEvent;
  readonly isActive: boolean;
  readonly autoDismissState: "running" | "paused" | undefined;
  readonly autoDismissStyle: CSSProperties;
  readonly onDismiss: () => void;
  readonly onChoose?: (choice: CompanionMilestoneChoice) => void;
  /** Pointer and keyboard focus pause the countdown, as on every other card. */
  readonly holdHandlers?: DOMAttributes<HTMLElement>;
  /** Where the card leads, as the end's "오늘 보기". It follows any choices. */
  readonly destination?: MilestoneCardDestination | null;
}) {
  const { t } = useLocalization();
  const progress = event.progress;
  const choices = event.choices && onChoose ? event.choices : [];
  return (
    <div
      className={"view view--mcard mcard" + (isActive ? " is-active" : "")}
      data-view="mcard"
      data-card={milestoneCardState(event)}
      data-auto={autoDismissState}
      aria-hidden={!isActive}
      style={autoDismissStyle}
      {...holdHandlers}
    >
      <button className="mcard__close" type="button" title={t("companion.card.dismiss")} onClick={onDismiss}><PillDismissIcon /></button>
      <div className="mcard__body">
        <div className="mcard__head">
          {event.icon ? <span className="mcard__icon" data-icon={event.icon} aria-hidden="true"><PillCardIcon name={event.icon} /></span> : null}
          <div className="mcard__text">
            <strong className="mcard__title">{event.title}</strong>
            <span className="mcard__sub">
              {progress ? (
                <span className="mcard__dots" aria-hidden="true">
                  {Array.from({ length: progress.total }, (_unused, index) => <i key={index} data-on={index < progress.done || undefined} />)}
                </span>
              ) : null}
              <span className="mcard__line">{event.subtitle}</span>
            </span>
          </div>
        </div>
        {choices.length > 0 || destination ? (
          <div className="mcard__actions">
            {choices.map((choice) => (
              <button key={choice.id} type="button" className="mcard__button mcard__button--quiet" onClick={() => onChoose?.(choice.id)}>{choice.label}</button>
            ))}
            {destination ? (
              <button type="button" className="mcard__button" aria-label={destination.ariaLabel} onClick={destination.onOpen}>
                <span>{destination.label}</span>
                <PillOpenArrowIcon />
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
