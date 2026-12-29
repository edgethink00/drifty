import { useLayoutEffect } from "react";
import { PanelResizeEdge } from "../../components/PanelResizeEdge";
import { useLocalization } from "../localization/LocalizationContext";
import { persistDashboardBreakdownWidth, readDashboardBreakdownWidth } from "../settings/settingsStorage";

/** The width the Breakdown always had; it only grows from here. */
const MIN_REM = 15.5;
const MAX_REM = 34;
/** The calendar keeps this much of the row, gap included (--breakdown-main-min in week-dashboard.css). */
const MAIN_MIN_REM = 36;

/** Day, Week and Agents share one width, so it lives on the root and outlasts a page switch. */
function paintWidth(rem: number | null) {
  const { style } = document.documentElement;
  if (rem === null) style.removeProperty("--breakdown-user");
  else style.setProperty("--breakdown-user", rem + "rem");
}

function commitWidth(rem: number | null) {
  paintWidth(rem);
  persistDashboardBreakdownWidth(rem);
}

/** The Breakdown's left edge: drag it to widen the panel, double-click it for the default width. */
export function BreakdownResizeEdge({ controls, panel }: {
  readonly controls: string;
  readonly panel: () => HTMLElement | null;
}) {
  const { t } = useLocalization();
  useLayoutEffect(() => paintWidth(readDashboardBreakdownWidth()), []);
  return (
    <PanelResizeEdge
      className="week-v2-side-edge"
      controls={controls}
      label={t("dashboard.today.resizeBreakdown")}
      panel={panel}
      side="left"
      mode={{ kind: "resize", minRem: MIN_REM, maxRem: MAX_REM, reserveRem: MAIN_MIN_REM, onPreview: paintWidth, onCommit: commitWidth }}
    />
  );
}
