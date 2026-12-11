import { shiftIsoDate } from "@drifty/domain";
import { shouldUsePreviewData } from "../../lib/api/previewData";
import type { DisplayLanguage } from "../localization/languageCatalog";
import type { FriendRequestSource, FriendsAddFlow } from "./friendsAddFlow";
import { parseFriendTag, sameFriendTag } from "./friendsAddFlow";
import type { FriendEntry, FriendNewsItem, FriendReactor, FriendWeekDay } from "./friendsModel";
import { friendWeekDays } from "./friendsModel";
import type { FriendHandle, FriendRequest, FriendSuggestion } from "./friendsService";

/**
 * Browser-preview review data for the Friends beta (`?driftyPreview=1&friends=review`).
 * Every name, ID, address and number is invented; nothing reads tracker or
 * account data. Scenarios: review (three friends, you second, a request each
 * way, news and reactions), one, empty, first (you lead), suggest (a new
 * account that came through Ari's invite) and receive (Hana, already on
 * Drifty, on the receiving end of Ari's request or link). The add flow
 * (`&addFlow=a…e`) decides how IDs read and how requests arrive.
 */
export const FRIENDS_PREVIEW_SCENARIOS = ["review", "one", "empty", "first", "suggest", "receive"] as const;
export type FriendsPreviewScenario = (typeof FRIENDS_PREVIEW_SCENARIOS)[number];

export function readFriendsPreviewScenario(search: string = typeof window === "undefined" ? "" : window.location.search): FriendsPreviewScenario | null {
  if (!shouldUsePreviewData()) return null;
  const value = new URLSearchParams(search).get("friends");
  if (value === null) return null;
  return (FRIENDS_PREVIEW_SCENARIOS as readonly string[]).includes(value) ? value as FriendsPreviewScenario : "review";
}

export type FriendsPreviewBoard = {
  readonly selfName: string;
  readonly me: FriendHandle | null;
  readonly selfDays: FriendWeekDay[];
  readonly friends: FriendEntry[];
  readonly suggestions: FriendSuggestion[];
  readonly requests: FriendRequest[];
  readonly news: FriendNewsItem[];
  /** C: the person's own friend link code. */
  readonly friendLinkCode: string;
  /** C, receive: the app was opened by this friend link. */
  readonly pendingLinkCode: string | null;
};

const HOURS = {
  self: [2.1, 1.3, 1.1, 2.3, 2.4, 1.9, 1.4],
  selfLead: [2.6, 2.4, 1.9, 2.5, 1.0, 2.8, 2.2],
  selfNew: [0, 0, 0, 0, 0, 1.2, 1.0],
  minji: [2.9, 2.4, 2.1, 1.5, 1.6, 3.2, 0.6],
  seoyeon: [1.2, 1.9, 1.5, 1.1, 1.3, 2.1, 1.4],
  junho: [0.9, 1.6, 0.7, 0, 0.5, 1.8, 1.2],
  hana: [1.4, 0.6, 1.1, 0, 0, 1.7, 0.8],
  ari: [2.1, 1.3, 1.1, 2.3, 2.4, 1.9, 1.4],
} as const;

type PreviewName = "minji" | "seoyeon" | "junho" | "doyun" | "hana" | "jiwoo" | "jay";
const NAMES: Record<"ko" | "en", Record<PreviewName, string>> = {
  ko: { minji: "민지", seoyeon: "서연", junho: "준호", doyun: "도윤", hana: "하나", jiwoo: "지우", jay: "제이" },
  en: { minji: "Minji", seoyeon: "Seoyeon", junho: "Junho", doyun: "Doyun", hana: "Hana", jiwoo: "Jiwoo", jay: "Jay" },
};
const HANDLES: Record<PreviewName, string> = { minji: "minji.k", seoyeon: "seoyeon", junho: "junho_92", doyun: "doyun", hana: "hana", jiwoo: "jiwoo", jay: "jay_77" };
const TAGS: Record<PreviewName, string> = { minji: "4821", seoyeon: "0917", junho: "3302", doyun: "5160", hana: "7310", jiwoo: "2214", jay: "0077" };
const ARI = { name: "Ari", handle: "ari", tag: "2048" } as const;
/** IDs the preview treats as someone else's, so changing to one reads as taken. */
export const PREVIEW_TAKEN_HANDLES: readonly string[] = Object.values(HANDLES);

/** C: whose link each preview code is; any other code reads as a link that stopped working. */
const ARI_LINK_CODE = "7K2PQ9";
const HANA_LINK_CODE = "M4XR8T";
const DOYUN_LINK_CODE = "W3FN6H";
/** C: the codes "Make a new link" hands out in turn. */
export const PREVIEW_NEXT_LINK_CODES: readonly string[] = ["R8M3XW", "T5HB2N", "Q9ZC4K"];

function namesFor(language: DisplayLanguage): Record<PreviewName, string> {
  return NAMES[language === "ko" ? "ko" : "en"];
}

/** How a preview person's ID reads in a flow; null in E, where only the address exists. */
function idFor(flow: FriendsAddFlow, name: PreviewName, names: Record<PreviewName, string>): string | null {
  if (flow === "e") return null;
  return flow === "d" ? names[name] + "#" + TAGS[name] : HANDLES[name];
}

/** Ari's ID in a flow, the person most preview invitations come from. */
export function previewAriId(flow: FriendsAddFlow): string | null {
  if (flow === "e") return null;
  return flow === "d" ? ARI.name + "#" + ARI.tag : ARI.handle;
}

function sourceFor(flow: FriendsAddFlow): FriendRequestSource {
  return flow === "d" ? "tag" : flow === "e" ? "email" : "handle";
}

function emailOf(name: string): string {
  return name.toLowerCase() + "@example.com";
}

/**
 * The person's own ID in a flow. A gives one automatically; B asks for one on
 * first open (none yet when the list is empty); C has none until the person
 * makes one; D is the name and four digits; E stands the account address in
 * for it, which nobody else sees.
 */
function meFor(flow: FriendsAddFlow, scenario: FriendsPreviewScenario, self: { readonly name: string; readonly handle: string; readonly tag: string }): FriendHandle | null {
  switch (flow) {
    case "b":
      // A new account (empty, or just joined through an invite) has not chosen one yet.
      return scenario === "empty" || scenario === "suggest" ? null : { handle: self.handle, acceptsRequests: true };
    case "c":
      return null;
    case "d":
      return { handle: self.name + "#" + self.tag, acceptsRequests: true };
    case "e":
      return { handle: emailOf(self.handle), acceptsRequests: true };
    case "a":
    default:
      // Made from the sign-in email (ari@example.com -> ari) and not changed yet.
      return { handle: self.handle, acceptsRequests: true, automatic: true };
  }
}

function week(hours: readonly number[], windowEndDay: string): FriendWeekDay[] {
  return friendWeekDays(windowEndDay).map((day, index) => ({ day, focusSeconds: Math.round((hours[index] ?? 0) * 3600) }));
}

function friend(id: string, name: string, handle: string | null, hours: readonly number[], windowEndDay: string, updatedAt: string, streak: { days: number; today: boolean } = { days: 0, today: false }): FriendEntry {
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

function incomingFromAri(flow: FriendsAddFlow, mutualFriends: readonly string[] | null, now: Date): FriendRequest {
  return { id: "preview-request-ari", direction: "incoming", displayName: ARI.name, handle: previewAriId(flow), avatarUrl: null, createdAt: ago(now, 12), source: sourceFor(flow), mutualFriends };
}

function receiveRequests(flow: FriendsAddFlow, names: Record<PreviewName, string>, now: Date): FriendRequest[] {
  switch (flow) {
    case "b":
      return [
        incomingFromAri(flow, [names.minji, names.seoyeon], now),
        { id: "preview-request-jay", direction: "incoming", displayName: names.jay, handle: HANDLES.jay, avatarUrl: null, createdAt: ago(now, 95), source: "handle", mutualFriends: [] },
      ];
    case "c":
      // Hana made an ID, so requests by ID reach her beside Ari's link.
      return [{ id: "preview-request-jay", direction: "incoming", displayName: names.jay, handle: HANDLES.jay, avatarUrl: null, createdAt: ago(now, 95), source: "handle" }];
    default:
      return [incomingFromAri(flow, null, now)];
  }
}

export function previewFriendsBoard(scenario: FriendsPreviewScenario, windowEndDay: string, language: DisplayLanguage, now: Date = new Date(), flow: FriendsAddFlow = "a"): FriendsPreviewBoard {
  const names = namesFor(language);
  const fresh = ago(now, 20);
  const stale = ago(now, 2 * 24 * 60);
  const minji = friend("preview-minji", names.minji, idFor(flow, "minji", names), HOURS.minji, windowEndDay, fresh, { days: 12, today: false });
  const seoyeon = friend("preview-seoyeon", names.seoyeon, idFor(flow, "seoyeon", names), HOURS.seoyeon, windowEndDay, fresh, { days: 7, today: true });
  const junho = friend("preview-junho", names.junho, idFor(flow, "junho", names), HOURS.junho, windowEndDay, stale);
  const ari = meFor(flow, scenario, { name: ARI.name, handle: ARI.handle, tag: ARI.tag });
  const empty = { suggestions: [], requests: [], news: [], me: ari, friendLinkCode: ARI_LINK_CODE, pendingLinkCode: null };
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
        me: meFor(flow, "suggest", { name: names.doyun, handle: HANDLES.doyun, tag: TAGS.doyun }),
        selfDays: week(HOURS.selfNew, windowEndDay),
        friends: [],
        friendLinkCode: DOYUN_LINK_CODE,
        suggestions: [{ id: "preview-suggestion-ari", displayName: "Ari", avatarUrl: null, createdAt: fresh, via: flow === "c" ? "link" : flow === "e" ? "email" : "gift" }],
      };
    case "receive":
      return {
        ...empty,
        selfName: names.hana,
        me: flow === "c" ? { handle: HANDLES.hana, acceptsRequests: true } : meFor(flow, "receive", { name: names.hana, handle: HANDLES.hana, tag: TAGS.hana }),
        selfDays: week(HOURS.hana, windowEndDay),
        friends: [minji, seoyeon],
        requests: receiveRequests(flow, names, now),
        friendLinkCode: HANA_LINK_CODE,
        pendingLinkCode: flow === "c" ? ARI_LINK_CODE : null,
      };
    case "review":
    default:
      return {
        ...empty,
        selfName: "Ari",
        selfDays: week(HOURS.self, windowEndDay),
        friends: [minji, seoyeon, junho],
        requests: [
          // C: Ari has no ID yet, so nothing can arrive by ID; Ari can still send requests.
          ...(flow === "c" ? [] : [{ id: "preview-request-hana", direction: "incoming" as const, displayName: names.hana, handle: idFor(flow, "hana", names), avatarUrl: null, createdAt: ago(now, 180), source: sourceFor(flow), mutualFriends: flow === "b" ? [names.minji] : null }]),
          flow === "e"
            ? { id: "preview-request-doyun", direction: "outgoing", displayName: emailOf(HANDLES.doyun), handle: null, avatarUrl: null, createdAt: ago(now, 26 * 60), source: "email" }
            : { id: "preview-request-doyun", direction: "outgoing", displayName: names.doyun, handle: idFor(flow, "doyun", names), avatarUrl: null, createdAt: ago(now, 26 * 60), source: sourceFor(flow) },
        ],
        news: reviewNews(windowEndDay, "Ari", names, now),
      };
  }
}

/**
 * The request a typed ID sends in the preview, so the add flow can be clicked
 * through. A preview person's ID shows their name; E shows only the address,
 * because whether it belongs to someone on Drifty stays private.
 */
export function previewSentRequest(input: string, language: DisplayLanguage, now: Date = new Date(), flow: FriendsAddFlow = "a"): FriendRequest {
  const names = namesFor(language);
  const people = Object.keys(HANDLES) as PreviewName[];
  if (flow === "e") return { id: "preview-request-" + input, direction: "outgoing", displayName: input, handle: null, avatarUrl: null, createdAt: now.toISOString(), source: "email" };
  if (flow === "d") {
    const known = people.find((name) => sameFriendTag(names[name] + "#" + TAGS[name], input));
    const parsed = parseFriendTag(input);
    const id = known ? names[known] + "#" + TAGS[known] : input.trim();
    return { id: "preview-request-" + id, direction: "outgoing", displayName: known ? names[known] : parsed?.name ?? id, handle: id, avatarUrl: null, createdAt: now.toISOString(), source: "tag" };
  }
  const known = people.find((name) => HANDLES[name] === input);
  return { id: "preview-request-" + input, direction: "outgoing", displayName: known ? names[known] : input, handle: input, avatarUrl: null, createdAt: now.toISOString(), source: "handle" };
}

/** D: whether a typed name#tag belongs to a preview person. */
export function previewTagExists(input: string, language: DisplayLanguage): boolean {
  const names = namesFor(language);
  return (Object.keys(TAGS) as PreviewName[]).some((name) => sameFriendTag(names[name] + "#" + TAGS[name], input));
}

/** C: the owner of a preview friend link, or null for a link that stopped working. */
export function previewFriendLinkOwner(code: string, flow: FriendsAddFlow): { readonly displayName: string; readonly handle: string | null; readonly avatarUrl: null } | null {
  if (code !== ARI_LINK_CODE) return null;
  return { displayName: ARI.name, handle: flow === "c" ? ARI.handle : previewAriId(flow), avatarUrl: null };
}

/** The friend an accepted preview request, suggestion or link becomes. */
export function previewNewFriend(id: string, displayName: string, handle: string | null, windowEndDay: string, now: Date = new Date()): FriendEntry {
  return friend(id, displayName, handle, displayName === ARI.name ? HOURS.ari : HOURS.hana, windowEndDay, now.toISOString());
}
