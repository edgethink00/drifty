import type { ScreenContextStatus } from "@drifty/domain";
import type { MemoryStatus } from "../screen-context/memoryWire";

export type StartReadIssue = "recording" | "wiki" | null;
type Stage = "capture" | "extract" | "page";
type State = "wait" | "active" | "stopped";
type Action = "recording" | "accessibility" | "ai" | "check";

export function memoryStartProgress(
  status: MemoryStatus,
  capture: ScreenContextStatus | null,
  readIssue: StartReadIssue,
  now: number,
) {
  const progress = <Message extends string>(stage: Stage, state: State, message: Message, action?: Action) =>
    ({ stage, state, message, action });
  const diagnostics = status.diagnostics;
  const fresh = diagnostics && diagnostics.as_of_ms >= now - 15_000 && diagnostics.as_of_ms <= now + 5_000;
  const processingStage = fresh && diagnostics.facts > 0 ? "page" : "extract";

  if (status.trackingPaused || capture?.globalPaused) {
    return progress("capture", "stopped", "trackingPaused");
  }
  if (capture?.screenRecordingGranted === false || capture?.lastFailure === "permission" || capture?.resumeBlock === "permission") {
    return progress("capture", "stopped", "recordingPermission", "recording");
  }
  if (capture?.lastFailure === "accessibility_permission") {
    return progress("capture", "stopped", "accessibility", "accessibility");
  }
  if (capture?.lastFailure === "storage" || capture?.resumeBlock === "storage") {
    return progress("capture", "stopped", "storage", "recording");
  }
  if (capture?.resumeBlock === "tracker") {
    return progress("capture", "stopped", "tracker", "recording");
  }
  if (capture?.resumeBlock === "exclusions") {
    return progress("capture", "stopped", "exclusionsUnavailable", "recording");
  }
  if (readIssue === "recording" || capture?.paused || capture?.preferences.enabled === false) {
    return progress("capture", "stopped", "recordingStopped", "recording");
  }

  const schedule = capture?.sampleSchedule;
  const latestGate = schedule && schedule.checkedAgeSeconds <= 5 ? schedule : undefined;
  const recentDispatch = capture && schedule?.dispatchAgeSeconds !== undefined
    && schedule.dispatchAgeSeconds <= capture.preferences.intervalSeconds + 5 ? schedule.dispatch : undefined;
  if (capture?.captureEnabled === false && status.sources === 0 && processingStage === "extract" && latestGate?.gate === "ready"
    && (recentDispatch?.result === "exclusions_unavailable"
      || (recentDispatch?.result === "rejected" && recentDispatch.reason === "exclusions_unavailable"))) {
    return progress("capture", "stopped", "exclusionsUnavailable", "recording");
  }

  if (status.error === "memory_credentials_required"
    || (status.credentials && !status.credentials.cloud && !status.credentials.anthropic)) {
    return progress(processingStage, "stopped", "connection", "ai");
  }
  if (status.error || readIssue === "wiki") {
    return progress(processingStage, "stopped", "unavailable", "check");
  }
  if (fresh && diagnostics.phase === "unavailable") {
    return progress(processingStage, "stopped", "unavailable", "check");
  }
  if (!fresh) {
    return progress("capture", "wait", "checking", "check");
  }

  switch (status.route?.error) {
    case "sign_in_required": return progress(processingStage, "stopped", "signIn", "ai");
    case "full_account_required":
    case "plan_required":
    case "credits_exhausted": return progress(processingStage, "stopped", "cloudAccess", "ai");
    case "key_rejected": return progress(processingStage, "stopped", "keyRejected", "ai");
    case "memory_hourly_limit":
    case "memory_daily_limit": return progress(processingStage, "wait", "limit");
  }

  if (status.sources === 0 && processingStage === "extract") {
    if (capture?.lastFailure === "capture_retrying") return progress("capture", "wait", "captureRetrying");
    if (latestGate?.gate === "idle") return progress("capture", "wait", "idle");
    if (latestGate?.gate === "session_inactive") return progress("capture", "wait", "sessionInactive");
    if (latestGate?.gate === "session_settling") return progress("capture", "wait", "sessionSettling");
    if (capture?.captureEnabled === false || (capture?.lastFailure && !["excluded", "no_text"].includes(capture.lastFailure))) {
      return progress("capture", "stopped", "captureUnavailable", "recording");
    }
    if (capture?.lastAcceptedAtMs != null || capture?.lastFailure === "no_text") {
      return progress("capture", "wait", "unreadable");
    }
    return progress("capture", "wait", "waitingForScreen", "recording");
  }

  if (status.route?.embedding === "failed") return progress(processingStage, "stopped", "modelFailed", "check");
  if (status.route?.embedding === "loading") return progress(processingStage, "wait", "modelLoading");
  if (diagnostics.phase === "limited") return progress(processingStage, "wait", "limit");
  if (status.route?.error === "provider_busy" && (diagnostics.phase === "retrying" || status.wikiProgress?.waiting)) {
    return progress(processingStage, "wait", "providerBusy");
  }

  if (processingStage === "page") {
    if (status.wikiProgress?.running) return progress("page", "active", "writing");
    if (status.wikiProgress?.waiting) return progress("page", "wait", "pageQueued");
    if (status.wikiProgress?.errors) return progress("page", "stopped", "pageFailed", "check");
    return progress("page", "wait", "noPage");
  }
  if (diagnostics.phase === "extracting") return progress("extract", "active", "extracting");
  if (diagnostics.phase === "retrying") return progress("extract", "wait", "extractRetrying");
  if (diagnostics.phase === "failed") return progress("extract", "stopped", "extractFailed", "check");
  if (diagnostics.phase === "pending") return progress("extract", "wait", "extractQueued");
  return progress("extract", "wait", "noFacts");
}

export type StartProgressMessage = ReturnType<typeof memoryStartProgress>["message"];
