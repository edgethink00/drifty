import {
  OPENROUTER_MAX_MODEL_IDS,
  normalizeOpenRouterFallbackModels,
  normalizeOpenRouterPrimaryModel,
  restoreOpenRouterModels,
  type OpenRouterModelMetadata,
} from "./localAiSetup";
import { replaceRetiredCustomEndpointModel, replaceRetiredOpenAiModel } from "./directProviderModels";

/**
 * Optional task overrides for project analysis and Day/Week titles. Automatic
 * tasks follow the shared AI connection, including its one managed local model.
 * Existing manual provider/model selections retain their own persistence.
 */
export type AnalysisProvider = "cloud" | "managed_local" | "openrouter" | "self_hosted" | "openai" | "anthropic" | "codex_cli" | "claude_cli";

export interface AnalysisAiSetupState {
  readonly provider: AnalysisProvider;
  /** Runtime connection follows the one managed model; never a second local model. */
  readonly managedLocal?: { readonly modelId: string; readonly baseUrl: string; readonly model: string };
  readonly selectionSource?: "automatic" | "manual" | "legacy";
  readonly openRouterApiKey: string;
  readonly openRouterModel: string;
  readonly openRouterFallbackModels: string[];
  readonly selfHostedBaseUrl: string;
  readonly selfHostedApiKey: string;
  readonly selfHostedModel: string;
  readonly openaiApiKey: string;
  readonly openaiModel: string;
  readonly anthropicApiKey: string;
  readonly anthropicModel: string;
}

// Keys are never written to localStorage (privacy boundary). The shared
// custom endpoint and OpenRouter keys persist in the OS credential store;
// direct OpenAI/Anthropic keys also persist in their own OS credential slots.
export type PersistedAnalysisAiSetupState = Omit<
  AnalysisAiSetupState,
  "managedLocal" | "openRouterApiKey" | "selfHostedBaseUrl" | "selfHostedApiKey" | "openaiApiKey" | "anthropicApiKey"
>;

export const ANALYSIS_AI_SETUP_STORAGE_KEY = "drifty.analysisAiSetup.v1";

/**
 * Eval-backed default (scripts/eval-project-pass, 2026-10-09): GPT-6 Luna passed
 * every gate in both runs — 0 false corrections, 100% JSON, 100%/97% assignment —
 * at about one fifth of GPT-5 mini's cost and one third of its latency.
 */
export const DEFAULT_ANALYSIS_MODEL = "openai/gpt-6-luna";
/** The default persisted by builds before 2026-10; only used to recognise the legacy fingerprint. */
const LEGACY_DEFAULT_ANALYSIS_MODEL = "openai/gpt-5-mini";
const LEGACY_DEFAULT_SELF_HOSTED_MODEL = "gpt-5-mini";

/** Direct-key defaults use the bare (non OpenRouter-prefixed) model ids. */
// Matches the OpenRouter/Cloud default (GPT-6 Luna, eval-backed 2026-10-09).
export const DEFAULT_ANALYSIS_OPENAI_MODEL = "gpt-6-luna";
// Sonnet 5.6 fixed 17 of 20 wrong labels against 10 for Sonnet 5, with no false
// corrections, in about half the time at the same price (15 synthetic days, 2027-01-02).
export const DEFAULT_ANALYSIS_ANTHROPIC_MODEL = "claude-sonnet-5-6";
/** The default every build before 2027-01 saved, also for people who never used Anthropic. */
const LEGACY_DEFAULT_ANALYSIS_ANTHROPIC_MODEL = "claude-sonnet-5";

export const ANALYSIS_RECOMMENDED_MODELS = [
  { id: "openai/gpt-6-luna", label: "GPT-6 Luna", detail: "Recommended — 0 false corrections, ~$0.001/day", supportsZdr: true, badges: ["Default", "ZDR"] },
  { id: "anthropic/claude-sonnet-5.6", label: "Claude Sonnet 5.6", detail: "Premium — same safety, higher cost", supportsZdr: true, badges: ["ZDR"] },
  { id: "anthropic/claude-haiku-5.5", label: "Claude Haiku 5.5", detail: "Conservative — 0 false corrections, assigns less time to projects", supportsZdr: true, badges: ["ZDR"] },
] as const satisfies readonly OpenRouterModelMetadata[];

/** Direct-key model suggestions (bare ids) for the OpenAI / Anthropic cards. */
// Keep this list short: only evaluated models are suggested; any other id can still be typed.
export const ANALYSIS_OPENAI_MODEL_SUGGESTIONS = ["gpt-6-luna"] as const;
// Anthropic API aliases use dashes ("claude-haiku-4-5"); the dotted form is
// OpenRouter's slug convention and is NOT a valid Anthropic API id.
export const ANALYSIS_ANTHROPIC_MODEL_SUGGESTIONS = ["claude-sonnet-5-6", "claude-haiku-5-5"] as const;

/**
 * Human display names for known model ids (both bare and OpenRouter-prefixed),
 * so the UI shows one consistent casing ("GPT-5 mini") instead of raw ids.
 */
const ANALYSIS_MODEL_DISPLAY_LABELS: Readonly<Record<string, string>> = {
  "gpt-6-luna": "GPT-6 Luna",
  "gpt-6.1-sol": "GPT-6.1 Sol",
  "gpt-6.2-sol": "GPT-6.2 Sol",
  "gpt-5-mini": "GPT-5 mini",
  "gpt-5": "GPT-5",
  "gpt-5-nano": "GPT-5 nano",
  "claude-sonnet-5": "Claude Sonnet 5",
  "claude-sonnet-5-5": "Claude Sonnet 5.5",
  "claude-sonnet-5.6": "Claude Sonnet 5.6",
  "claude-sonnet-5-6": "Claude Sonnet 5.6",
  "claude-haiku-5.5": "Claude Haiku 5.5",
  "claude-haiku-5-5": "Claude Haiku 5.5",
  "claude-haiku-4.5": "Claude Haiku 4.5",
  "claude-haiku-4-5": "Claude Haiku 4.5",
  "gemini-3.1-flash-lite": "Gemini 3.1 Flash Lite",
};

export function analysisModelDisplayLabel(modelId: string): string {
  const trimmed = modelId.trim();
  if (!trimmed) return trimmed;
  const bare = trimmed.includes("/") ? trimmed.slice(trimmed.lastIndexOf("/") + 1) : trimmed;
  return ANALYSIS_MODEL_DISPLAY_LABELS[bare.toLowerCase()] ?? trimmed;
}

export const DEFAULT_ANALYSIS_AI_SETUP: AnalysisAiSetupState = {
  provider: "cloud",
  selectionSource: "automatic",
  openRouterApiKey: "",
  openRouterModel: DEFAULT_ANALYSIS_MODEL,
  openRouterFallbackModels: [],
  selfHostedBaseUrl: "https://api.openai.com/v1",
  selfHostedApiKey: "",
  selfHostedModel: DEFAULT_ANALYSIS_OPENAI_MODEL,
  openaiApiKey: "",
  openaiModel: DEFAULT_ANALYSIS_OPENAI_MODEL,
  anthropicApiKey: "",
  anthropicModel: DEFAULT_ANALYSIS_ANTHROPIC_MODEL,
};

function parseAnalysisProvider(value: unknown): AnalysisProvider {
  return value === "managed_local" || value === "openrouter" || value === "self_hosted" || value === "cloud" || value === "openai" || value === "anthropic" || value === "codex_cli" || value === "claude_cli"
    ? value
    : DEFAULT_ANALYSIS_AI_SETUP.provider;
}

export function toPersistedAnalysisAiSetup(setup: AnalysisAiSetupState): PersistedAnalysisAiSetupState {
  const openRouterModel = normalizeOpenRouterPrimaryModel(setup.openRouterModel);
  return {
    provider: setup.provider,
    selectionSource: setup.selectionSource ?? "manual",
    openRouterModel,
    openRouterFallbackModels: normalizeOpenRouterFallbackModels(openRouterModel, setup.openRouterFallbackModels),
    selfHostedModel: setup.selfHostedModel.trim(),
    openaiModel: setup.openaiModel.trim(),
    anthropicModel: setup.anthropicModel.trim(),
  };
}

export type LegacyAnalysisCustomEndpointConnection = {
  readonly baseUrl: string;
};

/**
 * Reads the pre-shared-connection copy once so it can be migrated into the
 * Classification-owned connection. New writes deliberately omit this field,
 * leaving one durable source of truth for the shared Base URL.
 */
export function resolveLegacyAnalysisCustomEndpointConnection(): LegacyAnalysisCustomEndpointConnection | null {
  if (typeof window === "undefined") return null;
  try {
    const savedValue = window.localStorage.getItem(ANALYSIS_AI_SETUP_STORAGE_KEY);
    if (!savedValue) return null;
    const parsedValue: unknown = JSON.parse(savedValue);
    if (!parsedValue || typeof parsedValue !== "object") return null;
    const record = parsedValue as Record<string, unknown>;
    if (!("selfHostedBaseUrl" in record)) return null;
    const baseUrl = typeof record.selfHostedBaseUrl === "string" ? record.selfHostedBaseUrl.trim() : "";
    const isSelectedCustomEndpoint = record.provider === "self_hosted";
    const isCustomizedEndpoint = baseUrl.length > 0 && baseUrl !== DEFAULT_ANALYSIS_AI_SETUP.selfHostedBaseUrl;
    return isSelectedCustomEndpoint || isCustomizedEndpoint ? { baseUrl } : { baseUrl: "" };
  } catch {
    return null;
  }
}

/**
 * A stored setup that is exactly the legacy "openai + all defaults" fingerprint
 * was persisted by an older build's default, not chosen by the user — treat it
 * as non-explicit so the slot can follow the live provider instead.
 */
export function isLegacyDefaultAnalysisSetup(setup: AnalysisAiSetupState): boolean {
  return (
    setup.provider === "openai" &&
    setup.openaiModel === DEFAULT_ANALYSIS_OPENAI_MODEL &&
    setup.openRouterModel === LEGACY_DEFAULT_ANALYSIS_MODEL &&
    setup.openRouterFallbackModels.length === 0 &&
    (setup.anthropicModel === LEGACY_DEFAULT_ANALYSIS_ANTHROPIC_MODEL || setup.anthropicModel === DEFAULT_ANALYSIS_ANTHROPIC_MODEL) &&
    (setup.selfHostedModel === LEGACY_DEFAULT_SELF_HOSTED_MODEL || setup.selfHostedModel === DEFAULT_ANALYSIS_AI_SETUP.selfHostedModel) &&
    setup.selfHostedBaseUrl === DEFAULT_ANALYSIS_AI_SETUP.selfHostedBaseUrl
  );
}

/** True once the user has explicitly saved an analysis setup (vs. the follow-live default). */
export function hasStoredAnalysisAiSetup(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return Boolean(window.localStorage.getItem(ANALYSIS_AI_SETUP_STORAGE_KEY));
  } catch {
    return false;
  }
}

export function resolveInitialAnalysisAiSetup(): AnalysisAiSetupState {
  if (typeof window === "undefined") return DEFAULT_ANALYSIS_AI_SETUP;
  try {
    const savedValue = window.localStorage.getItem(ANALYSIS_AI_SETUP_STORAGE_KEY);
    if (!savedValue) return DEFAULT_ANALYSIS_AI_SETUP;
    const record = JSON.parse(savedValue) as Record<string, unknown>;
    if (!record || typeof record !== "object") return DEFAULT_ANALYSIS_AI_SETUP;
    return {
      provider: parseAnalysisProvider(record.provider),
      selectionSource: record.selectionSource === "automatic" || record.selectionSource === "manual" ? record.selectionSource : "legacy",
      openRouterApiKey: "",
      ...restoreOpenRouterModels(record, DEFAULT_ANALYSIS_MODEL),
      selfHostedBaseUrl:
        typeof record.selfHostedBaseUrl === "string" && record.selfHostedBaseUrl.trim() ? record.selfHostedBaseUrl : DEFAULT_ANALYSIS_AI_SETUP.selfHostedBaseUrl,
      selfHostedApiKey: "",
      selfHostedModel: typeof record.selfHostedModel === "string" ? record.selfHostedModel.trim() : DEFAULT_ANALYSIS_AI_SETUP.selfHostedModel,
      openaiApiKey: "",
      openaiModel:
        typeof record.openaiModel === "string" && record.openaiModel.trim() ? record.openaiModel.trim() : DEFAULT_ANALYSIS_AI_SETUP.openaiModel,
      anthropicApiKey: "",
      anthropicModel:
        typeof record.anthropicModel === "string" && record.anthropicModel.trim() ? record.anthropicModel.trim() : DEFAULT_ANALYSIS_AI_SETUP.anthropicModel,
    };
  } catch {
    return DEFAULT_ANALYSIS_AI_SETUP;
  }
}

/**
 * Keeps a saved OpenAI choice working after OpenAI retired its model, and moves the former
 * Anthropic default along while Anthropic is not in use. Kept apart from
 * resolveInitialAnalysisAiSetup because the legacy fingerprint compares the values as saved.
 */
export function replaceRetiredAnalysisModels(setup: AnalysisAiSetupState, customBaseUrl = setup.selfHostedBaseUrl): AnalysisAiSetupState {
  const openaiModel = replaceRetiredOpenAiModel(setup.openaiModel);
  return {
    ...setup,
    // With the new model id, an older explicit choice would match the legacy fingerprint on the next launch.
    ...(openaiModel !== setup.openaiModel && setup.selectionSource === "legacy" ? { selectionSource: "manual" as const } : {}),
    openaiModel,
    // Someone analysing with Anthropic may have picked Sonnet 5, and it still answers, so theirs stays.
    ...(setup.provider !== "anthropic" && setup.anthropicModel === LEGACY_DEFAULT_ANALYSIS_ANTHROPIC_MODEL
      ? { anthropicModel: DEFAULT_ANALYSIS_ANTHROPIC_MODEL } : {}),
    selfHostedModel: replaceRetiredCustomEndpointModel(customBaseUrl, setup.selfHostedModel),
  };
}

export const ANALYSIS_MAX_MODEL_IDS = OPENROUTER_MAX_MODEL_IDS;
