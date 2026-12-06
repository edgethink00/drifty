// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PET_ACCESSORY_IDS,
  PET_ACCESSORY_STORAGE_KEY,
  availablePetAccessories,
  parsePetAccessoryChoice,
  petAccessoryMenuState,
  resolvePetAccessory,
  resolveShownPetAccessory,
  savePetAccessory,
  usePetAccessory,
  usePetAccessoryNewBadge,
} from "./petAccessories";
import { PET_ACCESSORY_ITEMS } from "../../lib/analytics/eventTaxonomy";

const december = new Date(2026, 11, 2, 12);
const nextDecember = new Date(2027, 11, 1, 9);
const newYear = new Date(2027, 0, 1, 0, 0);
const afterSeason = new Date(2027, 0, 7, 0, 0);

describe("pet accessories", () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => vi.useRealTimers());

  it("wears the santa hat from December 1 through January 6 in local time and nothing outside it", () => {
    expect(availablePetAccessories(december)).toEqual([
      "santa-hat", "blue-earmuffs", "bee-wings", "jazz-sunglasses", "amber-glasses", "gingerbread-pin",
    ]);
    expect(resolvePetAccessory(null, december)).toBe("santa-hat");
    expect(resolvePetAccessory(null, newYear)).toBe("santa-hat");
    expect(resolvePetAccessory(null, new Date(2027, 0, 6, 23, 59))).toBe("santa-hat");
    // Everyday items stay on offer; the seasonal ones leave with the season.
    expect(availablePetAccessories(afterSeason)).toEqual(["blue-earmuffs", "bee-wings", "jazz-sunglasses", "amber-glasses"]);
    expect(resolvePetAccessory(null, afterSeason)).toBeNull();
    expect(resolvePetAccessory(null, new Date(2026, 10, 30, 23, 59))).toBeNull();
  });

  it("keeps a chosen everyday item on across seasons and lets a seasonal one go", () => {
    savePetAccessory("blue-earmuffs", "settings", new Date(2026, 10, 20));
    expect(resolveShownPetAccessory(new Date(2026, 10, 30))).toBe("blue-earmuffs");
    // December does not swap earmuffs someone picked for the Santa hat.
    expect(resolveShownPetAccessory(december)).toBe("blue-earmuffs");
    savePetAccessory("gingerbread-pin", "menu", december);
    expect(resolveShownPetAccessory(newYear)).toBe("gingerbread-pin");
    expect(resolveShownPetAccessory(afterSeason)).toBeNull();
    savePetAccessory("bee-wings", "menu", newYear);
    expect(resolveShownPetAccessory(afterSeason)).toBe("bee-wings");
    expect(resolveShownPetAccessory(nextDecember)).toBe("bee-wings");
  });

  it("remembers taking the hat off for the rest of the season, across New Year, only", () => {
    savePetAccessory(null, "menu", december);
    expect(resolveShownPetAccessory(december)).toBeNull();
    expect(resolveShownPetAccessory(new Date(2027, 0, 3))).toBeNull();
    expect(resolveShownPetAccessory(afterSeason)).toBeNull();
    // A new December starts with the hat on again.
    expect(resolveShownPetAccessory(nextDecember)).toBe("santa-hat");
    savePetAccessory("santa-hat", "settings", december);
    expect(resolveShownPetAccessory(december)).toBe("santa-hat");
    // A choice made after New Year belongs to the same season.
    savePetAccessory(null, "menu", newYear);
    expect(resolveShownPetAccessory(new Date(2027, 0, 5))).toBeNull();
    expect(resolveShownPetAccessory(nextDecember)).toBe("santa-hat");
  });

  it("ignores unreadable stored choices", () => {
    expect(parsePetAccessoryChoice("{")).toBeNull();
    expect(parsePetAccessoryChoice(JSON.stringify({ id: "crown", season: "christmas-2026" }))).toBeNull();
    window.localStorage.setItem(PET_ACCESSORY_STORAGE_KEY, "not json");
    expect(resolveShownPetAccessory(december)).toBe("santa-hat");
  });

  it("keeps the analytics item list in step with the catalog", () => {
    expect([...PET_ACCESSORY_ITEMS]).toEqual([...PET_ACCESSORY_IDS]);
  });

  it("marks the Accessory row new once per season, for the whole visit that clears it", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(december);
    const first = renderHook(() => usePetAccessoryNewBadge());
    expect(first.result.current).toBe(true);
    first.rerender();
    expect(first.result.current).toBe(true);
    first.unmount();
    expect(renderHook(() => usePetAccessoryNewBadge()).result.current).toBe(false);
    vi.setSystemTime(nextDecember);
    expect(renderHook(() => usePetAccessoryNewBadge()).result.current).toBe(true);
    vi.setSystemTime(afterSeason);
    expect(renderHook(() => usePetAccessoryNewBadge()).result.current).toBe(false);
  });

  it("gives the pet menu what is worn and what can be put on", () => {
    expect(petAccessoryMenuState(december)).toEqual({ shown: "santa-hat", available: availablePetAccessories(december) });
    savePetAccessory(null, "menu", december);
    expect(petAccessoryMenuState(december)?.shown).toBeNull();
    expect(petAccessoryMenuState(afterSeason)).toEqual({ shown: null, available: availablePetAccessories(afterSeason) });
  });

  it("follows choices made in this window and in other windows", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(december);
    const { result } = renderHook(() => usePetAccessory());
    expect(result.current[0]).toEqual({ shown: "santa-hat", available: availablePetAccessories(december), preview: null, chosen: false });
    act(() => result.current[1](null));
    expect(result.current[0].shown).toBeNull();
    expect(result.current[0].chosen).toBe(true);
    act(() => {
      window.localStorage.setItem(PET_ACCESSORY_STORAGE_KEY, JSON.stringify({ id: "santa-hat", season: "christmas-2026" }));
      window.dispatchEvent(new StorageEvent("storage", { key: PET_ACCESSORY_STORAGE_KEY }));
    });
    expect(result.current[0].shown).toBe("santa-hat");
  });
});
