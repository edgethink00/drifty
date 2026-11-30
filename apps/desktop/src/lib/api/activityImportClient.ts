import { invoke } from "@tauri-apps/api/core";
import type { ActivityImportQuery, ActivityImportResponse } from "@drifty/domain";

import { isTauriRuntime } from "./shareCardClient";

export async function requestActivityImport(query: ActivityImportQuery): Promise<ActivityImportResponse> {
  if (isTauriRuntime()) return invoke<ActivityImportResponse>("tracker_activity_import", { query });
  if (query.action === "list") return { batches: [] };
  throw new Error("import_unavailable");
}
