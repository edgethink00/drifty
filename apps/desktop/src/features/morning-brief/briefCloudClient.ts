import { cloudApiClientMetadata } from "../../lib/cloudContract";
import { isSupabaseEnabled, supabase } from "../../lib/supabase/client";
import type { BriefErrorCode } from "./briefRunner";

/**
 * The daily briefing's Drifty Cloud route (owner decision 2026-12-11): without a signed-in Codex or
 * Claude Code, a trial or Pro account has the briefing made by the brief-cloud Edge Function. Only
 * the instructions and the day's activity text go; conversations never take this route. The
 * function charges Drifty Cloud credits and keeps no text.
 */
export type BriefCloudRequest = { readonly briefId: string; readonly instructions: string; readonly prompt: string };
export type BriefCloudAnswer = { readonly text: string; readonly charged: number; readonly remaining: number | null };

type Invoke = (body: Record<string, unknown>) => Promise<{ readonly data: unknown; readonly status: number }>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

async function defaultInvoke(body: Record<string, unknown>): Promise<{ readonly data: unknown; readonly status: number }> {
  if (!isSupabaseEnabled() || !supabase) return { data: { code: "unconfigured" }, status: 0 };
  const session = await supabase.auth.getSession();
  if (!session.data.session) return { data: { code: "sign_in_required" }, status: 401 };
  const { data, error } = await supabase.functions.invoke("brief-cloud", { body: { ...cloudApiClientMetadata, ...body } });
  if (!error) return { data, status: 200 };
  const context = isRecord(error) ? (error as Record<string, unknown>).context : null;
  if (context instanceof Response) {
    let parsed: unknown = null;
    try {
      parsed = await context.json();
    } catch {
      parsed = null;
    }
    return { data: parsed, status: context.status };
  }
  return { data: null, status: 0 };
}

/** What the briefing shows for each refusal: a plan or sign-in problem, spent credits, the day's limit, or anything else. */
export function briefCloudErrorCode(data: unknown, status: number): BriefErrorCode {
  const code = isRecord(data) && typeof data.code === "string" ? data.code : null;
  if (code === "sign_in_required" || code === "full_account_required" || code === "plan_required" || status === 401) return "plan";
  if (code === "credits_exhausted") return "credits";
  if (code === "brief_daily_limit" || status === 429) return "rate_limited";
  return "unavailable";
}

export class BriefCloudError extends Error {
  constructor(readonly code: BriefErrorCode) {
    super(code);
    this.name = "BriefCloudError";
  }
}

/** Makes one briefing with Drifty Cloud and returns the model's text; failures carry the briefing's error code. */
export async function makeBriefWithCloud(request: BriefCloudRequest, invoke: Invoke = defaultInvoke): Promise<BriefCloudAnswer> {
  let result: { readonly data: unknown; readonly status: number };
  try {
    result = await invoke({ action: "make", briefId: request.briefId, instructions: request.instructions, prompt: request.prompt });
  } catch {
    throw new BriefCloudError("unavailable");
  }
  const { data, status } = result;
  if (status !== 200 || !isRecord(data) || typeof data.text !== "string") throw new BriefCloudError(briefCloudErrorCode(data, status));
  const credits = isRecord(data.credits) && typeof data.credits.remaining === "number" ? data.credits.remaining : null;
  return { text: data.text, charged: typeof data.charged === "number" ? data.charged : 0, remaining: credits };
}
