import { Fragment, type CSSProperties, type DOMAttributes } from "react";
import type { CompanionMilestoneChoice, CompanionPillMilestoneEvent } from "./CompanionPillMoment";
import { PillDismissIcon, PillOpenArrowIcon } from "./CompanionPillIcons";
import { CompanionMomentArtView, companionArtTone } from "./CompanionMomentArtView";
import { useLocalization } from "../localization/LocalizationContext";
import "./companionMilestoneCard.css";

/**
 * The Companion's result and session cards (owner review 2026-12-27). A card
 * with art puts its words and one action beside a picture of what happened: a
 * pomodoro's start, today's 3, 5 and 8 hours, a finished session, a record, a
 * place in the top 10%. A weekly first place stands its art above the words.
 * A pomodoro's break and next round stay small, words only.
 *
 * Each kind has one native size (companionPillLayout.ts, watcher.rs):
 * "artCard" beside art, "milestoneCard" below art, "breakCard" with an action
 * and no art, "noteCard" with neither. The close button's ring counts down.
 */
export function milestoneCardState(event: CompanionPillMilestoneEvent): "milestone" | "milestoneCard" | "artCard" | "breakCard" | "noteCard" {
  if (event.frame !== "card") return "milestone";
  if (event.art) return event.art.kind === "first" ? "milestoneCard" : "artCard";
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
  const figures = event.subtitle.split(" · ").map((figure, index, all) => index < all.length - 1 ? `${figure} ·` : figure);
  const choices = event.choices && onChoose ? event.choices : [];
  return (
    <div
      className={"view view--mcard mcard" + (isActive ? " is-active" : "")}
      data-view="mcard"
      data-tone={event.tone ?? (event.art ? companionArtTone(event.art) : undefined)}
      data-card={milestoneCardState(event)}
      data-auto={autoDismissState}
      aria-hidden={!isActive}
      style={autoDismissStyle}
      {...holdHandlers}
    >
      <button className="mcard__close" type="button" title={t("companion.card.dismiss")} onClick={onDismiss}><PillDismissIcon /></button>
      {event.art ? <CompanionMomentArtView art={event.art} /> : null}
      <div className="mcard__body">
        <div className="mcard__text">
          <strong className="mcard__title">{event.title}</strong>
          <span className="mcard__sub">
            {progress ? (
              <span className="mcard__dots" aria-hidden="true">
                {Array.from({ length: progress.total }, (_unused, index) => <i key={index} data-on={index < progress.done || undefined} />)}
              </span>
            ) : null}
            <span className="mcard__line">{figures.map((figure, index) => <Fragment key={index}>{index > 0 ? " " : null}<span>{figure}</span></Fragment>)}</span>
          </span>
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
