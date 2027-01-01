import { describe, expect, it } from "vitest";

import { restoreOpenRouterModels } from "./localAiSetup";

describe("saved OpenRouter models that are no longer served", () => {
  const flash = "deepseek/deepseek-v4-flash";
  it.each([
    ["the default replaces a lone retired model", "xiaomi/mimo-v2.5", [], flash, []],
    ["the next saved model takes over", "xiaomi/mimo-v2.5-pro", ["xiaomi/mimo-v2.5", "qwen/qwen3.6-27b", flash], "qwen/qwen3.6-27b", [flash]],
    ["a retired fallback is dropped", flash, ["xiaomi/mimo-v2.5", "qwen/qwen3.6-27b"], flash, ["qwen/qwen3.6-27b"]],
    ["retired fallbacks do not use up the model limit", flash, ["xiaomi/mimo-v2.5", "xiaomi/mimo-v2.5-pro", "a/one", "a/two"], flash, ["a/one", "a/two"]],
    ["models that left the recommendations but are still served stay", "qwen/qwen3.6-35b-a3b", ["z-ai/glm-4.7-flash", "mistralai/mistral-small-2603"], "qwen/qwen3.6-35b-a3b", ["z-ai/glm-4.7-flash", "mistralai/mistral-small-2603"]],
    ["other MiMo models stay", "xiaomi/mimo-v2.6-flash", ["openrouter/auto", " a/one "], "xiaomi/mimo-v2.6-flash", ["a/one"]],
  ])("%s", (_name, openRouterModel, openRouterFallbackModels, expectedModel, expectedFallbacks) => {
    expect(restoreOpenRouterModels({ openRouterModel, openRouterFallbackModels }))
      .toEqual({ openRouterModel: expectedModel, openRouterFallbackModels: expectedFallbacks });
  });

  it("keeps the previous defaults for missing or malformed values", () => {
    expect(restoreOpenRouterModels({ openRouterModel: 3, openRouterFallbackModels: [null, 4] }))
      .toEqual({ openRouterModel: flash, openRouterFallbackModels: [] });
  });
});
