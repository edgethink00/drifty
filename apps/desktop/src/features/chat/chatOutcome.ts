import type { ChatConnection, ChatToolStep } from "./chatTypes";
const CLI_SIGNED_OUT = /\b(?:oauth|authenticat\w*|unauthori[sz]ed|not logged in|logged out|login required|please (?:run \S+ )?log ?in)\b|\b401\b/i;

export type ChatRecovery = "record_connection" | "not_installed" | "sign_in" | "model" | "organization" | "provider";
export type ChatLookup = "not_requested" | "available" | "empty" | "unavailable" | "partial";
/** The setting shown under a help answer: the two live controls, or any other setting by its search id. */
export type ChatGuide = "automatic_close" | "export_records" | `setting:${string}`;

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

export function chatAnswerMarker(text: string): "unavailable" | "partial" | "automatic_close" | "export_records" | null {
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

/** A later success recovers only the same tool and query, including its filters. */
export function recoveredChatLookups(steps: readonly ChatToolStep[]): ReadonlySet<number> {
  const successfulQueries = new Set<string>();
  const recoveredIndexes = new Set<number>();
  for (let index = steps.length - 1; index >= 0; index--) {
    const step = steps[index];
    if (step.status === "running") continue;
    const query = JSON.stringify([step.name, step.args], (_key, value: unknown) => {
      if (value === null || typeof value !== "object" || Array.isArray(value)) return value;
      const object = value as Record<string, unknown>;
      return Object.fromEntries(Object.keys(object).sort().map((key) => [key, object[key]]));
    });
    if (step.status === "done") successfulQueries.add(query);
    else if (successfulQueries.has(query)) recoveredIndexes.add(index);
  }
  return recoveredIndexes;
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
  const recovered = recoveredChatLookups(tools);
  if (tools.some((tool, index) => tool.status === "failed" && !recovered.has(index))) return "partial";
  return succeeded.every((tool) => isEmptyRecordResult(tool.result)) ? "empty" : "available";
}
