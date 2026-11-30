import type { ChatConnection, ChatToolStep } from "./chatTypes";
const CLI_SIGNED_OUT = /\b(?:oauth|authenticat\w*|unauthori[sz]ed|not logged in|logged out|login required|please (?:run \S+ )?log ?in)\b|\b401\b/i;

export type ChatRecovery = "record_connection" | "not_installed" | "sign_in" | "model" | "organization" | "provider";
export type ChatLookup = "not_requested" | "available" | "empty" | "unavailable" | "partial";
export type ChatGuide = "automatic_close" | "export_records";

export function chatRecoveryFor(provider: ChatConnection, message: string | null, organizationRestricted = false): ChatRecovery {
  if (organizationRestricted) return "organization";
  if (provider === "cloud" || !message) return "provider";
  if (CLI_SIGNED_OUT.test(message)) return "sign_in";
  if (provider === "codex" && /model is not supported when using Codex with a ChatGPT account/i.test(message)) return "model";
  if (/required MCP servers failed to initialize|MCP (?:client|server).*\b(?:failed|timed out)|(?:tracker|record tools?).*(?:not found|unavailable|missing)|resolve.*tracker/i.test(message)) return "record_connection";
  if (/not installed or not on this computer.s PATH/i.test(message)) return "not_installed";
  return "provider";
}

const OUTCOME_FENCE = /(?:^|\n)[ \t]*```drifty-result[ \t]*\r?\n([a-z_]+)[ \t]*\r?\n[ \t]*```/i;
const OPEN_OUTCOME_FENCE = /(?:^|\n)[ \t]*```drifty-result\b[\s\S]*$/i;

export function chatAnswerMarker(text: string): "unavailable" | "partial" | ChatGuide | null {
  const value = OUTCOME_FENCE.exec(text)?.[1]?.toLowerCase();
  return value === "unavailable" || value === "partial" || value === "automatic_close" || value === "export_records" ? value : null;
}

export function stripChatAnswerMarker(text: string): string {
  const visible = text.replace(OPEN_OUTCOME_FENCE, "").trimEnd();
  const start = visible.lastIndexOf("\n") + 1;
  const last = visible.slice(start).trim().toLowerCase();
  return last.startsWith("```d") && "```drifty-result".startsWith(last) ? visible.slice(0, start).trimEnd() : visible;
}

function isEmptyRecordResult(result: string | undefined): boolean {
  if (!result) return false;
  try {
    const payload = JSON.parse(result);
    const data = payload?.data ?? payload;
    return data?.recordedSeconds === 0 || (
      Array.isArray(data?.items) && data.items.length === 0 && data.hasMore === false
    );
  } catch {
    return false;
  }
}

export function chatLookupOutcome(
  tools: readonly ChatToolStep[],
  marker: ReturnType<typeof chatAnswerMarker>,
  expectsRecords: boolean,
): ChatLookup {
  if (tools.length === 0) return expectsRecords || marker === "unavailable" ? "unavailable" : "not_requested";
  const succeeded = tools.filter((tool) => tool.status === "done");
  if (succeeded.length === 0) return "unavailable";
  if (marker === "partial") return "partial";
  // A failed call followed by the same successful request is a recovery.
  if (tools.some((tool, index) => tool.status === "failed" && !tools.slice(index + 1).some((later) =>
    later.status === "done" && later.name === tool.name && JSON.stringify(later.args) === JSON.stringify(tool.args)
  ))) return "partial";
  return succeeded.every((tool) => isEmptyRecordResult(tool.result)) ? "empty" : "available";
}
