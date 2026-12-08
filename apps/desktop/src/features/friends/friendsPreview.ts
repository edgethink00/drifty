import { shouldUsePreviewData } from "../../lib/api/previewData";
import type { DisplayLanguage } from "../localization/languageCatalog";
import type { FriendEntry, FriendWeekDay } from "./friendsModel";
import { friendWeekDays } from "./friendsModel";
import type { FriendSuggestion } from "./friendsService";

/**
 * Browser-preview review data for the Friends beta (`?driftyPreview=1&friends=review`).
 * Every name and number is invented; nothing reads tracker or account data.
 * Scenarios: review (three friends, you second), one, empty, first (you lead),
 * suggest (a new account that came through Ari's invite).
 */
export const FRIENDS_PREVIEW_SCENARIOS = ["review", "one", "empty", "first", "suggest"] as const;
export type FriendsPreviewScenario = (typeof FRIENDS_PREVIEW_SCENARIOS)[number];

export function readFriendsPreviewScenario(search: string = typeof window === "undefined" ? "" : window.location.search): FriendsPreviewScenario | null {
  if (!shouldUsePreviewData()) return null;
  const value = new URLSearchParams(search).get("friends");
  if (value === null) return null;
  return (FRIENDS_PREVIEW_SCENARIOS as readonly string[]).includes(value) ? value as FriendsPreviewScenario : "review";
}

export type FriendsPreviewBoard = {
  readonly selfName: string;
  readonly selfDays: FriendWeekDay[];
  readonly friends: FriendEntry[];
  readonly suggestions: FriendSuggestion[];
};

const HOURS = {
  self: [2.1, 0.8, 0.1, 2.3, 2.4, 1.9, 0.9],
  selfLead: [2.6, 2.4, 1.9, 2.5, 1.0, 2.8, 2.2],
  selfNew: [0, 0, 0, 0, 0, 1.2, 1.0],
  minji: [2.5, 2.2, 1.8, 0.6, 0.4, 2.6, 2.03],
  seoyeon: [1.2, 1.9, 1.5, 0.3, 0.8, 2.1, 1.4],
  junho: [0.9, 1.6, 0.7, 0, 0.5, 1.8, 1.2],
  hana: [1.4, 0.6, 1.1, 0, 0, 1.7, 0.8],
} as const;

const NAMES: Record<"ko" | "en", Record<"minji" | "seoyeon" | "junho" | "doyun" | "hana", string>> = {
  ko: { minji: "민지", seoyeon: "서연", junho: "준호", doyun: "도윤", hana: "하나" },
  en: { minji: "Minji", seoyeon: "Seoyeon", junho: "Junho", doyun: "Doyun", hana: "Hana" },
};

function week(hours: readonly number[], windowEndDay: string): FriendWeekDay[] {
  return friendWeekDays(windowEndDay).map((day, index) => ({ day, focusSeconds: Math.round((hours[index] ?? 0) * 3600) }));
}

function friend(id: string, name: string, hours: readonly number[], windowEndDay: string, updatedAt: string): FriendEntry {
  return { id, displayName: name, avatarUrl: null, days: week(hours, windowEndDay), isSelf: false, updatedAt };
}

export function previewFriendsBoard(scenario: FriendsPreviewScenario, windowEndDay: string, language: DisplayLanguage, now: Date = new Date()): FriendsPreviewBoard {
  const names = NAMES[language === "ko" ? "ko" : "en"];
  const fresh = new Date(now.getTime() - 20 * 60 * 1000).toISOString();
  const stale = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000).toISOString();
  const minji = friend("preview-minji", names.minji, HOURS.minji, windowEndDay, fresh);
  const seoyeon = friend("preview-seoyeon", names.seoyeon, HOURS.seoyeon, windowEndDay, fresh);
  const junho = friend("preview-junho", names.junho, HOURS.junho, windowEndDay, stale);
  switch (scenario) {
    case "one":
      return { selfName: "Ari", selfDays: week(HOURS.self, windowEndDay), friends: [minji], suggestions: [] };
    case "empty":
      return { selfName: "Ari", selfDays: week(HOURS.self, windowEndDay), friends: [], suggestions: [] };
    case "first":
      return { selfName: "Ari", selfDays: week(HOURS.selfLead, windowEndDay), friends: [minji, seoyeon, junho], suggestions: [] };
    case "suggest":
      return {
        selfName: names.doyun,
        selfDays: week(HOURS.selfNew, windowEndDay),
        friends: [],
        suggestions: [{ id: "preview-suggestion-ari", displayName: "Ari", avatarUrl: null, createdAt: fresh }],
      };
    case "review":
    default:
      return { selfName: "Ari", selfDays: week(HOURS.self, windowEndDay), friends: [minji, seoyeon, junho], suggestions: [] };
  }
}

/** The friend a preview code adds, so the add flow can be clicked through. */
export function previewAddedFriend(windowEndDay: string, language: DisplayLanguage, now: Date = new Date()): FriendEntry {
  const names = NAMES[language === "ko" ? "ko" : "en"];
  return friend("preview-hana", names.hana, HOURS.hana, windowEndDay, now.toISOString());
}

export function previewSuggestionFriend(suggestion: FriendSuggestion, windowEndDay: string, now: Date = new Date()): FriendEntry {
  return friend("preview-" + suggestion.id, suggestion.displayName, HOURS.self, windowEndDay, now.toISOString());
}

