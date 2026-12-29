import { useEffect, useState, type ReactNode, type RefObject } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { ThemeMode } from "../features/settings/settingsStorage";
import type { NavIconType, TabId } from "./navigation";
import { useLocalization } from "../features/localization/LocalizationContext";
import { describeBackgroundError } from "../lib/actionErrors";
import { PanelResizeEdge } from "../components/PanelResizeEdge";

export function NavIcon({ type }: { type: NavIconType }) {
  const props = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.8", strokeLinecap: "round" as const, strokeLinejoin: "round" as const, width: 18, height: 18 };
  switch (type) {
    case "home":
      return (<svg {...props}><path d="M3 10.5 12 3l9 7.5" /><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5" /></svg>);
    case "board":
      return (<svg {...props}><rect x="4" y="4" width="7" height="9" rx="1.6" /><rect x="13" y="4" width="7" height="5" rx="1.6" /><rect x="4" y="15" width="7" height="5" rx="1.6" /><rect x="13" y="11" width="7" height="9" rx="1.6" /></svg>);
    case "calendar":
      return (<svg {...props}><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M8 3v4M16 3v4M4 10h16" /><path d="M8 14h2M14 14h2M8 17h2" /></svg>);
    case "agents":
      // A terminal prompt: the machine-side of the day, next to home and calendar.
      return (<svg {...props}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m7 9 3 3-3 3" /><path d="M12.5 15H17" /></svg>);
    case "classification":
      return (<svg {...props}><path d="M4 5h16M4 12h10M4 19h14" /><circle cx="18" cy="12" r="2" /><circle cx="20" cy="19" r="2" /></svg>);
    case "projects":
      // Shifted down 2 units so the stacked layers sit on the same optical
      // midline as Classification/Trends instead of hugging the top of the 24 box.
      return (<svg {...props}><path d="M12 5 3 10l9 5 9-5-9-5Z" /><path d="M3 15l9 5 9-5" /><path d="M3 10v5m18-5v5" /></svg>);
    case "history":
      return (<svg {...props}><path d="M12 8v5l3 2" /><path d="M5.6 5.6A9 9 0 1 1 3 12" /><path d="M3 4v5h5" /></svg>);
    case "trends":
      return (<svg {...props}><path d="M4 20h16" /><path d="M6 16l4-5 3 3 5-7" /></svg>);
    case "leaderboard":
      return (<svg {...props}><path d="M8 21h8" /><path d="M12 17v4" /><path d="M7 4h10v3a5 5 0 0 1-10 0V4Z" /><path d="M7 5H5a2 2 0 0 0 2 4" /><path d="M17 5h2a2 2 0 0 1-2 4" /></svg>);
    case "profile":
      return (<svg {...props}><circle cx="12" cy="8" r="3.4" /><path d="M5 20v-.6a5.5 5.5 0 0 1 5.5-5.5h3a5.5 5.5 0 0 1 5.5 5.5v.6" /></svg>);
    case "social":
      return (<svg {...props}><circle cx="18" cy="5" r="2.5" /><circle cx="6" cy="12" r="2.5" /><circle cx="18" cy="19" r="2.5" /><path d="m8.2 10.8 7.6-4.6M8.2 13.2l7.6 4.6" /></svg>);
    case "friends":
      // Two people side by side, the same size: peers rather than a team.
      return (<svg {...props}><circle cx="8" cy="9" r="3" /><circle cx="16" cy="9" r="3" /><path d="M2.5 19.5a5.5 5.5 0 0 1 11 0" /><path d="M13.6 15.2a5.5 5.5 0 0 1 7.9 4.3" /></svg>);
    case "team":
      return (<svg {...props}><path d="M17 20v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1" /><circle cx="9.5" cy="8" r="3.2" /><path d="M22 20v-1a4 4 0 0 0-3-3.87" /><path d="M15.5 4.8a3.2 3.2 0 0 1 0 6.2" /></svg>);
    case "time":
      return (<svg {...props}><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg>);
    case "settings":
      return (<svg {...props}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></svg>);
  }
}

export function WindowThemeToggle({ theme, onToggle }: { theme: ThemeMode; onToggle: () => void }) {
  const { t } = useLocalization();

  return (
    <button
      type="button"
      className="window-theme-toggle"
      onClick={onToggle}
      aria-label={t("shell.toggleTheme")}
      aria-pressed={theme === "dark"}
      title={t(theme === "dark" ? "shell.switchToLightMode" : "shell.switchToDarkMode")}
    >
      {theme === "dark" ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 12.8A8.2 8.2 0 1 1 11.2 3a6.4 6.4 0 0 0 9.8 9.8Z" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>
      )}
    </button>
  );
}

type WindowSidebarToggleProps = {
  collapsed: boolean;
  placement: "chrome" | "titlebar";
  /** The macOS window without a title band: a 24px target with the wide sidebar glyph and a tooltip. */
  titleRow?: boolean;
  onToggle: () => void;
};

export function WindowSidebarToggle({ collapsed, placement, titleRow = false, onToggle }: WindowSidebarToggleProps) {
  const { t } = useLocalization();
  const label = t(collapsed ? "shell.expandSidebar" : "shell.collapseSidebar");

  return (
    <button
      type="button"
      className={`window-sidebar-toggle window-sidebar-toggle--${placement}${titleRow ? " window-sidebar-toggle--title-row" : ""}`}
      onClick={onToggle}
      aria-label={label}
      title={titleRow ? label : undefined}
      aria-controls="app-sidebar"
      aria-expanded={!collapsed}
      aria-pressed={collapsed}
    >
      {titleRow ? (
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="2.75" />
          <path d="M6.25 2.75v10.5" />
        </svg>
      ) : (
        <svg viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="3" width="12" height="12" rx="2.5" />
          <path d="M7 3v12" />
        </svg>
      )}
    </button>
  );
}

/**
 * Where a drag on the sidebar edge folds or opens the sidebar: midway between
 * the collapsed rail and the open sidebar, measured from the sidebar's left.
 */
export const SIDEBAR_EDGE_SNAP_REM = (3.375 + 12) / 2;
export const WIDE_RAIL_EDGE_SNAP_REM = (4.5 + 11.5) / 2;

const appSidebar = () => document.getElementById("app-sidebar");

/**
 * The sidebar's right edge, the boundary with the content panel. Dragging it
 * past the midpoint folds the sidebar to its rail or opens it again, live
 * under the pointer; a click does the same as the sidebar button.
 */
export function SidebarResizeEdge({ collapsed, onCollapsedChange, useWideRailSnap = false }: {
  readonly collapsed: boolean;
  readonly onCollapsedChange: (collapsed: boolean) => void;
  readonly useWideRailSnap?: boolean;
}) {
  const { t } = useLocalization();
  return (
    <PanelResizeEdge
      className="sidebar-resize-edge"
      controls="app-sidebar"
      label={t("shell.resizeSidebar")}
      panel={appSidebar}
      mode={{ kind: "toggle", snapRem: useWideRailSnap ? WIDE_RAIL_EDGE_SNAP_REM : SIDEBAR_EDGE_SNAP_REM, collapsed, onCollapsedChange }}
    />
  );
}

type WindowsTitlebarProps = {
  leading?: ReactNode;
  trailing?: ReactNode;
  maximizable?: boolean;
};

type WindowsWindowAction = "minimize" | "toggleMaximize" | "close" | "startDragging";

async function runWindowsWindowAction(action: WindowsWindowAction): Promise<void> {
  if (!isTauri()) return;
  await getCurrentWindow()[action]();
}

async function showWindowsSystemMenu(): Promise<void> {
  if (!isTauri()) return;
  await invoke("window_show_system_menu");
}

/**
 * Windows-only client titlebar. React owns the visible controls while the
 * native snap-layout plugin overlays the maximize hit target on Windows 11.
 */
export function WindowsTitlebar({ leading, trailing, maximizable = true }: WindowsTitlebarProps) {
  const { t } = useLocalization();
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!isTauri() || !maximizable) return undefined;

    let cancelled = false;
    let unlistenResize: (() => void) | undefined;
    let syncInFlight = false;
    let syncRequested = false;

    void (async () => {
      const currentWindow = getCurrentWindow();
      const syncMaximized = async () => {
        syncRequested = true;
        if (syncInFlight) return;

        syncInFlight = true;
        try {
          while (syncRequested && !cancelled) {
            syncRequested = false;
            try {
              const nextMaximized = await currentWindow.isMaximized();
              if (!cancelled) setMaximized(nextMaximized);
            } catch (error: unknown) {
              if (!cancelled) console.warn("Unable to read the Windows maximize state.", error);
            }
          }
        } finally {
          syncInFlight = false;
        }
      };

      await syncMaximized();
      const nextUnlistenResize = await currentWindow.onResized(() => {
        void syncMaximized();
      });
      if (cancelled) nextUnlistenResize();
      else unlistenResize = nextUnlistenResize;
    })().catch((error: unknown) => {
      console.warn("Unable to observe the Windows maximize state.", error);
    });

    return () => {
      cancelled = true;
      unlistenResize?.();
    };
  }, [maximizable]);

  const runAction = (action: WindowsWindowAction) => {
    void runWindowsWindowAction(action).catch((error: unknown) => {
      console.warn(`Unable to ${action} the Windows window.`, error);
    });
  };

  return (
    <header
      className={maximizable ? "windows-titlebar" : "windows-titlebar windows-titlebar--not-maximizable"}
      aria-label={t("shell.windowTitlebar")}
    >
      <div
        className="windows-titlebar__drag-region"
        onContextMenu={(event) => {
          event.preventDefault();
          void showWindowsSystemMenu().catch((error: unknown) => {
            console.warn("Unable to open the Windows system menu.", error);
          });
        }}
        onMouseDown={(event) => {
          if (event.button !== 0) return;
          if (maximizable && event.detail === 2) runAction("toggleMaximize");
          else runAction("startDragging");
        }}
      />
      {leading ? <div className="windows-titlebar__leading">{leading}</div> : null}
      {trailing ? <div className="windows-titlebar__trailing">{trailing}</div> : null}
      <div className="windows-caption-controls" role="group" aria-label={t("shell.windowControls")}>
        <button
          type="button"
          className="windows-caption-button"
          aria-label={t("shell.minimizeWindow")}
          title={t("shell.minimizeWindow")}
          onClick={() => runAction("minimize")}
        >
          <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M1 5.5h8" /></svg>
        </button>
        {maximizable ? (
          <button
            id="windows-caption-maximize"
            type="button"
            className="windows-caption-button windows-caption-button--maximize"
            aria-label={t(maximized ? "shell.restoreWindow" : "shell.maximizeWindow")}
            title={t(maximized ? "shell.restoreWindow" : "shell.maximizeWindow")}
            onClick={() => runAction("toggleMaximize")}
          >
            {maximized ? (
              <svg viewBox="0 0 10 10" aria-hidden="true">
                <path d="M3 1.5h5.5V7H7" />
                <rect x="1.5" y="3" width="5.5" height="5.5" />
              </svg>
            ) : (
              <svg viewBox="0 0 10 10" aria-hidden="true"><rect x="1.5" y="1.5" width="7" height="7" /></svg>
            )}
          </button>
        ) : null}
        <button
          type="button"
          className="windows-caption-button windows-caption-button--close"
          aria-label={t("shell.closeWindow")}
          title={t("shell.closeWindow")}
          onClick={() => runAction("close")}
        >
          <svg viewBox="0 0 10 10" aria-hidden="true"><path d="m1.5 1.5 7 7m0-7-7 7" /></svg>
        </button>
      </div>
    </header>
  );
}

type MainContentShellProps = {
  surface: TabId | "chat";
  error: string | null;
  contentRef?: RefObject<HTMLElement>;
  children: ReactNode;
};

export function MainContentShell({ surface, error, contentRef, children }: MainContentShellProps) {
  const { t } = useLocalization();
  // Errors reach here as the tracker or network worded them, in English; the
  // notice reads in the app language and keeps that wording on hover.
  const described = error ? describeBackgroundError(error, t) : null;

  return (
    <main ref={contentRef} className={`content content--${surface}`}>
      {described ? <div className="notice notice--error" role="alert" title={described.detail ?? undefined}>{described.message}{described.detail ? <span className="sr-only"> {described.detail}</span> : null}</div> : null}
      {children}
    </main>
  );
}
