import { useEffect, useState } from "react";

/**
 * Items the desktop cat can wear. Each item has one sprite drawn in the
 * coordinates of the facing-right idle frame and a placement table that
 * carries it onto every frame the cat can show (PetModeAccessory).
 *
 * A seasonal item is offered, and worn by default, only during its season.
 * The person's choice is remembered for the season it was made in, so taking
 * the hat off in December keeps it off until next December.
 */
export const PET_ACCESSORY_IDS = ["santa-hat"] as const;
export type PetAccessoryId = (typeof PET_ACCESSORY_IDS)[number];

export const PET_ACCESSORY_STORAGE_KEY = "drifty.pet.accessory";

type PetAccessorySeasonKind = "christmas";

type PetAccessoryItem = {
  readonly id: PetAccessoryId;
  /** Offered and worn by default only during this season. */
  readonly season: PetAccessorySeasonKind;
  /** The item alone, shown on its Settings chip. */
  readonly chipImage: string;
};

export const PET_ACCESSORY_ITEMS: readonly PetAccessoryItem[] = [
  { id: "santa-hat", season: "christmas", chipImage: "/pet-mode/accessories/santa-hat/hat.png" },
];

export function petAccessoryChipImage(id: PetAccessoryId): string {
  return PET_ACCESSORY_ITEMS.find((item) => item.id === id)?.chipImage ?? "";
}

/**
 * December 1 through January 6 (Twelfth Night, when Christmas decorations
 * traditionally come down) in the person's own time zone. The season is named
 * for its December, so a choice made on December 20 still holds on January 3.
 */
export function petAccessorySeasonAt(now: Date): string | null {
  if (now.getMonth() === 11) return `christmas-${now.getFullYear()}`;
  if (now.getMonth() === 0 && now.getDate() <= 6) return `christmas-${now.getFullYear() - 1}`;
  return null;
}

function seasonKind(seasonId: string | null): PetAccessorySeasonKind | null {
  return seasonId?.startsWith("christmas-") ? "christmas" : null;
}

export function isPetAccessoryId(value: unknown): value is PetAccessoryId {
  return typeof value === "string" && (PET_ACCESSORY_IDS as readonly string[]).includes(value);
}

/** Items that can be picked right now, in display order. */
export function availablePetAccessories(now: Date): readonly PetAccessoryId[] {
  const kind = seasonKind(petAccessorySeasonAt(now));
  return PET_ACCESSORY_ITEMS.filter((item) => item.season === kind).map((item) => item.id);
}

export type PetAccessoryChoice = {
  /** null means the person took the accessory off. */
  readonly id: PetAccessoryId | null;
  /** The season the choice was made in; null outside every season. */
  readonly season: string | null;
};

export function parsePetAccessoryChoice(raw: string | null): PetAccessoryChoice | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return null;
    const { id, season } = value as { id?: unknown; season?: unknown };
    if (id !== null && !isPetAccessoryId(id)) return null;
    if (season !== null && typeof season !== "string") return null;
    return { id, season };
  } catch {
    return null;
  }
}

/**
 * What the cat wears now. A choice made in an earlier season no longer
 * applies; the current season's item is worn until the person takes it off.
 */
export function resolvePetAccessory(choice: PetAccessoryChoice | null, now: Date): PetAccessoryId | null {
  const season = petAccessorySeasonAt(now);
  const available = availablePetAccessories(now);
  if (choice && choice.season === season) {
    return choice.id && available.includes(choice.id) ? choice.id : null;
  }
  const kind = seasonKind(season);
  return PET_ACCESSORY_ITEMS.find((item) => item.season === kind)?.id ?? null;
}

function readChoice(): PetAccessoryChoice | null {
  try {
    return parsePetAccessoryChoice(window.localStorage.getItem(PET_ACCESSORY_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function resolveShownPetAccessory(now: Date = new Date()): PetAccessoryId | null {
  if (typeof window === "undefined") return null;
  return resolvePetAccessory(readChoice(), now);
}

/** The item the pet's menu offers right now, read at the moment it opens. */
export function petAccessoryMenuState(now: Date = new Date()): { readonly id: PetAccessoryId; readonly worn: boolean } | null {
  const offered = availablePetAccessories(now)[0];
  return offered ? { id: offered, worn: resolveShownPetAccessory(now) === offered } : null;
}

const PET_ACCESSORY_CHANGE_EVENT = "drifty:pet-accessory-change";
// A season can start or end while the app stays open.
const SEASON_RECHECK_MS = 60 * 60 * 1000;

export function savePetAccessory(id: PetAccessoryId | null, now: Date = new Date()): void {
  const choice: PetAccessoryChoice = { id, season: petAccessorySeasonAt(now) };
  try {
    window.localStorage.setItem(PET_ACCESSORY_STORAGE_KEY, JSON.stringify(choice));
  } catch {
    // The choice only lasts for this window when storage is unavailable.
  }
  // Same-window listeners; other windows hear the storage event.
  window.dispatchEvent(new CustomEvent(PET_ACCESSORY_CHANGE_EVENT));
}

export type PetAccessoryState = {
  /** What the cat wears now. */
  readonly shown: PetAccessoryId | null;
  /** What can be picked now; empty outside every season. */
  readonly available: readonly PetAccessoryId[];
};

function readState(now: Date = new Date()): PetAccessoryState {
  return { shown: resolveShownPetAccessory(now), available: availablePetAccessories(now) };
}

/**
 * The accessory shown now, kept current across windows, the person's
 * choices, and the start or end of a season.
 */
export function usePetAccessory(): readonly [PetAccessoryState, (id: PetAccessoryId | null) => void] {
  const [state, setState] = useState(readState);
  useEffect(() => {
    const refresh = () => {
      const next = readState();
      setState((current) => current.shown === next.shown && current.available.join() === next.available.join()
        ? current
        : next);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === PET_ACCESSORY_STORAGE_KEY) refresh();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener(PET_ACCESSORY_CHANGE_EVENT, refresh);
    const timer = window.setInterval(refresh, SEASON_RECHECK_MS);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(PET_ACCESSORY_CHANGE_EVENT, refresh);
      window.clearInterval(timer);
    };
  }, []);
  return [state, savePetAccessory] as const;
}
