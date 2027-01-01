import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ANALYSIS_RECOMMENDED_MODELS,
  DEFAULT_ANALYSIS_AI_SETUP,
  DEFAULT_ANALYSIS_MODEL,
  resolveLegacyAnalysisCustomEndpointConnection,
  isLegacyDefaultAnalysisSetup,
  replaceRetiredAnalysisModels,
  resolveInitialAnalysisAiSetup,
  toPersistedAnalysisAiSetup,
} from "./analysisModelSetup";
import { resolveInitialLocalAiSetup } from "./localAiSetup";

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubLocalStorage(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial));
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    },
  });
}

describe("analysis model setup", () => {
  it("recommends GPT-6 Luna as the eval-backed default", () => {
    expect(DEFAULT_ANALYSIS_MODEL).toBe("openai/gpt-6-luna");
    expect(ANALYSIS_RECOMMENDED_MODELS[0].id).toBe("openai/gpt-6-luna");
    expect(ANALYSIS_RECOMMENDED_MODELS.every((model) => model.supportsZdr)).toBe(true);
  });

  it("no longer recommends Gemini 3.1 Flash Lite but keeps a saved choice", () => {
    expect(ANALYSIS_RECOMMENDED_MODELS.map((model) => model.id)).not.toContain("google/gemini-3.1-flash-lite");
    const saved = { provider: "openrouter", openRouterModel: "google/gemini-3.1-flash-lite", openRouterFallbackModels: ["openai/gpt-6-luna"] };
    stubLocalStorage({ "drifty.analysisAiSetup.v1": JSON.stringify(saved) });
    expect(resolveInitialAnalysisAiSetup()).toMatchObject(saved);
    expect(toPersistedAnalysisAiSetup(resolveInitialAnalysisAiSetup())).toMatchObject(saved);
  });

  it("omits every direct-provider secret from the persisted shape", () => {
    const persisted = toPersistedAnalysisAiSetup({
      ...DEFAULT_ANALYSIS_AI_SETUP,
      openRouterApiKey: "sk-or-secret",
      selfHostedApiKey: "sk-secret",
      openaiApiKey: "sk-openai-secret",
      anthropicApiKey: "sk-ant-secret",
    });
    expect(persisted).not.toHaveProperty("openRouterApiKey");
    expect(persisted).not.toHaveProperty("selfHostedApiKey");
    expect(persisted).not.toHaveProperty("selfHostedBaseUrl");
    expect(persisted).not.toHaveProperty("openaiApiKey");
    expect(persisted).not.toHaveProperty("anthropicApiKey");
    expect(persisted.provider).toBe("cloud");
  });

  it("persists direct-provider model ids but restores keys as empty", () => {
    stubLocalStorage();
    const persisted = toPersistedAnalysisAiSetup({ ...DEFAULT_ANALYSIS_AI_SETUP, provider: "anthropic", openaiModel: "gpt-5", anthropicModel: "claude-opus-5" });
    expect(persisted.openaiModel).toBe("gpt-5");
    expect(persisted.anthropicModel).toBe("claude-opus-5");

    window.localStorage.setItem("drifty.analysisAiSetup.v1", JSON.stringify({ ...persisted, openaiApiKey: "leaked", anthropicApiKey: "leaked" }));
    const setup = resolveInitialAnalysisAiSetup();
    expect(setup.provider).toBe("anthropic");
    expect(setup.openaiModel).toBe("gpt-5");
    expect(setup.anthropicModel).toBe("claude-opus-5");
    expect(setup.openaiApiKey).toBe("");
    expect(setup.anthropicApiKey).toBe("");
  });

  it("moves a saved retired OpenAI model to the default only where OpenAI answers", () => {
    const saved = { ...DEFAULT_ANALYSIS_AI_SETUP, openaiModel: "gpt-5-mini", selfHostedModel: "gpt-5", openRouterModel: "openai/gpt-5-mini" };
    expect(replaceRetiredAnalysisModels(saved)).toMatchObject({ openaiModel: "gpt-6-luna", selfHostedModel: "gpt-6-luna", openRouterModel: "openai/gpt-5-mini" });
    expect(replaceRetiredAnalysisModels(saved, "https://example.openai.azure.com/openai/v1").selfHostedModel).toBe("gpt-5");
  });

  it("still recognises the setup older builds saved by default", () => {
    const legacy = { ...DEFAULT_ANALYSIS_AI_SETUP, provider: "openai" as const, openRouterModel: "openai/gpt-5-mini", selfHostedModel: "gpt-5-mini" };
    expect(isLegacyDefaultAnalysisSetup(legacy)).toBe(true);
    expect(isLegacyDefaultAnalysisSetup({ ...legacy, anthropicModel: "claude-sonnet-5" })).toBe(true);
    expect(isLegacyDefaultAnalysisSetup({ ...legacy, selfHostedModel: "my-model" })).toBe(false);
    expect(isLegacyDefaultAnalysisSetup({ ...legacy, anthropicModel: "claude-opus-5" })).toBe(false);
  });

  it("moves the former Anthropic default to Sonnet 5.6 unless Anthropic is in use", () => {
    const saved = { ...DEFAULT_ANALYSIS_AI_SETUP, anthropicModel: "claude-sonnet-5" };
    expect(DEFAULT_ANALYSIS_AI_SETUP.anthropicModel).toBe("claude-sonnet-5-6");
    expect(replaceRetiredAnalysisModels(saved)).toMatchObject({ provider: "cloud", anthropicModel: "claude-sonnet-5-6" });
    expect(replaceRetiredAnalysisModels({ ...saved, provider: "anthropic" }).anthropicModel).toBe("claude-sonnet-5");
    expect(replaceRetiredAnalysisModels({ ...saved, anthropicModel: "claude-haiku-5-5" }).anthropicModel).toBe("claude-haiku-5-5");
  });

  it("returns the default when nothing is stored", () => {
    stubLocalStorage();
    expect(resolveInitialAnalysisAiSetup()).toEqual(DEFAULT_ANALYSIS_AI_SETUP);
  });

  it("restores a persisted provider + model but never a key", () => {
    stubLocalStorage({
      "drifty.analysisAiSetup.v1": JSON.stringify({ provider: "openrouter", openRouterModel: "anthropic/claude-sonnet-5", openRouterFallbackModels: [] }),
    });
    const setup = resolveInitialAnalysisAiSetup();
    expect(setup.provider).toBe("openrouter");
    expect(setup.openRouterModel).toBe("anthropic/claude-sonnet-5");
    expect(setup.openRouterApiKey).toBe("");
  });

  it("recovers a customized legacy endpoint even when another provider was last selected", () => {
    stubLocalStorage({
      "drifty.analysisAiSetup.v1": JSON.stringify({
        provider: "openai",
        selfHostedBaseUrl: "https://legacy-custom.example/v1",
      }),
    });

    expect(resolveLegacyAnalysisCustomEndpointConnection()).toEqual({
      baseUrl: "https://legacy-custom.example/v1",
    });
  });

  it("replaces a saved OpenRouter model that is no longer served in both settings", () => {
    const getItem = () => JSON.stringify({ provider: "openrouter", openRouterModel: "xiaomi/mimo-v2.5", openRouterFallbackModels: ["xiaomi/mimo-v2.5-pro"] });
    vi.stubGlobal("window", { localStorage: { getItem } });
    expect(resolveInitialAnalysisAiSetup()).toMatchObject({ provider: "openrouter", openRouterModel: "openai/gpt-6-luna", openRouterFallbackModels: [] });
    expect(resolveInitialLocalAiSetup()).toMatchObject({ openRouterModel: "deepseek/deepseek-v4-flash", openRouterFallbackModels: [] });
  });
});
