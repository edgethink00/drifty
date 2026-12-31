import { useEffect, useId, useRef, useState, type AnimationEvent, type KeyboardEvent, type ReactNode } from "react";
import { FloatingNoticePortal } from "./FloatingNoticePortal";
import type { FloatingNotice } from "./useFloatingNotice";
import "./NoticeCard.css";

export type NoticeTone = "ok" | "warn" | "info" | "soft";
export type NoticeIconName = "check" | "warn" | "info" | "spark" | "trash" | "hidden" | "text" | "mail";
export type NoticeCardPhase = "entering" | "settled" | "leaving";

const ICON_PATHS: Record<NoticeIconName, ReactNode> = {
  check: <><circle cx="12" cy="12" r="10" /><path d="m9 12 2 2 4-4" /></>,
  info: <><circle cx="12" cy="12" r="10" /><path d="M12 16v-4" /><path d="M12 8h.01" /></>,
  spark: <><path d="M9.94 14.06A2 2 0 0 0 8.5 12.62L2.37 11.04a.5.5 0 0 1 0-.96L8.5 8.5A2 2 0 0 0 9.94 7.06l1.58-6.13a.5.5 0 0 1 .96 0l1.58 6.13a2 2 0 0 0 1.44 1.44l6.13 1.58a.5.5 0 0 1 0 .96L15.5 12.62a2 2 0 0 0-1.44 1.44l-1.58 6.13a.5.5 0 0 1-.96 0z" /></>,
  warn: <><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" /><path d="M12 9v4" /><path d="M12 17h.01" /></>,
  trash: <><path d="M3 6h18" /><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" /><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" /></>,
  hidden: <><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" /><path d="M6.61 6.61A13.53 13.53 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" /><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" /><path d="m2 2 20 20" /></>,
  text: <><path d="M3 7V5a2 2 0 0 1 2-2h2" /><path d="M17 3h2a2 2 0 0 1 2 2v2" /><path d="M21 17v2a2 2 0 0 1-2 2h-2" /><path d="M7 21H5a2 2 0 0 1-2-2v-2" /><path d="M7 8h8" /><path d="M7 12h10" /><path d="M7 16h6" /></>,
  mail: <><rect x="2" y="4" width="20" height="16" rx="2" /><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" /></>,
};

function NoticeIcon({ name }: { readonly name: NoticeIconName }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{ICON_PATHS[name]}</svg>;
}

type NoticeCardProps = {
  readonly tone: NoticeTone;
  readonly icon: NoticeIconName;
  /** Stands in for the icon when the notice is about a person: their face. */
  readonly leading?: ReactNode;
  readonly title: string;
  /** Accessible name when it should say more than the title. */
  readonly ariaLabel?: string;
  readonly detail?: ReactNode;
  /** Notice buttons (NoticeAction). */
  readonly children?: ReactNode;
  readonly role?: "status" | "alert";
  readonly className?: string;
  /** Long-lived notices sit behind short ones; a higher rank sits nearer the front. */
  readonly persistentRank?: number;
  /** A short notice: its lifecycle drives entrance, leave, pause and the countdown line. */
  readonly floating?: FloatingNotice;
  /** Screen-reader name of the countdown, e.g. "Closes in 5 seconds". */
  readonly timerLabel?: string;
  /** A long-lived notice may drive its own entrance and leave; without it the card plays its entrance once. */
  readonly phase?: NoticeCardPhase;
  readonly onAnimationEnd?: (event: AnimationEvent<HTMLElement>) => void;
  /** Notices that cannot be dismissed fold to their head instead. */
  readonly fold?: {
    readonly folded: boolean;
    readonly onToggle: () => void;
    readonly expandLabel: string;
    readonly collapseLabel: string;
  };
};

/**
 * The app notice in the bottom-right stack: icon, title, detail and notice
 * buttons, without a close button. A short notice leaves on its own after its
 * countdown (a line along the bottom edge that pauses under the pointer or
 * focus) or with Escape; one that cannot be dismissed folds to its head.
 */
export function NoticeCard({
  tone, icon, leading, title, ariaLabel, detail, children, role = "status", className, persistentRank,
  floating, timerLabel, phase, onAnimationEnd, fold,
}: NoticeCardProps) {
  const bodyId = useId();
  const bodyRef = useRef<HTMLDivElement>(null);
  const folded = fold?.folded ?? false;
  // React's DOM types have no inert prop; a folded body keeps its buttons out of reach.
  useEffect(() => { if (bodyRef.current) bodyRef.current.inert = folded; }, [folded]);
  const [entered, setEntered] = useState(false);
  const resolvedPhase: NoticeCardPhase = floating
    ? floating.isLeaving ? "leaving" : floating.hasEntered ? "settled" : "entering"
    : phase ?? (entered ? "settled" : "entering");
  const classes = [
    "notice-card",
    "is-" + resolvedPhase,
    floating?.isTimerPaused ? "is-paused" : "",
    fold ? "notice-card--foldable" : "",
    detail || children ? "" : "notice-card--title-only",
    folded ? "is-folded" : "",
    className ?? "",
  ].filter(Boolean).join(" ");
  if (typeof document === "undefined") return null;
  const handlers = floating?.handlers;
  return (
    <FloatingNoticePortal>
      <section
        ref={floating?.rootRef}
        className={classes}
        role={role}
        aria-atomic="true"
        aria-label={ariaLabel ?? title}
        data-notice-tone={tone}
        data-notice-lane={persistentRank === undefined ? undefined : "persistent"}
        data-notice-rank={persistentRank}
        {...handlers}
        onAnimationEnd={(event) => {
          handlers?.onAnimationEnd(event);
          onAnimationEnd?.(event);
          if (event.target === event.currentTarget && (event.animationName === "floating-notice-enter" || event.animationName === "notice-stack-arrive")) setEntered(true);
        }}
        onKeyDown={floating ? (event: KeyboardEvent<HTMLElement>) => {
          if (event.key !== "Escape") return;
          event.stopPropagation();
          floating.requestLeave();
        } : undefined}
      >
        <div className="notice-card__head" onClick={fold?.onToggle}>
          {leading ?? <span className="notice-card__icon"><NoticeIcon name={icon} /></span>}
          <strong className="notice-card__title">{title}</strong>
        </div>
        {fold ? (
          <button
            type="button"
            className="notice-card__fold"
            aria-controls={bodyId}
            aria-expanded={!folded}
            aria-label={folded ? fold.expandLabel : fold.collapseLabel}
            onClick={fold.onToggle}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="m6 9 6 6 6-6" /></svg>
          </button>
        ) : null}
        {detail || children ? (
          <div ref={bodyRef} id={bodyId} className="notice-card__body">
            <div className="notice-card__body-inner">
              {detail ? <p className="notice-card__detail">{detail}</p> : null}
              {children ? <div className="notice-card__actions">{children}</div> : null}
            </div>
          </div>
        ) : null}
        {floating ? (
          <>
            <i className="notice-card__timer" aria-hidden="true" style={{ animationDuration: floating.durationMs + "ms" }} />
            {timerLabel ? <span className="sr-only" role="timer" aria-label={timerLabel} /> : null}
          </>
        ) : null}
      </section>
    </FloatingNoticePortal>
  );
}

/** A notice button. Fill only the main one, and only when there is a choice. */
export function NoticeAction({ primary = false, icon, disabled, onClick, children }: {
  readonly primary?: boolean;
  readonly icon?: "undo";
  readonly disabled?: boolean;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <button type="button" className={primary ? "notice-card__action notice-card__action--primary" : "notice-card__action"} disabled={disabled} onClick={onClick}>
      {icon === "undo" ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></svg>
      ) : null}
      {children}
    </button>
  );
}
