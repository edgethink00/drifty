import { CloseGlyph } from "./CloseGlyph";

type ModalCloseButtonProps = {
  /** Accessible label, e.g. "Close", "Close profile editor". */
  readonly label: string;
  readonly onClick: () => void;
  /** Prevent dismissal while the owning modal is completing an atomic action. */
  readonly disabled?: boolean;
  /** Extra class names appended after the shared `modal-x` chrome class. */
  readonly className?: string;
};

/**
 * The shared circular top-right close button used by every app modal.
 * Styling and placement live in `styles/modal-chrome.css` (`.modal-x`): inside a
 * `.modal-shell` the control is anchored to the header's first line and its mark
 * ends on the content inset, so it lines up with the title beside it and with
 * the right edge of the fields below it.
 */
export function ModalCloseButton({
  label,
  onClick,
  disabled = false,
  className,
}: ModalCloseButtonProps): JSX.Element {
  return (
    <button
      type="button"
      className={className ? `modal-x ${className}` : "modal-x"}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      <CloseGlyph />
    </button>
  );
}
