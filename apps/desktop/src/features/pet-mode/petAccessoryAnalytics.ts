import { useEffect, useRef } from "react";
import { capturePostHogDailyEvent, capturePostHogEvent } from "../../lib/analytics/posthogClient";
import {
  availablePetAccessories,
  petAccessorySeasonAt,
  readPetAccessoryChoice,
  usePetAccessory,
} from "./petAccessories";

export const PET_ACCESSORY_SEASON_REPORTED_STORAGE_KEY = "drifty.pet.accessorySeasonReported";

/**
 * Reports how people take to seasonal accessories, through the usual product
 * analytics preference (nothing is sent with it off). Runs in the main window,
 * which owns analytics; choices made from the pet's own menu arrive through
 * shared storage with their source attached.
 *
 * - pet_accessory_season_started: once per computer and season while the pet is on.
 * - pet_accessory_changed: each put-on or take-off, with where it happened.
 */
export function usePetAccessoryAnalytics(petEnabled: boolean): void {
  const [{ shown, available }] = usePetAccessory();
  const reportedAt = useRef<number | null>(null);
  // Taking an item off reports the item that came off.
  const lastShown = useRef(shown);

  useEffect(() => {
    // Choices made before this window opened are history, not new changes.
    reportedAt.current = readPetAccessoryChoice()?.at ?? 0;
  }, []);

  useEffect(() => {
    if (!petEnabled) return;
    const season = petAccessorySeasonAt(new Date());
    const item = available[0];
    if (!season || !item) return;
    try {
      if (window.localStorage.getItem(PET_ACCESSORY_SEASON_REPORTED_STORAGE_KEY) === season) return;
      window.localStorage.setItem(PET_ACCESSORY_SEASON_REPORTED_STORAGE_KEY, season);
    } catch {
      // The daily cap below still keeps a storage failure from repeating it.
    }
    capturePostHogDailyEvent("pet_accessory_season_started", season, { item, worn: shown === item });
  }, [available, petEnabled, shown]);

  useEffect(() => {
    const choice = readPetAccessoryChoice();
    const previous = lastShown.current;
    lastShown.current = shown;
    if (!choice?.source || choice.at === undefined || reportedAt.current === null) return;
    if (choice.at <= reportedAt.current) return;
    reportedAt.current = choice.at;
    const item = choice.id ?? previous ?? availablePetAccessories(new Date())[0];
    if (!item) return;
    capturePostHogEvent("pet_accessory_changed", { item, worn: choice.id !== null, source: choice.source });
  }, [shown]);
}
