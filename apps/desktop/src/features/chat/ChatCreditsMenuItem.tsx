import { useLocalization } from "../localization/LocalizationContext";
import { CHAT_CREDITS_LOW_SHARE, chatCreditsShare } from "./chatCloudClient";
import { CHAT_COPY, chatLanguage } from "./chatCopy";
import { useChatCredits, type CloudInvoke } from "./ChatCreditsRow";
import "./ChatCreditsMenuItem.css";

function CreditsGaugeIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M4.2 17.4a8.6 8.6 0 1 1 15.6 0" />
      <path d="m12 13.6 3.6-3.8" />
    </svg>
  );
}

/**
 * The account menu's Drifty Cloud credits item: what is left of the period's
 * grant as a percentage, opening Settings › Account for the count and refill
 * date. It shows only for an account whose plan includes Cloud chat, and
 * brings its own separator so the group disappears with it.
 */
export function ChatCreditsMenuItem({ accountKey, expectCredits, onOpen, invoke }: {
  /** The signed-in account's id; keys the read shared with Settings › Account. */
  readonly accountKey: string;
  /** Whether the plan is known to carry credits, so the item holds its place during the first read. */
  readonly expectCredits: boolean;
  readonly onOpen: () => void;
  readonly invoke?: CloudInvoke;
}) {
  const { effectiveLanguage } = useLocalization();
  const copy = CHAT_COPY[chatLanguage(effectiveLanguage)];
  const state = useChatCredits(accountKey, invoke);
  const read = state.kind === "read" && state.read.available ? state.read : null;
  if (!read && !(state.kind === "loading" && expectCredits)) return null;

  const share = read ? chatCreditsShare(read.credits) : 1;
  // A partly used grant never rounds to 100% or 0%.
  const percentLeft = share > 0 && share < 1 ? Math.min(99, Math.max(1, Math.round(share * 100))) : share * 100;

  return (
    <>
      <button type="button" className="account-menu-item" onClick={onOpen} role="menuitem">
        <span className="account-menu-icon"><CreditsGaugeIcon /></span>
        <span>{copy.creditsAccountTitle}</span>
        <span className="account-menu-credits-value" data-low={read !== null && share < CHAT_CREDITS_LOW_SHARE}>
          {read ? copy.creditsMenuLeft(percentLeft) : null}
        </span>
      </button>
      <div className="account-menu-separator" role="separator" />
    </>
  );
}
