/**
 * The one close mark for dialogs, popovers, panels and notices. Its ink is 9px
 * wide in an 18px box, so every close control reads at the same size whatever
 * its hit area. Small "remove this item" marks on chips keep their own glyph.
 */
export function CloseGlyph(): JSX.Element {
  return (
    <svg
      className="close-glyph"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.1}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}
