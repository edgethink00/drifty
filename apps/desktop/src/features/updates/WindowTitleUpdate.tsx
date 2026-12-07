import { useLayoutEffect, useRef, useState } from "react";

import { TopbarUpdateButton, type TopbarUpdateButtonProps } from "./TopbarUpdateButton";

type WindowTitleUpdateProps = TopbarUpdateButtonProps & {
  /** On the collapsed rail the update is an icon chip beside the sidebar toggle. */
  readonly collapsed: boolean;
};

/**
 * The update in the macOS title row of the window without a title band: the
 * action's word between the traffic lights and the sidebar toggle. A language
 * whose word does not fit that gap (German, French, Japanese) gets the icon
 * chip the collapsed rail shows; its tooltip and accessible name still say
 * which version it installs.
 */
export function WindowTitleUpdate({ collapsed, ...buttonProps }: WindowTitleUpdateProps) {
  const slotRef = useRef<HTMLDivElement>(null);
  const [labelFits, setLabelFits] = useState(true);

  // The label stays laid out (hidden) while the chip shows, so its width is
  // known in every state and follows language and font changes.
  useLayoutEffect(() => {
    const slot = slotRef.current;
    const label = slot?.querySelector<HTMLElement>(".topbar-update-button__label");
    if (!slot || !label) return;
    const measure = () => {
      const style = window.getComputedStyle(slot);
      const room = Number.parseFloat(style.maxWidth);
      const padding = Number.parseFloat(style.getPropertyValue("--window-title-update-padding-x")) || 0;
      const needed = label.getBoundingClientRect().width + padding * 2;
      setLabelFits(!Number.isFinite(room) || needed <= room + 0.5);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(label);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={slotRef} className="window-title-update" data-icon-only={collapsed || !labelFits ? "" : undefined}>
      <TopbarUpdateButton {...buttonProps} />
    </div>
  );
}
