/** Asking for the Teams beta: the same list drifty.so/teams/ fills, which also sends the confirmation email. */
import { capturePostHogEvent } from "../../lib/analytics/posthogClient";
import { supabase } from "../../lib/supabase/client";

const STORAGE_KEY = "drifty.team.betaRequest.v1";
const TIMEOUT_MS = 20_000;

export type TeamBetaClient = Pick<NonNullable<typeof supabase>, "functions">;

/** The address this computer already asked with, so the page keeps saying so after a restart. */
export function readTeamBetaRequest(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

/** Only the address and the language of the reply are sent. Resolves to whether the server kept the request. */
export async function requestTeamBeta(email: string, language: string, client: TeamBetaClient | null = supabase): Promise<boolean> {
  const kept = client !== null && await send(client, email, language);
  capturePostHogEvent("team_beta_request", { outcome: kept ? "kept" : "failed" });
  if (!kept) return false;
  try {
    window.localStorage.setItem(STORAGE_KEY, email);
  } catch {
    // The request is in either way; the page only forgets it on a restart.
  }
  return true;
}

async function send(client: TeamBetaClient, email: string, language: string): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const { data, error } = await client.functions.invoke<{ readonly ok?: boolean }>("join-launch-list", {
      // The confirmation email is written in Korean and English.
      body: { email, source: language === "ko" ? "drifty.so-teams-waitlist-ko" : "drifty.so-teams-waitlist-en" },
      signal: controller.signal,
    });
    return !error && data?.ok === true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
