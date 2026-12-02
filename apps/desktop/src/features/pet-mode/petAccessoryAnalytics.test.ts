// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PET_ACCESSORY_STORAGE_KEY, savePetAccessory } from "./petAccessories";
import { usePetAccessoryAnalytics } from "./petAccessoryAnalytics";

const analytics = vi.hoisted(() => ({ event: vi.fn(), daily: vi.fn() }));
vi.mock("../../lib/analytics/posthogClient", () => ({
  capturePostHogEvent: analytics.event,
  capturePostHogDailyEvent: analytics.daily,
}));

describe("pet accessory analytics", () => {
  beforeEach(() => {
    window.localStorage.clear();
    analytics.event.mockReset();
    analytics.daily.mockReset();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 3, 10));
  });
  afterEach(() => vi.useRealTimers());

  it("reports the season once per computer, and only while the pet is on", () => {
    const off = renderHook(() => usePetAccessoryAnalytics(false));
    expect(analytics.daily).not.toHaveBeenCalled();
    off.unmount();
    const on = renderHook(() => usePetAccessoryAnalytics(true));
    expect(analytics.daily).toHaveBeenCalledExactlyOnceWith("pet_accessory_season_started", "christmas-2026", { item: "santa-hat", worn: true });
    on.unmount();
    renderHook(() => usePetAccessoryAnalytics(true));
    expect(analytics.daily).toHaveBeenCalledOnce();
  });

  it("reports each change with where it was made, including the pet's own menu window", () => {
    savePetAccessory(null, "menu", new Date(2026, 11, 2));
    renderHook(() => usePetAccessoryAnalytics(true));
    // An earlier choice is not reported as a new change.
    expect(analytics.event).not.toHaveBeenCalled();

    vi.setSystemTime(new Date(2026, 11, 3, 11));
    act(() => savePetAccessory("santa-hat", "settings"));
    expect(analytics.event).toHaveBeenLastCalledWith("pet_accessory_changed", { item: "santa-hat", worn: true, source: "settings" });

    // The pet window writes shared storage; this window hears the storage event.
    vi.setSystemTime(new Date(2026, 11, 3, 12));
    act(() => {
      window.localStorage.setItem(PET_ACCESSORY_STORAGE_KEY, JSON.stringify({ id: null, season: "christmas-2026", source: "menu", at: Date.now() }));
      window.dispatchEvent(new StorageEvent("storage", { key: PET_ACCESSORY_STORAGE_KEY }));
    });
    expect(analytics.event).toHaveBeenLastCalledWith("pet_accessory_changed", { item: "santa-hat", worn: false, source: "menu" });
    expect(analytics.event).toHaveBeenCalledTimes(2);

    // Taking off an everyday item reports that item, not the season's.
    vi.setSystemTime(new Date(2026, 11, 3, 13));
    act(() => savePetAccessory("bee-wings", "settings"));
    vi.setSystemTime(new Date(2026, 11, 3, 14));
    act(() => savePetAccessory(null, "settings"));
    expect(analytics.event).toHaveBeenLastCalledWith("pet_accessory_changed", { item: "bee-wings", worn: false, source: "settings" });
  });
});
