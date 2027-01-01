// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ClassificationRule, ClassificationRuleInput } from "@drifty/domain";
import { trackerClient } from "../../lib/api/trackerClient";
import { confirmTrackerDatabaseRead, TrackerInvokeError } from "../../lib/api/trackerErrors";
import type { LocalizationController } from "../localization/LocalizationContext";
import { useClassificationRulesController } from "./useClassificationRulesController";

afterEach(() => vi.restoreAllMocks());

describe("classification rule read recovery", () => {
  const unavailable = new TrackerInvokeError("get_classification_rules", "tracker_database_unavailable");
  const storedRule: ClassificationRule = {
    id: "stored-rule", targetKind: "site", targetValue: "example.com", matchScope: "surface",
    detailKind: null, detailValue: null, category: "workspace", productivity: "focus",
    confidence: 1, enabled: true, createdAt: "2026-10-01", updatedAt: "2026-10-01",
  };

  function renderRules() {
    vi.useFakeTimers();
    const refresh = vi.fn().mockResolvedValue(undefined);
    return renderHook(({ managerOpen }) => useClassificationRulesController({
      managerOpen,
      t: (key) => key,
      onRefreshSelectedDay: refresh,
    }), { initialProps: { managerOpen: false } });
  }

  afterEach(() => vi.useRealTimers());

  it("restores saved rules after the tracker becomes available without opening Settings", async () => {
    const read = vi.spyOn(trackerClient, "getClassificationRules")
      .mockRejectedValueOnce(unavailable)
      .mockResolvedValue([storedRule]);
    const { result } = renderRules();
    await act(async () => vi.advanceTimersByTimeAsync(14_999));
    expect(read).toHaveBeenCalledOnce();
    expect(result.current.classificationRulesLoading).toBe(false);
    expect(result.current.classificationRulesError).toBe(unavailable.message);

    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(read).toHaveBeenCalledTimes(2);
    expect(result.current.classificationRules).toEqual([storedRule]);
    expect(result.current.classificationRulesError).toBeNull();
  });

  it("restores saved rules when readiness returns after the first retry", async () => {
    const read = vi.spyOn(trackerClient, "getClassificationRules")
      .mockRejectedValueOnce(unavailable)
      .mockRejectedValueOnce(unavailable)
      .mockResolvedValue([storedRule]);
    const { result } = renderRules();

    await act(async () => vi.advanceTimersByTimeAsync(17_000));
    expect(read).toHaveBeenCalledTimes(2);
    expect(result.current.classificationRulesError).toBe(unavailable.message);

    await act(async () => vi.advanceTimersByTimeAsync(13_000));
    expect(read).toHaveBeenCalledTimes(3);
    expect(result.current.classificationRules).toEqual([storedRule]);
    expect(result.current.classificationRulesError).toBeNull();
  });

  it.each([
    { error: unavailable, attempts: 3 },
    { error: new Error("Permission denied"), attempts: 1 },
  ])("bounds automatic reads to $attempts for $error.message", async ({ error, attempts }) => {
    const read = vi.spyOn(trackerClient, "getClassificationRules").mockRejectedValue(error);
    const { result } = renderRules();
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(read).toHaveBeenCalledTimes(attempts);
    expect(result.current.classificationRulesError).toBe(error.message);
  });

  it.each([
    { error: unavailable, attempts: 3 },
    { error: new TrackerInvokeError("get_classification_rules", "tracker returned an error: disk I/O error"), attempts: 3 },
    { error: new TrackerInvokeError("get_classification_rules", "tracker serve request timed out after 30s"), attempts: 1 },
  ])("reads rules once more after giving up when the tracker answers again: $error.message", async ({ error, attempts }) => {
    const read = vi.spyOn(trackerClient, "getClassificationRules").mockRejectedValue(error);
    const { result } = renderRules();
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(read).toHaveBeenCalledTimes(attempts);

    await act(async () => confirmTrackerDatabaseRead(performance.now()));
    expect(read).toHaveBeenCalledTimes(attempts + 1);
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    await act(async () => confirmTrackerDatabaseRead(performance.now()));
    expect(read).toHaveBeenCalledTimes(attempts + 1);
    expect(result.current.classificationRulesError).toBe(error.message);
  });

  it("cancels the pending retry when opening the rules manager already loaded the rules", async () => {
    const read = vi.spyOn(trackerClient, "getClassificationRules")
      .mockRejectedValueOnce(unavailable)
      .mockResolvedValue([storedRule]);
    const { result, rerender } = renderRules();
    await act(async () => vi.advanceTimersByTimeAsync(1));
    rerender({ managerOpen: true });
    await act(async () => vi.advanceTimersByTimeAsync(30_000));
    expect(read).toHaveBeenCalledTimes(2);
    expect(result.current.classificationRules).toEqual([storedRule]);
  });

  it("drops an older response after a later read has loaded the rules", async () => {
    let rejectFirstRead!: (error: Error) => void;
    const firstRead = new Promise<ClassificationRule[]>((_, reject) => { rejectFirstRead = reject; });
    const read = vi.spyOn(trackerClient, "getClassificationRules")
      .mockReturnValueOnce(firstRead)
      .mockResolvedValue([storedRule]);
    const { result, rerender } = renderRules();
    rerender({ managerOpen: true });
    await act(async () => {
      rejectFirstRead(unavailable);
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(read).toHaveBeenCalledTimes(2);
    expect(result.current.classificationRules).toEqual([storedRule]);
    expect(result.current.classificationRulesError).toBeNull();
  });

  it("does not retry after unmount", async () => {
    const read = vi.spyOn(trackerClient, "getClassificationRules").mockRejectedValue(unavailable);
    const { unmount } = renderRules();
    await act(async () => vi.advanceTimersByTimeAsync(1));
    unmount();
    await act(async () => vi.advanceTimersByTimeAsync(30_000));
    expect(read).toHaveBeenCalledOnce();
  });

  it("cancels the pending retry when a rule is deleted", async () => {
    const read = vi.spyOn(trackerClient, "getClassificationRules")
      .mockRejectedValueOnce(unavailable)
      .mockResolvedValue([]);
    const remove = vi.spyOn(trackerClient, "deleteClassificationRule").mockResolvedValue({ deleted: 1 });
    const { result } = renderRules();
    await act(async () => vi.advanceTimersByTimeAsync(1));
    await act(() => result.current.handleDeleteClassificationRule(storedRule));
    await act(async () => vi.advanceTimersByTimeAsync(30_000));
    expect(remove).toHaveBeenCalledExactlyOnceWith(storedRule.id);
    expect(read).toHaveBeenCalledTimes(2);
    expect(result.current.classificationRules).toEqual([]);
    expect(result.current.classificationRuleMessage).toBe("classification.rules.removed");
  });
});

describe("saved rule toggle identity", () => {
  it.each([
    ["::1", "http://::1:3000/work"],
    ["example.com", "https://example.com/work"],
  ])("disables %s without losing the stored rule ID or rewriting its URL", async (targetValue, detailValue) => {
    const rule: ClassificationRule = { id: "saved-rule", targetKind: "site", targetValue,
      matchScope: "detail", detailKind: "siteUrl", detailValue, category: "workspace",
      productivity: "focus", confidence: 1, enabled: true, createdAt: "2026-10-01", updatedAt: "2026-10-01" };
    const disabled = { ...rule, enabled: false };
    const save = vi.spyOn(trackerClient, "saveClassificationRule").mockResolvedValue(disabled);
    const apply = vi.spyOn(trackerClient, "applyClassificationRules").mockResolvedValue({ appliedCount: 0, matchedCount: 0, skippedCount: 0 });
    vi.spyOn(trackerClient, "getClassificationRules").mockResolvedValue([disabled]);
    const refresh = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useClassificationRulesController({ managerOpen: false,
      t: ((key: string) => key) as LocalizationController["t"], onRefreshSelectedDay: refresh }));
    await act(() => result.current.handleToggleClassificationRule(rule, false));
    expect(save).toHaveBeenCalledWith({ id: rule.id, targetKind: "site", targetValue, matchScope: "detail",
      detailKind: "siteUrl", detailValue, category: "workspace", productivity: "focus", confidence: 1, enabled: false });
    expect(apply).toHaveBeenCalledOnce();
    expect(refresh).toHaveBeenCalledOnce();
    expect(result.current.classificationRules).toEqual([disabled]);
    expect(result.current.classificationRulesError).toBeNull();
  });
});


describe("rule target validation", () => {
  it("keeps empty-normalized site/app targets away from the tracker and permits a corrected save", async () => {
    const valid: ClassificationRuleInput = { targetKind: "site", targetValue: "example.com", category: "workspace", productivity: "focus", enabled: true };
    const saved: ClassificationRule = { ...valid, id: "valid-rule", matchScope: "surface", detailKind: null,
      detailValue: null, confidence: 1, enabled: true, createdAt: "2026-10-15", updatedAt: "2026-10-15" };
    const save = vi.spyOn(trackerClient, "saveClassificationRule").mockResolvedValue(saved);
    const apply = vi.spyOn(trackerClient, "applyClassificationRules").mockResolvedValue({ appliedCount: 0, matchedCount: 0, skippedCount: 0 });
    vi.spyOn(trackerClient, "getClassificationRules").mockResolvedValue([]);
    const refresh = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useClassificationRulesController({ managerOpen: false,
      t: ((key: string) => key) as LocalizationController["t"], onRefreshSelectedDay: refresh }));
    for (const invalid of [
      { ...valid, targetValue: "www.www.." },
      { ...valid, targetValue: "." },
      { ...valid, targetValue: "   " },
      { ...valid, targetKind: "app" as const, targetValue: " \t " },
    ]) {
      await act(async () => expect(await result.current.saveClassificationRule(invalid)).toBe(false));
      expect(result.current.classificationRulesError).toBe("classification.rules.addRowDescription");
      expect(result.current.classificationRuleSavingKind).toBeNull();
    }
    expect(save).not.toHaveBeenCalled();
    expect(apply).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    await act(async () => expect(await result.current.saveClassificationRule(valid)).toBe(true));
    expect(save).toHaveBeenCalledExactlyOnceWith(valid);
    expect(apply).toHaveBeenCalledOnce();
    expect(refresh).toHaveBeenCalledOnce();
    expect(result.current.classificationRulesError).toBeNull();
  });
});

describe("saved rule result", () => {
  const input: ClassificationRuleInput = { targetKind: "site", targetValue: "youtube.com", category: "learning", productivity: "focus", enabled: true };
  const saved: ClassificationRule = { ...input, id: "youtube", matchScope: "surface", detailKind: null, detailValue: null,
    confidence: 1, enabled: true, createdAt: "2026-10-16", updatedAt: "2026-10-16" };
  function setup() {
    vi.spyOn(trackerClient, "saveClassificationRule").mockImplementation(async (next) => ({ ...saved, enabled: next.enabled ?? true }));
    // Applying re-runs every enabled rule, so its totals include another rule's 6 records.
    vi.spyOn(trackerClient, "applyClassificationRules").mockResolvedValue({ matchedCount: 25, appliedCount: 24, skippedCount: 1 });
    vi.spyOn(trackerClient, "getClassificationRules").mockResolvedValue([saved]);
    const preview = vi.spyOn(trackerClient, "previewClassificationRule").mockResolvedValue({ matchedCount: 18, matchedSeconds: 21000, manualCount: 1 });
    const { result } = renderHook(() => useClassificationRulesController({ managerOpen: false,
      t: ((key: string) => key) as LocalizationController["t"], onRefreshSelectedDay: vi.fn().mockResolvedValue(undefined) }));
    return { preview, result };
  }

  it("reports the records the saved rule itself took, as its edit form counted them", async () => {
    const { preview, result } = setup();
    await act(async () => expect(await result.current.saveClassificationRule(input)).toBe(true));
    expect(preview).toHaveBeenCalledExactlyOnceWith(input);
    expect(result.current.classificationRuleApplyResult).toEqual({ matchedCount: 19, appliedCount: 18, skippedCount: 1 });
  });

  it("keeps the overall totals when the rule's own count is unavailable, and no count for a rule turned off", async () => {
    const { preview, result } = setup();
    preview.mockRejectedValueOnce(new Error("tracker unavailable"));
    await act(async () => expect(await result.current.saveClassificationRule(input)).toBe(true));
    expect(result.current.classificationRuleApplyResult).toEqual({ matchedCount: 25, appliedCount: 24, skippedCount: 1 });
    await act(() => result.current.handleToggleClassificationRule(saved, false));
    expect(result.current.classificationRuleApplyResult).toBeNull();
    expect(result.current.classificationRuleMessage).toBe("classification.rules.saved");
    expect(preview).toHaveBeenCalledOnce();
  });
});
