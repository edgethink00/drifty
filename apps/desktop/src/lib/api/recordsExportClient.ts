import { invoke } from "@tauri-apps/api/core";

import { isTauriRuntime } from "./shareCardClient";

/**
 * Save an export of the person's records. The desktop app writes it into
 * Downloads and returns the path; the browser preview downloads it instead and
 * returns null.
 */
export async function saveRecordsExport(fileName: string, contents: string): Promise<string | null> {
  if (isTauriRuntime()) return await invoke<string>("records_export_save", { fileName, contents });
  const type = fileName.endsWith(".json") ? "application/json" : "text/csv;charset=utf-8";
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  URL.revokeObjectURL(url);
  return null;
}

export async function revealSavedExport(path: string): Promise<void> {
  const { revealItemInDir } = await import("@tauri-apps/plugin-opener");
  await revealItemInDir(path);
}

