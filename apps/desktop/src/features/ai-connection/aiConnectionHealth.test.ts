import { describe, expect, it } from "vitest";

import {
  aiConnectionIssueKindFromMessage,
  CLOUD_AI_FAILURE_EPISODE_MS,
  isEstablishedCloudAiDisconnect,
  isEstablishedLocalAiDisconnect,
  localAiProviderLabel,
  localAiSetupFingerprint,
  nextLocalAiConnectionCheck,
  nextCloudAiConnectionCheck,
  type LocalAiConnectionCheck,
} from "./aiConnectionHealth";
import { DEFAULT_LOCAL_AI_SETUP, type LocalAiSetupState } from "../settings/localAiSetup";
import { CLI_FAILURE_MESSAGES } from "../../lib/cliFailure";

describe("aiConnectionIssueKindFromMessage for a CLI connection", () => {
  it("asks a signed-out CLI to sign in instead of reporting a generic provider problem", () => {
    expect(aiConnectionIssueKindFromMessage(CLI_FAILURE_MESSAGES.authentication)).toBe("authentication");
  });

  it("lets a usage limit, a slow answer and unusable output pass without a network warning", () => {
    expect(aiConnectionIssueKindFromMessage(CLI_FAILURE_MESSAGES.rate_limited)).toBe("rate_limited");
    expect(aiConnectionIssueKindFromMessage(CLI_FAILURE_MESSAGES.timeout)).toBe("unavailable");
    expect(aiConnectionIssueKindFromMessage(CLI_FAILURE_MESSAGES.invalid_response)).toBe("unavailable");
  });

  it("asks the person to look at a missing or failing CLI", () => {
    expect(aiConnectionIssueKindFromMessage("codex is not installed or not on this computer's PATH.")).toBe("provider");
    expect(aiConnectionIssueKindFromMessage(CLI_FAILURE_MESSAGES.not_installed)).toBe("provider");
    expect(aiConnectionIssueKindFromMessage(CLI_FAILURE_MESSAGES.unavailable)).toBe("provider");
  });
});

describe("aiConnectionIssueKindFromMessage", () => {
  it("classifies offline and connection failures as network issues", () => {
    expect(aiConnectionIssueKindFromMessage("TypeError: Failed to fetch")).toBe("network");
    expect(aiConnectionIssueKindFromMessage("network unavailable")).toBe("network");
    expect(aiConnectionIssueKindFromMessage("Connection refused")).toBe("network");
  });

  it("classifies HTTP provider failures as provider issues", () => {
    expect(aiConnectionIssueKindFromMessage("Provider returned HTTP 401.")).toBe("provider");
    expect(aiConnectionIssueKindFromMessage("Quota exceeded")).toBe("provider");
  });

  it.each([
    ["OpenRouter rejected the API key.", "authentication"],
    ["OpenRouter credits are required.", "credits"],
    ["OpenRouter blocked this request.", "access"],
    ["The selected OpenRouter model is unavailable.", "model_unavailable"],
    ["OpenRouter is rate limiting requests.", "rate_limited"],
    ["OpenRouter has no available provider for this request.", "unavailable"],
  ] as const)("preserves the typed OpenRouter transport reason: %s", (message, expected) => {
    expect(aiConnectionIssueKindFromMessage(message)).toBe(expected);
  });
});

describe("localAiSetupFingerprint", () => {
  it("does not mark an incomplete selected provider as configured", () => {
    expect(localAiSetupFingerprint(DEFAULT_LOCAL_AI_SETUP)).toBeNull();
  });

  it("changes when an OpenRouter key changes without exposing the raw key", () => {
    const firstSetup = openRouterSetup("sk-or-v1-first-secret");
    const secondSetup = openRouterSetup("sk-or-v1-second-secret");

    const firstFingerprint = localAiSetupFingerprint(firstSetup);
    const secondFingerprint = localAiSetupFingerprint(secondSetup);

    expect(firstFingerprint).not.toBeNull();
    expect(secondFingerprint).not.toBeNull();
    expect(firstFingerprint).not.toBe(secondFingerprint);
    expect(firstFingerprint).not.toContain("sk-or-v1-first-secret");
    expect(secondFingerprint).not.toContain("sk-or-v1-second-secret");
  });

  it("changes when a custom endpoint key changes without exposing the raw key", () => {
    const firstFingerprint = localAiSetupFingerprint({
      ...DEFAULT_LOCAL_AI_SETUP,
      provider: "self_hosted",
      selfHostedApiKey: "first-custom-secret",
      selfHostedModel: "qwen2.5:7b",
    });
    const secondFingerprint = localAiSetupFingerprint({
      ...DEFAULT_LOCAL_AI_SETUP,
      provider: "self_hosted",
      selfHostedApiKey: "second-custom-secret",
      selfHostedModel: "qwen2.5:7b",
    });

    expect(firstFingerprint).not.toBe(secondFingerprint);
    expect(firstFingerprint).not.toContain("first-custom-secret");
    expect(secondFingerprint).not.toContain("second-custom-secret");
  });
});

describe("localAiProviderLabel", () => {
  it("uses the selected managed local model name for local Drifty routing", () => {
    expect(localAiProviderLabel({
      ...DEFAULT_LOCAL_AI_SETUP,
      provider: "managed_local",
      driftyRoute: "local",
      managedLocalModelId: "drifty-gemma-4-12b-local",
      managedLocalBaseUrl: "http://127.0.0.1:39217/v1",
      managedLocalModel: "drifty-gemma-4-12b-local",
    })).toBe("Gemma 4 12B");
  });

  it("uses Drifty Cloud when the managed provider routes to cloud", () => {
    expect(localAiProviderLabel({
      ...DEFAULT_LOCAL_AI_SETUP,
      provider: "managed_local",
      driftyRoute: "cloud",
    })).toBe("drifty Cloud");
  });

  it("uses the custom endpoint model for self-hosted local routing", () => {
    expect(localAiProviderLabel({
      ...DEFAULT_LOCAL_AI_SETUP,
      provider: "self_hosted",
      selfHostedModel: "llama3.2",
    })).toBe("llama3.2");
  });

  it("uses the recommended OpenRouter model label for BYOK routing", () => {
    expect(localAiProviderLabel({
      ...DEFAULT_LOCAL_AI_SETUP,
      provider: "openrouter_byok",
      openRouterModel: "deepseek/deepseek-v4-flash",
    })).toBe("DeepSeek V4 Flash BYOK");
  });

  it("still names a saved OpenRouter model that is no longer recommended", () => {
    expect(localAiProviderLabel({
      ...DEFAULT_LOCAL_AI_SETUP,
      provider: "openrouter_byok",
      openRouterModel: "z-ai/glm-4.7-flash",
    })).toBe("GLM 4.7 Flash BYOK");
  });
});

describe("nextLocalAiConnectionCheck", () => {
  const target = { provider: "openrouter_byok", fingerprint: "fp-1" } as const;

  it("keeps an established connected state through a single classification failure", () => {
    const connected = check({ status: "connected", consecutiveFailures: 0 });
    const next = nextLocalAiConnectionCheck(connected, target, {
      kind: "classification_failure",
      message: "TypeError: Failed to fetch",
    }, 2_000);

    expect(next?.status).toBe("connected");
    expect(next?.consecutiveFailures).toBe(1);
    expect(next?.message).toBe(connected.message);
  });

  it("tears down connected only on the second consecutive classification failure", () => {
    const connected = check({ status: "connected", consecutiveFailures: 0 });
    const afterFirst = nextLocalAiConnectionCheck(connected, target, {
      kind: "classification_failure",
      message: "TypeError: Failed to fetch",
    }, 2_000);
    const afterSecond = nextLocalAiConnectionCheck(afterFirst, target, {
      kind: "classification_failure",
      message: "TypeError: Failed to fetch",
    }, 3_000);

    expect(afterSecond?.status).toBe("failed");
    expect(afterSecond?.issueKind).toBe("network");
    expect(afterSecond?.consecutiveFailures).toBe(2);
  });

  it("fails immediately when a classification error arrives with no established state", () => {
    const next = nextLocalAiConnectionCheck(null, target, {
      kind: "classification_failure",
      message: "Provider returned HTTP 401.",
    }, 1_000);

    expect(next?.status).toBe("failed");
    expect(next?.issueKind).toBe("provider");
    expect(next?.consecutiveFailures).toBe(1);
  });

  it("applies a connection-test verdict immediately in both directions", () => {
    const connected = check({ status: "connected", consecutiveFailures: 0 });
    const failed = nextLocalAiConnectionCheck(connected, target, {
      kind: "connection_test_failure",
      issueKind: "network",
      message: "Connection refused",
    }, 2_000);
    expect(failed?.status).toBe("failed");
    expect(failed?.consecutiveFailures).toBe(1);

    const recovered = nextLocalAiConnectionCheck(failed, target, {
      kind: "connection_test_success",
      message: "Connected in 420 ms.",
    }, 3_000);
    expect(recovered?.status).toBe("connected");
    expect(recovered?.consecutiveFailures).toBe(0);
  });

  it("preserves a typed actionable OpenRouter failure instead of reparsing copy", () => {
    const next = nextLocalAiConnectionCheck(null, target, {
      kind: "connection_test_failure",
      issueKind: "credits",
      message: "OpenRouter credits are required.",
    }, 2_000);

    expect(next).toMatchObject({ status: "failed", issueKind: "credits", consecutiveFailures: 1 });
  });

  it("keeps what the endpoint returned on a failed test and drops it once the connection recovers", () => {
    const failed = nextLocalAiConnectionCheck(null, target, {
      kind: "connection_test_failure",
      issueKind: "provider",
      message: "The endpoint returned a web page instead of an API response. Check the base URL; it usually ends in /v1.",
      detail: { httpStatus: 200, responseKind: "html" },
    }, 2_000);
    expect(failed?.failureDetail).toEqual({ httpStatus: 200, responseKind: "html" });

    const repeated = nextLocalAiConnectionCheck(failed, target, {
      kind: "classification_failure",
      message: "Provider returned HTTP 500.",
    }, 3_000);
    expect(repeated?.failureDetail).toBeUndefined();

    const recovered = nextLocalAiConnectionCheck(failed, target, { kind: "connection_test_success", message: "Connected in 9 ms." }, 4_000);
    expect(recovered?.failureDetail).toBeUndefined();
  });

  it("treats provider contact (including content-level failures) as recovery", () => {
    const failed = check({ status: "failed", consecutiveFailures: 3 });
    const next = nextLocalAiConnectionCheck(failed, target, {
      kind: "provider_contact_ok",
      message: "AI classification returned no usable classifications for 5 unknown segments.",
    }, 2_000);

    expect(next?.status).toBe("connected");
    expect(next?.consecutiveFailures).toBe(0);
  });

  it("does not carry failure history across a provider or fingerprint change", () => {
    const failed = check({ status: "failed", consecutiveFailures: 5 });
    const next = nextLocalAiConnectionCheck(failed, { provider: "self_hosted", fingerprint: "fp-2" }, {
      kind: "classification_failure",
      message: "timed out",
    }, 2_000);

    expect(next?.provider).toBe("self_hosted");
    expect(next?.fingerprint).toBe("fp-2");
    expect(next?.consecutiveFailures).toBe(1);
  });
});

describe("isEstablishedLocalAiDisconnect", () => {
  it("requires a failed status confirmed by repeated probes", () => {
    expect(isEstablishedLocalAiDisconnect(null)).toBe(false);
    expect(isEstablishedLocalAiDisconnect(check({ status: "connected", consecutiveFailures: 0 }))).toBe(false);
    expect(isEstablishedLocalAiDisconnect(check({ status: "failed", consecutiveFailures: 1 }))).toBe(false);
    expect(isEstablishedLocalAiDisconnect(check({ status: "failed", consecutiveFailures: 2 }))).toBe(true);
  });
});

describe("cloud AI connection hysteresis", () => {
  it("does not surface a single transient classification failure", () => {
    const first = nextCloudAiConnectionCheck(null, {
      kind: "classification_transport_failure",
      message: "TypeError: Failed to fetch",
    }, 1_000);

    expect(first).toMatchObject({ issueKind: "network", consecutiveFailures: 1 });
    expect(isEstablishedCloudAiDisconnect(first)).toBe(false);
  });

  it("surfaces the second consecutive failure in one episode", () => {
    const first = nextCloudAiConnectionCheck(null, {
      kind: "classification_transport_failure",
      message: "TypeError: Failed to fetch",
    }, 1_000);
    const second = nextCloudAiConnectionCheck(first, {
      kind: "classification_transport_failure",
      message: "TypeError: Failed to fetch",
    }, 2_000);

    expect(second?.consecutiveFailures).toBe(2);
    expect(isEstablishedCloudAiDisconnect(second)).toBe(true);
  });

  it("clears the episode after real provider contact", () => {
    const failed = nextCloudAiConnectionCheck(null, {
      kind: "classification_transport_failure",
      message: "Provider unavailable",
    }, 1_000);

    expect(nextCloudAiConnectionCheck(failed, {
      kind: "provider_contact_ok",
      message: "Cloud classification completed.",
    }, 2_000)).toBeNull();
  });

  it("does not combine failures from separate ten-minute episodes", () => {
    const first = nextCloudAiConnectionCheck(null, {
      kind: "classification_transport_failure",
      message: "TypeError: Failed to fetch",
    }, 1_000);
    const later = nextCloudAiConnectionCheck(first, {
      kind: "classification_transport_failure",
      message: "TypeError: Failed to fetch",
    }, 1_000 + CLOUD_AI_FAILURE_EPISODE_MS + 1);

    expect(later?.consecutiveFailures).toBe(1);
    expect(isEstablishedCloudAiDisconnect(later)).toBe(false);
  });

  it("still confirms two failures that land exactly at the episode boundary", () => {
    const first = nextCloudAiConnectionCheck(null, {
      kind: "classification_transport_failure",
      message: "TypeError: Failed to fetch",
    }, 1_000);
    const second = nextCloudAiConnectionCheck(first, {
      kind: "classification_transport_failure",
      message: "TypeError: Failed to fetch",
    }, 1_000 + CLOUD_AI_FAILURE_EPISODE_MS);

    expect(second?.consecutiveFailures).toBe(2);
    expect(isEstablishedCloudAiDisconnect(second)).toBe(true);
  });
});

function check(overrides: Partial<LocalAiConnectionCheck>): LocalAiConnectionCheck {
  return {
    provider: "openrouter_byok",
    fingerprint: "fp-1",
    status: "connected",
    issueKind: null,
    message: "Connected in 100 ms.",
    checkedAt: 1_000,
    consecutiveFailures: 0,
    ...overrides,
  };
}

function openRouterSetup(openRouterApiKey: string): LocalAiSetupState {
  return {
    ...DEFAULT_LOCAL_AI_SETUP,
    provider: "openrouter_byok",
    openRouterApiKey,
  };
}

describe("direct provider connections", () => {
  const direct = (provider: "openai" | "anthropic", key: string): LocalAiSetupState => ({
    ...DEFAULT_LOCAL_AI_SETUP,
    provider,
    openaiApiKey: provider === "openai" ? key : "",
    anthropicApiKey: provider === "anthropic" ? key : "",
  });

  it("stays unconfigured until the active provider has a key, and ignores the other provider's key", () => {
    expect(localAiSetupFingerprint(direct("openai", ""))).toBeNull();
    expect(localAiSetupFingerprint({ ...direct("openai", ""), anthropicApiKey: "sk-ant-other" })).toBeNull();
  });

  it("changes with the key or model without exposing the key", () => {
    const first = localAiSetupFingerprint(direct("anthropic", "sk-ant-first-secret"));
    const second = localAiSetupFingerprint(direct("anthropic", "sk-ant-second-secret"));
    const otherModel = localAiSetupFingerprint({ ...direct("anthropic", "sk-ant-first-secret"), anthropicModel: "claude-sonnet-5" });
    expect(first).not.toBeNull();
    expect(new Set([first, second, otherModel]).size).toBe(3);
    expect(first).not.toContain("sk-ant-first-secret");
    expect(localAiSetupFingerprint(direct("openai", "sk-ant-first-secret"))).not.toBe(first);
  });

  it("labels the model with BYOK", () => {
    expect(localAiProviderLabel(direct("openai", "k"))).toMatch(/BYOK$/);
    expect(localAiProviderLabel(direct("anthropic", "k"))).toMatch(/BYOK$/);
  });
});
