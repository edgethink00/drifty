import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { diagnosticCode, projectFeedbackDiagnostics } from "./feedbackDiagnosticsProjection";

describe("screen capture feedback diagnostics", () => {
  it("preserves the stable permission and retry states and the reason for the latest drop across both projections", () => {
    for (const [recovery, reason, stage] of [
      ["accessibility_permission", "accessibility_permission", "capture"],
      ["capture_retrying", "deadline", "preparation"],
      ["capture_retrying", "capture_service", "capture"],
      ["capture_retrying", "excluded", "capture"],
    ]) {
      const retryCause = recovery === "capture_retrying" ? "deadline" : null;
      const screen = { accepted: 0, dropped: 18, lastFailure: recovery, recovery, retryCause, lastDrop: { reason, stage } };
      const desktop = projectFeedbackDiagnostics({ screen });
      expect(desktop?.screen).toEqual(screen);
      expect(projectFeedbackDiagnostics(desktop)?.screen).toEqual(screen);
    }
  });

  it("keeps the screen fields limited to their own fixed vocabulary", () => {
    const result = projectFeedbackDiagnostics({ screen: {
      lastFailure: "deadline:storage",
      recovery: "openai",
      lastDrop: { reason: "private screen title", stage: "unknown_stage", text: "private OCR" },
      screenRecordingGranted: false,
      allowedApps: ["private app"],
    } });
    expect(result?.screen).toEqual({
      lastFailure: "other", recovery: "other", lastDrop: { reason: "other", stage: "other" }, screenRecordingGranted: false,
    });
  });
});

// A diagnostic reaches feedback only when it is on the allowlist; any other
// code collapses to "other" and hides why a Windows close was refused.
describe("Windows browser automation diagnostics", () => {
  it("keeps every windows_uia code the native code returns", () => {
    const nativeRoot = fileURLToPath(new URL("../../../src-tauri/src/", import.meta.url));
    const codes = new Set<string>();
    for (const file of readdirSync(nativeRoot, { recursive: true, encoding: "utf8" })) {
      if (!file.endsWith(".rs")) continue;
      for (const [, code] of readFileSync(nativeRoot + file, "utf8").matchAll(/"(windows_uia_[a-z_]+)"/g)) {
        codes.add(code);
      }
    }
    expect(codes.size).toBeGreaterThan(20);
    expect([...codes].filter((code) => diagnosticCode(code) !== code)).toEqual([]);
  });
});
