import { useEffect, useRef, useState } from "react";
import { ExternalLinkIcon } from "../../components/ExternalLinkIcon";
import { formatLocalizedTimeLabel } from "../../lib/formatting";
import { useLocalization } from "../localization/LocalizationContext";
import type { NativeNotificationAuthorization } from "../../lib/api/nativeNotificationClient";
import type { MissedDayReview } from "./notificationReach";
import { notificationReachCopy } from "./notificationReachCopy";
import { NotificationBannerMock } from "./NotificationBannerMock";
import "../github-star/GitHubStarCard.css";
import "./notificationReach.css";

/** How long "Notifications are on" stays before the card leaves. */
const DONE_MS = 2_400;

function localDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate());
}

/**
 * Option D: the evening review macOS refused to show, in the main window's lower-right corner (the
 * GitHub star card's place), once. It gives the person the summary they missed and the one way to get
 * the next one: macOS no longer asks after a refusal, so the button opens System Settings › Notifications.
 * The card watches the permission and says so when notifications come on.
 */
export function MissedReviewCard({ review, authorization, reviewTimeLabel, onTurnOn, onDismiss, onClose, now = new Date() }: {
  readonly review: MissedDayReview;
  readonly authorization: NativeNotificationAuthorization | null;
  /** "저녁 8시" / "8 PM". */
  readonly reviewTimeLabel: string;
  readonly onTurnOn: () => void;
  /** "No thanks": the card does not come back. */
  readonly onDismiss: () => void;
  /** After notifications came on. */
  readonly onClose: () => void;
  readonly now?: Date;
}) {
  const { effectiveLanguage } = useLocalization();
  const copy = notificationReachCopy(effectiveLanguage);
  const [phase, setPhase] = useState<"idle" | "waiting" | "on">("idle");
  const askedRef = useRef(false);
  useEffect(() => {
    if (askedRef.current && authorization === "authorized") setPhase("on");
  }, [authorization]);
  useEffect(() => {
    if (phase !== "on") return undefined;
    const timer = window.setTimeout(onClose, DONE_MS);
    return () => window.clearTimeout(timer);
  }, [onClose, phase]);

  const missedAt = new Date(review.missedAt);
  const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1);
  const time = formatLocalizedTimeLabel(missedAt, effectiveLanguage);
  const when = review.day === localDay(now) ? copy.missedToday(time) : review.day === localDay(yesterday) ? copy.missedYesterday(time) : review.day;
  const turnOn = () => { askedRef.current = true; setPhase("waiting"); onTurnOn(); };

  return (
    <section className="github-star reach-missed" data-placement="corner" data-phase={phase} aria-label={copy.cardLabel}>
      {phase === "on" ? (
        <div className="github-star__copy" role="status">
          <strong className="github-star__title reach-missed__on"><BellIcon on />{copy.missedOn}</strong>
          <span className="github-star__body">{copy.missedOnBody(reviewTimeLabel)}</span>
        </div>
      ) : (
        <>
          <div className="github-star__copy">
            <span className="reach-missed__label"><BellIcon on={false} />{copy.missedLabel(when)}</span>
            {/* The notification itself, quoted as macOS would have shown it: its "today" is that evening. */}
            <NotificationBannerMock className="reach-missed__banner" title={review.title} body={review.body} time={time} />
            <span className="reach-missed__sr">{review.title} {review.body}</span>
            <span className="reach-missed__note" role={phase === "waiting" ? "status" : undefined}>{phase === "waiting" ? copy.missedWaiting : copy.missedNote}</span>
          </div>
          <div className="github-star__actions">
            <button type="button" className="github-star__action" onClick={turnOn}>
              <span>{phase === "waiting" ? copy.reopen : copy.turnOn}</span>
              <ExternalLinkIcon className="github-star__external" />
            </button>
            <button type="button" className="github-star__later" onClick={onDismiss}>{copy.dismiss}</button>
          </div>
        </>
      )}
    </section>
  );
}

function BellIcon({ on }: { readonly on: boolean }) {
  return (
    <svg className="reach-missed__bell" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M12 6.5a4 4 0 0 0-8 0c0 4.5-1.8 4.5-1.8 5.5h11.6c0-1-1.8-1-1.8-5.5M6.7 14h2.6" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
      {on ? null : <path d="M2.5 2.5 13.5 13.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />}
    </svg>
  );
}
