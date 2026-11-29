import { useEffect, useState } from "react";

import { trackerClient } from "../../lib/api/trackerClient";
import { isTauriRuntime } from "../../lib/api/shareCardClient";
import { isWindowsHost } from "../onboarding/cliInstall";
import { useLocalization } from "../localization/LocalizationContext";

/** The browser preview has no tracker database; it shows where a Mac keeps one. */
const PREVIEW_DATABASE_PATH = "browser-preview";
const PREVIEW_FOLDER_LABEL = "~/Library/Application Support/so.drifty.mac";

/** The folder that holds a database file, with the home folder shortened to ~ on macOS. */
export function dataFolderLabel(databasePath: string): string {
  if (databasePath === PREVIEW_DATABASE_PATH) return PREVIEW_FOLDER_LABEL;
  const separator = databasePath.includes("\\") && !databasePath.includes("/") ? "\\" : "/";
  const index = databasePath.lastIndexOf(separator);
  const folder = index > 0 ? databasePath.slice(0, index) : databasePath;
  return folder.replace(/^\/Users\/[^/]+(?=\/|$)/, "~");
}

type DataFolderRowProps = {
  /** Injected in tests; the app reads the tracker's status. */
  readonly loadDatabasePath?: () => Promise<string | null>;
  readonly revealPath?: (path: string) => Promise<void>;
};

/** The tracker database file. It lives in the app's local data folder whether or not the tracker is running. */
const TRACKER_DATABASE_FILE = "tracker.sqlite3";

async function loadTrackerDatabasePath(): Promise<string | null> {
  const status = await trackerClient.getStatus().catch(() => null);
  if (status?.databasePath) return status.databasePath;
  if (!isTauriRuntime()) return null;
  const { appLocalDataDir, join } = await import("@tauri-apps/api/path");
  return await join(await appLocalDataDir(), TRACKER_DATABASE_FILE);
}

/** Select the database in its folder; before the first record exists, show the folder itself. */
async function revealInFileManager(path: string): Promise<void> {
  const { revealItemInDir } = await import("@tauri-apps/plugin-opener");
  try {
    await revealItemInDir(path);
  } catch {
    const { dirname } = await import("@tauri-apps/api/path");
    await revealItemInDir(await dirname(path));
  }
}

/** Settings › Privacy & Data › This computer's data: where the records live, one click from the file manager. */
export function DataFolderRow({ loadDatabasePath = loadTrackerDatabasePath, revealPath = revealInFileManager }: DataFolderRowProps) {
  const { t } = useLocalization();
  const [databasePath, setDatabasePath] = useState<string | null>(null);
  const [revealFailed, setRevealFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void loadDatabasePath()
      .then((path) => { if (!cancelled) setDatabasePath(path); })
      .catch(() => { if (!cancelled) setDatabasePath(null); });
    return () => { cancelled = true; };
  }, [loadDatabasePath]);

  const canReveal = Boolean(databasePath) && databasePath !== PREVIEW_DATABASE_PATH && isTauriRuntime();
  const revealLabel = isWindowsHost() ? t("settings.privacy.dataFolderRevealWindows") : t("settings.privacy.dataFolderReveal");

  return (
    <div data-setting-id="settings.privacy.dataFolder" className="settings-row settings-row--data-folder">
      <div>
        <div className="lbl">{t("settings.privacy.dataFolder")}</div>
        <div className="desc">{t("settings.privacy.dataFolderDescription")}</div>
        <div className="desc data-folder-path" title={databasePath && databasePath !== PREVIEW_DATABASE_PATH ? databasePath : undefined}>
          {databasePath ? dataFolderLabel(databasePath) : t("settings.privacy.dataFolderPending")}
        </div>
        {revealFailed ? <div className="desc data-folder-error" role="alert">{t("settings.privacy.dataFolderRevealFailed")}</div> : null}
      </div>
      <div className="ctrl">
        <button
          className="settings-btn"
          type="button"
          disabled={!canReveal}
          onClick={() => {
            if (!databasePath) return;
            setRevealFailed(false);
            void revealPath(databasePath).catch(() => setRevealFailed(true));
          }}
        >
          {revealLabel}
        </button>
      </div>
    </div>
  );
}

