import { useEffect, useState } from "react";

/**
 * Items the desktop cat can wear. Each item has one sprite drawn in the
 * coordinates of the facing-right idle frame and a placement table that
 * carries it onto every frame the cat can show (PetModeAccessory).
 *
 * A seasonal item is offered only during its season, and the season's first
 * item is worn by default then. A choice made in a season is remembered for
 * that season, so taking the hat off in December keeps it off until next
 * December. An everyday item, once chosen, stays on across seasons.
 */
export const PET_ACCESSORY_IDS = [
  "santa-hat",
  "blue-earmuffs",
  "bee-wings",
  "jazz-sunglasses",
  "amber-glasses",
  "gingerbread-pin",
] as const;
export type PetAccessoryId = (typeof PET_ACCESSORY_IDS)[number];

export const PET_ACCESSORY_STORAGE_KEY = "drifty.pet.accessory";

type PetAccessorySeasonKind = "christmas";

type PetAccessoryItem = {
  readonly id: PetAccessoryId;
  /** Offered only during this season; everyday items have none. */
  readonly season?: PetAccessorySeasonKind;
  /** The item alone, shown on its Settings chip. */
  readonly chipImage: string;
};

/** Display order. The first item of a season is the one it puts on by default. */
export const PET_ACCESSORY_ITEMS: readonly PetAccessoryItem[] = [
  { id: "santa-hat", season: "christmas", chipImage: "/pet-mode/accessories/santa-hat/hat.png" },
  { id: "blue-earmuffs", chipImage: "/pet-mode/accessories/blue-earmuffs/item.png" },
  { id: "bee-wings", chipImage: "/pet-mode/accessories/bee-wings/item.png" },
  { id: "jazz-sunglasses", chipImage: "/pet-mode/accessories/jazz-sunglasses/item.png" },
  { id: "amber-glasses", chipImage: "/pet-mode/accessories/amber-glasses/item.png" },
  { id: "gingerbread-pin", season: "christmas", chipImage: "/pet-mode/accessories/gingerbread-pin/item.png" },
];

export function petAccessoryChipImage(id: PetAccessoryId): string {
  return PET_ACCESSORY_ITEMS.find((item) => item.id === id)?.chipImage ?? "";
}

export function isSeasonalPetAccessory(id: PetAccessoryId): boolean {
  return PET_ACCESSORY_ITEMS.some((item) => item.id === id && item.season !== undefined);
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
  return PET_ACCESSORY_ITEMS.filter((item) => item.season === undefined || item.season === kind).map((item) => item.id);
}

export type PetAccessoryChoice = {
  /** null means the person took the accessory off. */
  readonly id: PetAccessoryId | null;
  /** The season the choice was made in; null outside every season. */
  readonly season: string | null;
  /** Where the choice was made, for the change report (petAccessoryAnalytics). */
  readonly source?: PetAccessoryChangeSource;
  /** When the choice was made, in ms since the epoch. */
  readonly at?: number;
};

export const PET_ACCESSORY_CHANGE_SOURCES = ["menu", "settings"] as const;
export type PetAccessoryChangeSource = (typeof PET_ACCESSORY_CHANGE_SOURCES)[number];

export function parsePetAccessoryChoice(raw: string | null): PetAccessoryChoice | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return null;
    const { id, season, source, at } = value as { id?: unknown; season?: unknown; source?: unknown; at?: unknown };
    if (id !== null && !isPetAccessoryId(id)) return null;
    if (season !== null && typeof season !== "string") return null;
    return {
      id,
      season,
      ...((PET_ACCESSORY_CHANGE_SOURCES as readonly unknown[]).includes(source) ? { source: source as PetAccessoryChangeSource } : {}),
      ...(typeof at === "number" && Number.isFinite(at) ? { at } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * What the cat wears now. A choice made in an earlier season no longer
 * applies, except an everyday item, which stays on until the person changes
 * it; otherwise the current season's first item is worn until taken off.
 */
export function resolvePetAccessory(choice: PetAccessoryChoice | null, now: Date): PetAccessoryId | null {
  const season = petAccessorySeasonAt(now);
  const available = availablePetAccessories(now);
  if (choice && choice.season === season) {
    return choice.id && available.includes(choice.id) ? choice.id : null;
  }
  if (choice?.id && !isSeasonalPetAccessory(choice.id)) return choice.id;
  const kind = seasonKind(season);
  return kind ? PET_ACCESSORY_ITEMS.find((item) => item.season === kind)?.id ?? null : null;
}

export function readPetAccessoryChoice(): PetAccessoryChoice | null {
  try {
    return parsePetAccessoryChoice(window.localStorage.getItem(PET_ACCESSORY_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function resolveShownPetAccessory(now: Date = new Date()): PetAccessoryId | null {
  if (typeof window === "undefined") return null;
  return resolvePetAccessory(readPetAccessoryChoice(), now);
}

export type PetAccessoryMenuState = {
  /** What the cat wears now. */
  readonly shown: PetAccessoryId | null;
  /** What can be put on now, in display order. */
  readonly available: readonly PetAccessoryId[];
};

/** What the pet's menu offers, read at the moment it opens. */
export function petAccessoryMenuState(now: Date = new Date()): PetAccessoryMenuState | null {
  const available = availablePetAccessories(now);
  return available.length > 0 ? { shown: resolveShownPetAccessory(now), available } : null;
}

const PET_ACCESSORY_CHANGE_EVENT = "drifty:pet-accessory-change";
// A season can start or end while the app stays open.
const SEASON_RECHECK_MS = 60 * 60 * 1000;

export function savePetAccessory(id: PetAccessoryId | null, source: PetAccessoryChangeSource, now: Date = new Date()): void {
  const choice: PetAccessoryChoice = { id, season: petAccessorySeasonAt(now), source, at: now.getTime() };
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
  return [state, saveFromSettings] as const;
}

const saveFromSettings = (id: PetAccessoryId | null) => savePetAccessory(id, "settings");

/** The pet's right-click menu (pet and quick-controls windows). */
export const savePetAccessoryFromMenu = (id: PetAccessoryId | null) => savePetAccessory(id, "menu");

export const PET_ACCESSORY_BADGE_SEEN_STORAGE_KEY = "drifty.pet.accessoryBadgeSeen";

/**
 * Whether Settings should mark the Accessory row as new: once per season,
 * until the person has opened the pet's settings. It stays up for the visit
 * that clears it, so the badge is seen rather than flashed.
 */
export function usePetAccessoryNewBadge(): boolean {
  const [season] = useState(() => petAccessorySeasonAt(new Date()));
  const [visible] = useState(() => {
    if (!season) return false;
    try {
      return window.localStorage.getItem(PET_ACCESSORY_BADGE_SEEN_STORAGE_KEY) !== season;
    } catch {
      return false;
    }
  });
  useEffect(() => {
    if (!visible || !season) return;
    try {
      window.localStorage.setItem(PET_ACCESSORY_BADGE_SEEN_STORAGE_KEY, season);
    } catch {
      // Without storage the badge simply shows again next time.
    }
  }, [season, visible]);
  return visible;
}
