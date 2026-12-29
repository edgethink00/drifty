import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActivitySegment } from "@drifty/domain";

import { trackerClient } from "../../lib/api/trackerClient";
import { DEFAULT_AI_PRIVACY_REQUEST_SETTINGS } from "../settings/aiPrivacyRequestSettings";
import { buildClassificationMemoryContext, memoryContextForItems } from "./classificationMemoryContext";

vi.mock("./livingSoul", async (original) => ({
  ...await original<typeof import("./livingSoul")>(),
  resolveLivingSoulForClassification: async () => ({
    ownerId: "fixture", scope: "fixture", document: { contextualPriors: [] },
    promptContext: { revision: 1, declared: { workActivities: [], workDomain: null, purpose: null }, learnedWorkSupport: [], learnedDrift: [], ambiguities: [] },
  }),
}));

const segment = (id: string, appName: string) => ({
  id, appName, startedAt: "2026-04-06T09:00:00.000Z", endedAt: "2026-04-06T09:05:00.000Z", durationSeconds: 300, platform: "macos", source: "fixture",
}) as unknown as ActivitySegment;
const items = [segment("orbit", "Orbit"), segment("notes", "Notes")];
const build = (workProfile = true) => buildClassificationMemoryContext({
  items, contextSegments: items, useLocalFallback: true, observePassiveLearning: false,
  privacySettings: { ...DEFAULT_AI_PRIVACY_REQUEST_SETTINGS, optional: { ...DEFAULT_AI_PRIVACY_REQUEST_SETTINGS.optional, workProfile } },
});

describe("calendar corrections in the classification request", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("reach the request about that app and no other", async () => {
    vi.spyOn(trackerClient, "getClassificationCorrections").mockResolvedValue([
      { surface: "Orbit", category: "workspace", productivity: "focus", count: 4, lastCorrectedAt: "2026-04-06T08:00:00.000Z" },
    ]);
    const context = await build();
    const sentence = "The user corrected Orbit to workspace, focus on 4 records. Do the same unless its title clearly shows another purpose.";
    expect(memoryContextForItems(context, ["orbit"]).soul?.learnedWorkSupport.map((item) => item.summary)).toEqual([sentence]);
    expect(memoryContextForItems(context, ["notes"]).soul?.learnedWorkSupport).toEqual([]);
  });

  it("does not stop classification when the history cannot be read, and stays home when the profile is not shared", async () => {
    const read = vi.spyOn(trackerClient, "getClassificationCorrections").mockRejectedValue(new Error("busy"));
    expect((await build()).soul?.learnedWorkSupport).toEqual([]);
    read.mockClear();
    expect((await build(false)).soul).toBeNull();
    expect(read).not.toHaveBeenCalled();
  });
});
