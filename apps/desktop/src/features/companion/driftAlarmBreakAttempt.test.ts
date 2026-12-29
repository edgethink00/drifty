import { describe, expect, it } from "vitest";
import type { ActivitySegment, ClassificationOptions } from "@drifty/domain";
import { buildBreakRecoveryAttempt, buildBreakSnooze, resolveBreakRecoveryOutcome } from "./driftAlarmBreakAttempt";
import type { DriftAlarmCandidate } from "./driftAlarmData";
import type { DriftAlarmEvent, DriftAlarmFocusTarget } from "./driftAlarmEvent";
import type { DriftAlarmBreakAttempt } from "./driftAlarmRecoveryTypes";

function activitySegment(overrides: Partial<ActivitySegment> = {}): ActivitySegment {
  return {
    id: "segment-1",
    startedAt: "2026-08-16T09:55:00.000Z",
    endedAt: "2026-08-16T10:00:00.000Z",
    durationSeconds: 300,
    appName: "Chrome",
    bundleId: null,
    siteDomain: null,
    platform: "macos",
    source: "nsworkspace",
    ...overrides,
  };
}

function focusTarget(overrides: Partial<DriftAlarmFocusTarget> = {}): DriftAlarmFocusTarget {
  return {
    targetId: "app:com.microsoft.VSCode",
    label: "VS Code",
    detail: "Recent focus app",
    appName: "Code",
    bundleId: "com.microsoft.VSCode",
    browserName: null,
    siteDomain: null,
    siteTitle: null,
    siteUrl: null,
    iconSrc: null,
    ...overrides,
  };
}

function baseEventFields() {
  const focusTargets: readonly DriftAlarmFocusTarget[] = [];
  const breakOptions: readonly number[] = [5, 15, 30, 60];
  return {
    id: "alarm-1",
    contextLabel: "Example",
    driftDurationLabel: "5 minutes",
    driftDurationSeconds: 300,
    preservedFocusStrikeLabel: "10-minute",
    preservedFocusStrikeSeconds: 600,
    generatedAt: "2026-08-16T10:00:00.000Z",
    breakOptions,
    focusTargets,
    sourceSiteDomain: "example.com",
    sourceAppName: "Browser",
    sourceIconSrc: null,
    sourceSegmentId: null,
  };
}

function driftAlarmEvent(overrides: {
  id?: string;
  contextLabel?: string;
  sourceSegmentId?: string | null;
  focusTargets?: readonly DriftAlarmFocusTarget[];
} = {}): DriftAlarmEvent {
  return {
    ...baseEventFields(),
    id: overrides.id ?? "alarm-1",
    contextLabel: overrides.contextLabel ?? "Example",
    focusTargets: overrides.focusTargets ?? [],
    sourceSegmentId: overrides.sourceSegmentId ?? null,
    mode: "drift",
    breakReturn: null,
  };
}

function breakReturnAlarmEvent(overrides: {
  pausedFromLabel: string;
  contextLabel?: string;
  sourceSegmentId?: string | null;
  focusTargets?: readonly DriftAlarmFocusTarget[];
}): DriftAlarmEvent {
  return {
    ...baseEventFields(),
    contextLabel: overrides.contextLabel ?? "Break return context",
    focusTargets: overrides.focusTargets ?? [],
    sourceSegmentId: overrides.sourceSegmentId ?? null,
    mode: "break_return",
    breakReturn: {
      breakDurationMinutes: 15,
      breakDurationLabel: "15m",
      pausedFromLabel: overrides.pausedFromLabel,
      nextFocusLabel: "VS Code",
    },
  };
}

function breakAttempt(overrides: Partial<DriftAlarmBreakAttempt> = {}): DriftAlarmBreakAttempt {
  return {
    attemptId: "alarm-1:15:1786874400000",
    alarmId: "alarm-1",
    mode: "drift",
    minutes: 15,
    breakStartedAt: "2026-08-16T10:00:00.000Z",
    breakEndsAt: "2026-08-16T10:15:00.000Z",
    assessmentEndsAt: "2026-08-16T10:25:00.000Z",
    source: {
      kind: "site",
      key: "youtube.com",
      label: "YouTube",
      category: "entertainment",
    },
    ...overrides,
  };
}

function driftCandidate(overrides: Partial<DriftAlarmCandidate> = {}): DriftAlarmCandidate {
  const segment = overrides.segment ?? activitySegment({ id: "candidate-segment", siteDomain: "youtube.com" });
  const category = overrides.category ?? "entertainment";
  return {
    alertKey: "alert-1",
    episodeKey: "episode-1",
    driftDurationSeconds: 300,
    category,
    classification: {
      category,
      productivity: "drift",
      surface: "browser",
      source: "domain-db",
      confidence: 0.9,
      reason: "Matched domain",
    },
    segment,
    sourceSegmentId: segment.id,
    ...overrides,
  };
}

describe("buildBreakRecoveryAttempt", () => {
  it("records the break window and resolves a site source from the event segment", () => {
    const classificationOptions: ClassificationOptions = {
      rules: [{
        targetKind: "site",
        targetValue: "example.com",
        category: "learning",
        productivity: "focus",
      }],
    };

    const attempt = buildBreakRecoveryAttempt({
      action: { type: "start_break", minutes: 15 },
      event: driftAlarmEvent({ id: "alarm-42", sourceSegmentId: " segment-1 " }),
      segments: [activitySegment({
        id: "segment-1",
        siteDomain: "  Example.COM  ",
        appName: "Chrome",
      })],
      classificationOptions,
      startedAtMs: 1_786_874_400_000,
    });

    expect(attempt).toEqual({
      attemptId: "alarm-42:15:1786874400000",
      alarmId: "alarm-42",
      mode: "drift",
      minutes: 15,
      breakStartedAt: "2026-08-16T10:00:00.000Z",
      breakEndsAt: "2026-08-16T10:15:00.000Z",
      assessmentEndsAt: "2026-08-16T10:25:00.000Z",
      source: {
        kind: "site",
        key: "example.com",
        label: "Example.COM",
        category: "learning",
      },
    });
  });

  it("uses the trimmed bundle id as the key for an app source", () => {
    const attempt = buildBreakRecoveryAttempt({
      action: { type: "start_break", minutes: 5 },
      event: driftAlarmEvent({ sourceSegmentId: "segment-app" }),
      segments: [activitySegment({
        id: "segment-app",
        appName: "  Example App  ",
        bundleId: "  com.Example.App  ",
        classification: {
          category: "workspace",
          productivity: "focus",
          source: "manual",
          confidence: 1,
        },
      })],
      startedAtMs: 1_786_874_400_000,
    });

    expect(attempt.source).toEqual({
      kind: "app",
      key: "com.example.app",
      label: "Example App",
      category: "workspace",
    });
  });

  it("falls back to the app name when a segment has no bundle id", () => {
    const attempt = buildBreakRecoveryAttempt({
      action: { type: "start_break", minutes: 5 },
      event: driftAlarmEvent({ sourceSegmentId: "segment-app" }),
      segments: [activitySegment({
        id: "segment-app",
        appName: "  Notion  ",
        bundleId: "   ",
        classification: {
          category: "utility",
          productivity: "neutral",
          source: "manual",
          confidence: 1,
        },
      })],
      startedAtMs: 1_786_874_400_000,
    });

    expect(attempt.source).toEqual({
      kind: "app",
      key: "notion",
      label: "Notion",
      category: "utility",
    });
  });

  it("labels an unidentified app source as Unknown app", () => {
    const attempt = buildBreakRecoveryAttempt({
      action: { type: "start_break", minutes: 5 },
      event: driftAlarmEvent({ sourceSegmentId: "segment-app" }),
      segments: [activitySegment({
        id: "segment-app",
        appName: "   ",
        bundleId: null,
      })],
      startedAtMs: 1_786_874_400_000,
    });

    expect(attempt.source).toEqual({
      kind: "app",
      key: "unknown app",
      label: "Unknown app",
      category: "unknown",
    });
  });

  it("falls back to the event context label when the source segment is absent", () => {
    const attempt = buildBreakRecoveryAttempt({
      action: { type: "start_break", minutes: 5 },
      event: driftAlarmEvent({
        contextLabel: "  YouTube  ",
        sourceSegmentId: "missing-segment",
      }),
      segments: [activitySegment({ id: "other-segment" })],
      startedAtMs: 1_786_874_400_000,
    });

    expect(attempt.source).toEqual({
      kind: "context",
      key: "youtube",
      label: "YouTube",
      category: null,
    });
  });

  it("uses This drift when the event has no context label", () => {
    const attempt = buildBreakRecoveryAttempt({
      action: { type: "start_break", minutes: 5 },
      event: driftAlarmEvent({
        contextLabel: "   ",
        sourceSegmentId: "   ",
      }),
      segments: [],
      startedAtMs: 1_786_874_400_000,
    });

    expect(attempt.source).toEqual({
      kind: "context",
      key: "this drift",
      label: "This drift",
      category: null,
    });
  });

  it("preserves the mode of a break-return alarm", () => {
    const attempt = buildBreakRecoveryAttempt({
      action: { type: "start_break", minutes: 5 },
      event: breakReturnAlarmEvent({ pausedFromLabel: "youtube.com" }),
      segments: [],
      startedAtMs: 1_786_874_400_000,
    });

    expect(attempt.mode).toBe("break_return");
    expect(attempt.minutes).toBe(5);
  });
});

describe("buildBreakSnooze", () => {
  it("keeps the attempt and pauses until the break ends", () => {
    const focusTargets = [focusTarget()];
    const attempt = breakAttempt();
    const snooze = buildBreakSnooze({
      attempt,
      event: driftAlarmEvent({ contextLabel: "youtube.com", focusTargets }),
    });

    expect(snooze).toEqual({
      ...attempt,
      untilMs: 1_786_875_300_000,
      pausedFromLabel: "youtube.com",
      focusTargets,
    });
  });

  it("uses This drift when a drift alarm has no context label", () => {
    const snooze = buildBreakSnooze({
      attempt: breakAttempt(),
      event: driftAlarmEvent({ contextLabel: "" }),
    });

    expect(snooze.pausedFromLabel).toBe("This drift");
  });

  it("uses the paused-from label from a break-return alarm", () => {
    const snooze = buildBreakSnooze({
      attempt: breakAttempt({ mode: "break_return" }),
      event: breakReturnAlarmEvent({
        pausedFromLabel: "YouTube",
        contextLabel: "ignored",
      }),
    });

    expect(snooze.pausedFromLabel).toBe("YouTube");
  });
});

describe("resolveBreakRecoveryOutcome", () => {
  it("reports the same drift continuing when the candidate source matches", () => {
    const attempt = breakAttempt({
      source: {
        kind: "site",
        key: "youtube.com",
        label: "YouTube",
        category: "entertainment",
      },
    });
    const candidate = driftCandidate({
      segment: activitySegment({ id: "candidate", siteDomain: "  YouTube.COM  " }),
    });

    expect(resolveBreakRecoveryOutcome({
      attempt,
      driftCandidate: candidate,
      nowMs: 1_786_875_300_000,
    })).toBe("same_drift_continued");
  });

  it("matches app sources by bundle id regardless of case", () => {
    const attempt = breakAttempt({
      source: {
        kind: "app",
        key: "com.example.app",
        label: "Example App",
        category: "workspace",
      },
    });
    const candidate = driftCandidate({
      segment: activitySegment({
        id: "candidate",
        appName: "Example App",
        bundleId: " COM.EXAMPLE.APP ",
      }),
      category: "workspace",
    });

    expect(resolveBreakRecoveryOutcome({
      attempt,
      driftCandidate: candidate,
      nowMs: 1_786_875_300_000,
    })).toBe("same_drift_continued");
  });

  it("matches a context source by its normalized label", () => {
    const attempt = breakAttempt({
      source: {
        kind: "context",
        key: "youtube.com",
        label: "YouTube.com",
        category: null,
      },
    });
    const candidate = driftCandidate({
      segment: activitySegment({ id: "candidate", siteDomain: "youtube.com" }),
    });

    expect(resolveBreakRecoveryOutcome({
      attempt,
      driftCandidate: candidate,
      nowMs: 1_786_875_300_000,
    })).toBe("same_drift_continued");
  });

  it("reports drift shifted when the candidate source differs", () => {
    const attempt = breakAttempt();
    const candidate = driftCandidate({
      segment: activitySegment({ id: "candidate", siteDomain: "x.com" }),
    });

    expect(resolveBreakRecoveryOutcome({
      attempt,
      driftCandidate: candidate,
      nowMs: 1_786_875_300_000,
    })).toBe("drift_shifted");
  });

  it("reports continued drift even after the assessment window has ended", () => {
    const attempt = breakAttempt();
    const candidate = driftCandidate({
      segment: activitySegment({ id: "candidate", siteDomain: "youtube.com" }),
    });

    expect(resolveBreakRecoveryOutcome({
      attempt,
      driftCandidate: candidate,
      nowMs: 1_786_875_900_000,
    })).toBe("same_drift_continued");
  });

  it("stays unresolved one millisecond before the assessment window closes", () => {
    expect(resolveBreakRecoveryOutcome({
      attempt: breakAttempt(),
      driftCandidate: null,
      nowMs: 1_786_875_899_999,
    })).toBeNull();
  });

  it("reports recovery from the exact assessment deadline onward", () => {
    const attempt = breakAttempt();

    expect(resolveBreakRecoveryOutcome({
      attempt,
      driftCandidate: null,
      nowMs: 1_786_875_900_000,
    })).toBe("recovered");
    expect(resolveBreakRecoveryOutcome({
      attempt,
      driftCandidate: null,
      nowMs: 1_786_875_900_001,
    })).toBe("recovered");
  });
});
