import type { TranslationKey } from "../localization/translations";
import type { PetAccessoryId } from "./petAccessories";

/** Display names of the wearable items, shared by Settings and the pet's menu. */
export const PET_ACCESSORY_MENU_LABEL_KEYS: Readonly<Record<PetAccessoryId, TranslationKey>> = {
  "santa-hat": "settings.pet.accessoryNames.santa-hat",
  "blue-earmuffs": "settings.pet.accessoryNames.blue-earmuffs",
  "jazz-sunglasses": "settings.pet.accessoryNames.jazz-sunglasses",
  "amber-glasses": "settings.pet.accessoryNames.amber-glasses",
  "bee-wings": "settings.pet.accessoryNames.bee-wings",
  "gingerbread-pin": "settings.pet.accessoryNames.gingerbread-pin",
};
