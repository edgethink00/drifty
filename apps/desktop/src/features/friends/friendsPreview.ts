import { shiftIsoDate } from "@drifty/domain";
import { shouldUsePreviewData } from "../../lib/api/previewData";
import type { DisplayLanguage } from "../localization/languageCatalog";
import type { FriendEntry, FriendNewsItem, FriendReactor, FriendWeekDay } from "./friendsModel";
import { friendWeekDays } from "./friendsModel";
import type { FriendHandle, FriendRequest, FriendSuggestion } from "./friendsService";

/**
 * Browser-preview review data for the Friends beta (`?driftyPreview=1&friends=review`).
 * Every name and number is invented; nothing reads tracker or account data.
 * Scenarios: review (three friends, you second, a request each way, news and
 * reactions), one, empty, first (you lead), suggest (a new account that came
 * through Ari's invite).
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
  readonly me: FriendHandle;
  readonly selfDays: FriendWeekDay[];
  readonly friends: FriendEntry[];
  readonly suggestions: FriendSuggestion[];
  readonly requests: FriendRequest[];
  readonly news: FriendNewsItem[];
};

const HOURS = {
  self: [2.1, 1.3, 1.1, 2.3, 2.4, 1.9, 1.4],
  selfLead: [2.6, 2.4, 1.9, 2.5, 1.0, 2.8, 2.2],
  selfNew: [0, 0, 0, 0, 0, 1.2, 1.0],
  minji: [2.9, 2.4, 2.1, 1.5, 1.6, 3.2, 0.6],
  seoyeon: [1.2, 1.9, 1.5, 1.1, 1.3, 2.1, 1.4],
  junho: [0.9, 1.6, 0.7, 0, 0.5, 1.8, 1.2],
  hana: [1.4, 0.6, 1.1, 0, 0, 1.7, 0.8],
} as const;

type PreviewName = "minji" | "seoyeon" | "junho" | "doyun" | "hana" | "jiwoo";
const NAMES: Record<"ko" | "en", Record<PreviewName, string>> = {
  ko: { minji: "민지", seoyeon: "서연", junho: "준호", doyun: "도윤", hana: "하나", jiwoo: "지우" },
  en: { minji: "Minji", seoyeon: "Seoyeon", junho: "Junho", doyun: "Doyun", hana: "Hana", jiwoo: "Jiwoo" },
};
const HANDLES: Record<PreviewName, string> = { minji: "minji.k", seoyeon: "seoyeon", junho: "junho_92", doyun: "doyun", hana: "hana", jiwoo: "jiwoo" };
/** IDs the preview treats as someone else's, so changing to one reads as taken. */
export const PREVIEW_TAKEN_HANDLES: readonly string[] = Object.values(HANDLES);

function namesFor(language: DisplayLanguage): Record<PreviewName, string> {
  return NAMES[language === "ko" ? "ko" : "en"];
}

function week(hours: readonly number[], windowEndDay: string): FriendWeekDay[] {
  return friendWeekDays(windowEndDay).map((day, index) => ({ day, focusSeconds: Math.round((hours[index] ?? 0) * 3600) }));
}

function friend(id: string, name: string, handle: string, hours: readonly number[], windowEndDay: string, updatedAt: string, streak: { days: number; today: boolean } = { days: 0, today: false }): FriendEntry {
  return { id, displayName: name, handle: handle || null, avatarUrl: null, days: week(hours, windowEndDay), isSelf: false, updatedAt, hidesMyFocus: false, mutesNews: false, streakDays: streak.days, streakToday: streak.today };
}

function ago(now: Date, minutes: number): string {
  return new Date(now.getTime() - minutes * 60 * 1000).toISOString();
}

function news(item: Omit<FriendNewsItem, "avatarUrl" | "detail" | "myReaction" | "reactions" | "reactors"> & Partial<Pick<FriendNewsItem, "detail" | "myReaction" | "reactions" | "reactors">>): FriendNewsItem {
  return { avatarUrl: null, detail: null, myReaction: null, reactions: [], reactors: item.isMine ? [] : null, ...item };
}

function reviewNews(windowEndDay: string, selfName: string, names: Record<PreviewName, string>, now: Date): FriendNewsItem[] {
  const yesterday = shiftIsoDate(windowEndDay, -1);
  const reactors: FriendReactor[] = [
    { friendId: "preview-minji", name: names.minji, reaction: "fire", at: ago(now, 50) },
    { friendId: "preview-seoyeon", name: names.seoyeon, reaction: "clap", at: ago(now, 180) },
    { friendId: "preview-junho", name: names.junho, reaction: "clap", at: ago(now, 600) },
  ];
  return [
    news({ id: "preview-news-streak", friendId: "preview-seoyeon", isMine: false, displayName: names.seoyeon, kind: "friend_streak", value: 7, eventDate: windowEndDay, updatedAt: ago(now, 40), reactions: [{ reaction: "fire", count: 1 }] }),
    news({ id: "preview-news-run", friendId: "preview-seoyeon", isMine: false, displayName: names.seoyeon, kind: "focus_run", value: 134, detail: 14, eventDate: windowEndDay, updatedAt: ago(now, 150), myReaction: "clap", reactions: [{ reaction: "clap", count: 1 }] }),
    news({ id: "preview-news-mine", friendId: null, isMine: true, displayName: selfName, kind: "focus_run", value: 96, detail: 7, eventDate: yesterday, updatedAt: ago(now, 15 * 60), reactions: [{ reaction: "clap", count: 2 }, { reaction: "fire", count: 1 }], reactors }),
    news({ id: "preview-news-minji-day", friendId: "preview-minji", isMine: false, displayName: names.minji, kind: "daily_focus", value: 3, eventDate: yesterday, updatedAt: ago(now, 17 * 60), reactions: [{ reaction: "muscle", count: 1 }, { reaction: "clap", count: 1 }] }),
    news({ id: "preview-news-minji-top", friendId: "preview-minji", isMine: false, displayName: names.minji, kind: "weekly_top", value: 4, eventDate: shiftIsoDate(windowEndDay, -2), updatedAt: ago(now, 40 * 60) }),
  ];
}

export function previewFriendsBoard(scenario: FriendsPreviewScenario, windowEndDay: string, language: DisplayLanguage, now: Date = new Date()): FriendsPreviewBoard {
  const names = namesFor(language);
  const fresh = ago(now, 20);
  const stale = ago(now, 2 * 24 * 60);
  const minji = friend("preview-minji", names.minji, HANDLES.minji, HOURS.minji, windowEndDay, fresh, { days: 12, today: false });
  const seoyeon = friend("preview-seoyeon", names.seoyeon, HANDLES.seoyeon, HOURS.seoyeon, windowEndDay, fresh, { days: 7, today: true });
  const junho = friend("preview-junho", names.junho, HANDLES.junho, HOURS.junho, windowEndDay, stale);
  const ari: FriendHandle = { handle: "ari", acceptsRequests: true };
  const empty = { suggestions: [], requests: [], news: [], me: ari };
  switch (scenario) {
    case "one":
      return { ...empty, selfName: "Ari", selfDays: week(HOURS.self, windowEndDay), friends: [minji], news: reviewNews(windowEndDay, "Ari", names, now).filter((item) => item.friendId === "preview-minji") };
    case "empty":
      return { ...empty, selfName: "Ari", selfDays: week(HOURS.self, windowEndDay), friends: [] };
    case "first":
      return { ...empty, selfName: "Ari", selfDays: week(HOURS.selfLead, windowEndDay), friends: [minji, seoyeon, junho], news: reviewNews(windowEndDay, "Ari", names, now) };
    case "suggest":
      return {
        ...empty,
        selfName: names.doyun,
        me: { handle: HANDLES.doyun, acceptsRequests: true },
        selfDays: week(HOURS.selfNew, windowEndDay),
        friends: [],
        suggestions: [{ id: "preview-suggestion-ari", displayName: "Ari", avatarUrl: null, createdAt: fresh }],
      };
    case "review":
    default:
      return {
        selfName: "Ari",
        me: ari,
        selfDays: week(HOURS.self, windowEndDay),
        friends: [minji, seoyeon, junho],
        suggestions: [],
        requests: [
          { id: "preview-request-hana", direction: "incoming", displayName: names.hana, handle: HANDLES.hana, avatarUrl: null, createdAt: ago(now, 180) },
          { id: "preview-request-doyun", direction: "outgoing", displayName: names.doyun, handle: HANDLES.doyun, avatarUrl: null, createdAt: ago(now, 26 * 60) },
        ],
        news: reviewNews(windowEndDay, "Ari", names, now),
      };
  }
}

/**
 * The request a preview ID sends, so the add flow can be clicked through. A
 * preview person's ID shows their name; any other valid ID stands for itself.
 */
export function previewSentRequest(handle: string, language: DisplayLanguage, now: Date = new Date()): FriendRequest {
  const known = (Object.keys(HANDLES) as PreviewName[]).find((name) => HANDLES[name] === handle);
  return { id: "preview-request-" + handle, direction: "outgoing", displayName: known ? namesFor(language)[known] : handle, handle, avatarUrl: null, createdAt: now.toISOString() };
}

/** The friend an accepted preview request or suggestion becomes. */
export function previewNewFriend(id: string, displayName: string, handle: string | null, windowEndDay: string, now: Date = new Date()): FriendEntry {
  return friend(id, displayName, handle ?? "", HOURS.hana, windowEndDay, now.toISOString());
}
