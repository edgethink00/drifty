import { invoke, isTauri } from "@tauri-apps/api/core";
import { shouldUsePreviewData } from "../../lib/api/previewData";
import { PREVIEW_AGENT_THREADS } from "./briefFixture";
import type { AgentThread, AgentThreadSource, AgentThreadsResult, AgentTurn } from "./briefTypes";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function parseTurn(value: unknown): AgentTurn | null {
  if (!isRecord(value) || typeof value.ts !== "string") return null;
  return { ts: value.ts, user: text(value.user), agent: text(value.agent) };
}

function parseThread(value: unknown): AgentThread | null {
  if (!isRecord(value) || (value.app !== "codex" && value.app !== "claude") || typeof value.id !== "string") return null;
  const turns = Array.isArray(value.turns) ? value.turns.map(parseTurn).filter((turn): turn is AgentTurn => turn !== null) : [];
  if (turns.length === 0) return null;
  return { app: value.app, id: value.id, title: text(value.title), folder: text(value.folder), host: text(value.host) || "local", turns };
}

function parseSource(value: unknown): AgentThreadSource | null {
  if (!isRecord(value) || typeof value.host !== "string") return null;
  return {
    host: value.host,
    ok: value.ok === true,
    threads: typeof value.threads === "number" ? value.threads : 0,
    message: typeof value.message === "string" ? value.message : null,
  };
}

export function parseAgentThreadsResult(value: unknown): AgentThreadsResult {
  if (!isRecord(value)) return { threads: [], sources: [] };
  const threads = Array.isArray(value.threads) ? value.threads.map(parseThread).filter((thread): thread is AgentThread => thread !== null) : [];
  const sources = Array.isArray(value.sources) ? value.sources.map(parseSource).filter((source): source is AgentThreadSource => source !== null) : [];
  return { threads, sources };
}

/**
 * The person's Codex and Claude Code threads active since sinceMs (and before untilMs, for a
 * past morning), from this computer and the SSH hosts they added under Agents, each turn
 * already cut short by the native reader.
 */
export async function readRecentAgentThreads(sinceMs: number, sshHosts: readonly string[], untilMs?: number): Promise<AgentThreadsResult> {
  if (!isTauri()) {
    return shouldUsePreviewData() ? PREVIEW_AGENT_THREADS : { threads: [], sources: [] };
  }
  const request = { sinceMs, sshHosts: [...sshHosts], ...(untilMs === undefined ? {} : { untilMs }) };
  return parseAgentThreadsResult(await invoke("agent_threads_recent", { request }));
}

