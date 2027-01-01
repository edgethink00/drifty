/**
 * Direct OpenAI and Anthropic connections. Kept free of other settings imports so
 * both the shared connection and the analysis overrides can use the same defaults.
 * Both tasks share one model per provider, so the defaults favour a small, cheap
 * model that handles frequent classification requests and project analysis.
 */
export const OPENAI_API_BASE_URL = "https://api.openai.com/v1";
export const DEFAULT_OPENAI_MODEL = "gpt-6-luna";
export const DEFAULT_ANTHROPIC_MODEL = "claude-haiku-5-5";
/** Evaluated models only; any other id can still be typed. */
export const OPENAI_MODEL_SUGGESTIONS = ["gpt-6-luna"] as const;
// Anthropic API aliases use dashes; the dotted form is OpenRouter's slug convention.
export const ANTHROPIC_MODEL_SUGGESTIONS = ["claude-haiku-5-5", "claude-sonnet-5"] as const;

/**
 * OpenAI stopped serving these on its own API on 2026-12-11. OpenRouter and other
 * hosts may still serve them, so only requests that go to OpenAI are moved.
 */
const RETIRED_OPENAI_MODEL = /^gpt-5(-mini|-nano)?(-2025-08-07)?$/i;

/**
 * Moves a saved retired model to the default, which costs less than each of them.
 * Apply it when settings load, not while typing: "gpt-5" is also how "gpt-5.4" starts.
 */
export function replaceRetiredOpenAiModel(model: string): string {
  return RETIRED_OPENAI_MODEL.test(model.trim()) ? DEFAULT_OPENAI_MODEL : model;
}

/** The same for a custom endpoint, only when its address is OpenAI's own API. */
export function replaceRetiredCustomEndpointModel(baseUrl: string, model: string): string {
  try {
    return new URL(baseUrl.trim()).hostname === "api.openai.com" ? replaceRetiredOpenAiModel(model) : model;
  } catch {
    return model;
  }
}

export function normalizeDirectProviderModel(model: string, fallback: string): string {
  const trimmed = model.trim();
  return trimmed || fallback;
}
