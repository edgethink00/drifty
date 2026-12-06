import driftyIcon from "../../assets/drifty-icon.png";
import "./notificationReach.css";

/** A clock time with its half of the day ("오후 2:02", "2:02 PM") stays on one line. */
const CLOCK = /((?:오전|오후|저녁)\s?\d{1,2}:\d{2}|\d{1,2}:\d{2}\s?(?:AM|PM))/;
function keepClocksTogether(text: string) {
  return text.split(CLOCK).map((part, index) => (index % 2 === 1 ? <span key={index} className="reach-banner__clock">{part}</span> : part));
}

/**
 * A drawing of a macOS notification banner, for showing what Drifty will send before it asks.
 * Decorative: the copy beside it says the same thing.
 */
export function NotificationBannerMock({ title, body, time, dimmed = false, className = "" }: {
  readonly title: string;
  readonly body: string;
  readonly time: string;
  readonly dimmed?: boolean;
  readonly className?: string;
}) {
  return (
    <div className={"reach-banner " + className} data-dimmed={dimmed || undefined} aria-hidden="true">
      <img className="reach-banner__icon" src={driftyIcon} alt="" width={32} height={32} />
      <div className="reach-banner__copy">
        <span className="reach-banner__head"><strong>{title}</strong><span className="reach-banner__time">{time}</span></span>
        <span className="reach-banner__body">{keepClocksTogether(body)}</span>
      </div>
    </div>
  );
}
