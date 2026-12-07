export type PreviewDeviceKind = "laptop" | "desktop" | "phone";

/** Dev-server preview: the device column heads' icons, also the small mark on a card when one lane holds several computers. The shape says laptop or desktop, not which computer. */
export function PreviewDeviceGlyph({ kind, className = "your-day-device-glyph" }: { readonly kind: PreviewDeviceKind; readonly className?: string }) {
  if (kind === "laptop") {
    return <svg className={className} viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="3" width="12" height="8" rx="1.2" fill="none" stroke="currentColor" strokeWidth="1.3" /><path d="M1 13h14" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /></svg>;
  }
  if (kind === "desktop") {
    return <svg className={className} viewBox="0 0 16 16" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="8.5" rx="1.2" fill="none" stroke="currentColor" strokeWidth="1.3" /><path d="M8 11v2.5M5 13.5h6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /></svg>;
  }
  return <svg className={className} viewBox="0 0 16 16" aria-hidden="true"><rect x="4.5" y="1.5" width="7" height="13" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.3" /><path d="M7 12.4h2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /></svg>;
}
