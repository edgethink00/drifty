import type { DisplayLanguage, LocalizationController } from "./LocalizationContext";
import type { TranslationKey } from "./translations";
import {
  ENDPOINT_HTML_MESSAGE,
  ENDPOINT_NOT_FOUND_MESSAGE,
  ENDPOINT_NOT_OPENAI_MESSAGE,
  ENDPOINT_RATE_LIMITED_MESSAGE,
} from "../ai-connection/endpointFailure";

const AI_STATUS_TRANSLATION_KEYS = {
  "Cloud off": "settings.ai.status.cloudOff",
  "Sign-in needed": "settings.ai.status.signInNeeded",
  "Checking cloud": "settings.ai.status.checkingCloud",
  "Cloud trial available": "settings.ai.status.cloudTrialAvailable",
  "drifty Cloud needs attention": "settings.ai.status.cloudNeedsAttention",
  "drifty Cloud is connected": "settings.ai.status.cloudConnected",
  "Not configured": "settings.ai.status.notConfigured",
  Checking: "settings.ai.status.checking",
  "Trial available": "settings.ai.status.trialAvailable",
  "Needs attention": "settings.ai.status.needsAttention",
  Available: "settings.ai.status.available",
  "AI checking": "settings.ai.status.aiChecking",
  "AI not connected": "settings.ai.status.aiNotConnected",
  "Managed Local AI": "settings.ai.status.managedLocal",
  "Local AI": "settings.ai.status.local",
  Connected: "settings.ai.status.connected",
  "Connection issue": "settings.ai.status.connectionIssue",
  "Key issue": "settings.ai.status.keyIssue",
  "Credits needed": "settings.ai.status.creditsNeeded",
  "Access blocked": "settings.ai.status.accessBlocked",
  "Model unavailable": "settings.ai.status.modelUnavailable",
  "Rate limited": "settings.ai.status.rateLimited",
  "Provider unavailable": "settings.ai.status.providerUnavailable",
  Ready: "settings.ai.status.ready",
  Preparing: "settings.ai.status.preparing",
  Starting: "settings.ai.status.starting",
  Downloading: "settings.ai.status.downloading",
  "Download failed": "settings.ai.status.downloadFailed",
  "Model missing": "settings.ai.status.modelMissing",
  "Memory needed": "settings.ai.status.memoryNeeded",
  "Storage needed": "settings.ai.status.storageNeeded",
  "Runtime missing": "settings.ai.status.runtimeMissing",
  "Setup download failed": "settings.ai.status.runtimeDownloadFailed",
  "Port in use": "settings.ai.status.portInUse",
  "Start failed": "settings.ai.status.startFailed",
  // Two independent producers reach this table. The managed runtime resolver
  // emits "Issue" for an unclassified managed-local runtime error, while
  // `labelForIssueKind` emits "Provider error" for a provider HTTP failure.
  // They are different conditions and must not share a key.
  Issue: "settings.ai.status.issue",
  "Provider error": "settings.ai.status.providerError",
  "Plan check failed": "settings.ai.status.planCheckFailed",
  "Classification waiting": "settings.ai.status.classificationWaiting",
  "Classifying…": "settings.ai.status.classifying",
  "AI setup needed": "settings.ai.status.setupNeeded",
  "Open settings": "settings.ai.status.openSettings",
  "Pro inactive": "settings.ai.status.planInactive",
  "Trial ended": "settings.ai.status.trialEnded",
  "View plans": "settings.ai.status.viewPlans",
} as const satisfies Readonly<Record<string, TranslationKey>>;

export function localizeAiStatusLabel(value: string, t: LocalizationController["t"]): string {
  const key = AI_STATUS_TRANSLATION_KEYS[value as keyof typeof AI_STATUS_TRANSLATION_KEYS];
  if (key) return t(key);

  const remainingMatch = /^(\d[\d,]*) left$/u.exec(value);
  return remainingMatch ? t("settings.ai.status.remaining", { count: remainingMatch[1] }) : value;
}

export function localizeAiConnectionTestMessage(
  value: string,
  kind: "success" | "error",
  language: DisplayLanguage,
  t: LocalizationController["t"],
): string {
  if (language === "en") return value;

  const connectedMatch = /^Connected in ([\d,.]+) ms\.$/u.exec(value);
  if (connectedMatch) return t("settings.ai.connection.connectedIn", { latency: connectedMatch[1] });

  const cloudConnectedMatch = /^Cloud AI connected in ([\d,.]+) ms\.$/u.exec(value);
  if (cloudConnectedMatch) {
    return t("settings.ai.connection.cloudConnectedIn", {
      latency: cloudConnectedMatch[1],
    });
  }

  if (value === "Complete the selected provider settings before testing.") return t("settings.ai.connection.completeSettings");
  if (value === "Provider responded, but no assistant message was returned.") return t("settings.ai.connection.noAssistant");
  if (value === "Supabase is not configured.") return t("settings.ai.connection.supabaseMissing");
  if (/^drifty Cloud billing needs attention\.$/iu.test(value)) return t("settings.ai.connection.billingAttention");
  if (value === "Cloud AI connection test returned an invalid response.") return t("settings.ai.connection.invalidResponse");
  if (value === "Preview connection simulated.") return t("settings.ai.connection.previewSimulated");
  if (value === "OpenRouter rejected the API key.") return t("settings.ai.connection.openRouterKeyRejected");
  if (value === "OpenRouter credits are required.") return t("settings.ai.connection.openRouterCreditsRequired");
  if (value === "OpenRouter blocked this request.") return t("settings.ai.connection.openRouterAccessBlocked");
  if (value === "The selected OpenRouter model is unavailable.") return t("settings.ai.connection.openRouterModelUnavailable");
  if (value === "OpenRouter is rate limiting requests.") return t("settings.ai.connection.openRouterRateLimited");
  if (value === "OpenRouter has no available provider for this request.") return t("settings.ai.connection.openRouterUnavailable");
  if (value === ENDPOINT_HTML_MESSAGE) return t("settings.ai.connection.endpointHtml");
  if (value === ENDPOINT_NOT_OPENAI_MESSAGE) return t("settings.ai.connection.endpointNotOpenAi");
  if (value === ENDPOINT_NOT_FOUND_MESSAGE) return t("settings.ai.connection.endpointNotFound");
  if (value === ENDPOINT_RATE_LIMITED_MESSAGE) return t("settings.ai.connection.endpointRateLimited");
  const endpointServerMatch = /^The endpoint returned a server error \(HTTP (\d{3})\)\. /u.exec(value);
  if (endpointServerMatch) return t("settings.ai.connection.endpointServerError", { status: endpointServerMatch[1] });
  const endpointModelMatch = /^The endpoint does not have the model "(.+)"\. Use Fetch models to choose one it lists\.$/u.exec(value);
  if (endpointModelMatch) return t("settings.ai.connection.endpointModelMissing", { model: endpointModelMatch[1] });
  const endpointDetailMatch = /^The endpoint returned HTTP (\d{3}|unknown): (.+)$/su.exec(value);
  if (endpointDetailMatch) return t("settings.ai.connection.endpointHttpDetail", { status: endpointDetailMatch[1], detail: endpointDetailMatch[2] });

  const providerHttpMatch = /^Provider returned HTTP (.+)\.$/u.exec(value);
  if (providerHttpMatch) {
    const status = providerHttpMatch[1];
    return t(status === "401" || status === "403" ? "settings.ai.connection.authFailed" : "settings.ai.connection.providerHttp", { status });
  }

  return t(
    kind === "error" ? "settings.ai.connection.errorDetail" : "settings.ai.connection.successDetail",
    { detail: value },
  );
}
