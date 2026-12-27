import { shiftIsoDate } from "@drifty/domain";
import { shouldUsePreviewData } from "../../lib/api/previewData";
import type { DisplayLanguage } from "../localization/languageCatalog";
import type { FriendsAddFlow } from "./friendsAddFlow";
import type { FriendCheer, FriendEntry, FriendNewsItem, FriendReaction, FriendReactor, FriendTarget, FriendWeekDay } from "./friendsModel";
import { friendTargetLabel, friendWeekDays } from "./friendsModel";
import type { FriendHandle, FriendRequest, FriendSuggestion } from "./friendsService";

/**
 * Browser-preview review data for the Friends beta (`?driftyPreview=1&friends=review`).
 * Every name, ID, address and number is invented; nothing reads tracker or
 * account data. Scenarios: review (three friends, you second, a request each
 * way, news and reactions), one, empty, first (you lead), suggest (a new
 * account that came through Ari's invite) and receive (Hana, already on
 * Drifty, on the receiving end of Ari's request or link) and many (twelve
 * friends with worst-case names, zeros and stale weeks). The add flow
 * (`&addFlow=a…c`) decides how requests arrive.
 */
export const FRIENDS_PREVIEW_SCENARIOS = ["review", "one", "empty", "first", "suggest", "receive", "many"] as const;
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
  /** Emoji on each person's focus, by friend id and "self". */
  readonly cheers: ReadonlyMap<string, FriendCheer>;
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

/** many: names and numbers a real list can hold, at their worst. */
const CROWD: readonly { readonly name: string; readonly handle: string; readonly hours: readonly number[]; readonly streak: number; readonly stale?: boolean; readonly hides?: boolean }[] = [
  { name: "Alexandria Montgomery-Featherstonehaugh de la Cruz", handle: "alexandria.montgomery", hours: [11.9, 12.4, 13.1, 10.8, 12.2, 11.7, 9.9], streak: 365, hides: true },
  { name: "verylongunbrokenname_withoutspaces@example.com", handle: "verylong_unbroken_id", hours: [4, 3, 5, 2, 6, 3, 2], streak: 30 },
  { name: "가", handle: "ga_", hours: [0, 0, 0, 0, 0, 0, 0], streak: 0 },
  { name: "🌿 초록이네 공부방 집중왕 김수한무거북이와두루미", handle: "green", hours: [2, 2, 1, 2, 2, 3, 1], streak: 9 },
  { name: "محمد عبد الرحمن", handle: "mohammed", hours: [1, 2, 3, 1, 0, 1, 0.01], streak: 2, stale: true },
  { name: "Nguyễn Thị Minh Khai", handle: "nguyen.khai", hours: [0, 1, 0, 0.5, 0, 0, 0], streak: 0, stale: true },
  { name: "山田太郎", handle: "yamada", hours: [3, 3, 0, 0, 3, 3, 3], streak: 3 },
  { name: "J", handle: "jay", hours: [0, 0, 0, 0, 0, 0, 0.5], streak: 0 },
  { name: "Bartholomew", handle: "bart", hours: [1, 1, 1, 1, 1, 1, 1], streak: 14 },
];

type PreviewName = "minji" | "seoyeon" | "junho" | "doyun" | "hana" | "jiwoo" | "jay";
const NAMES: Record<"ko" | "en", Record<PreviewName, string>> = {
  ko: { minji: "민지", seoyeon: "서연", junho: "준호", doyun: "도윤", hana: "하나", jiwoo: "지우", jay: "제이" },
  en: { minji: "Minji", seoyeon: "Seoyeon", junho: "Junho", doyun: "Doyun", hana: "Hana", jiwoo: "Jiwoo", jay: "Jay" },
};
/** Each preview ID is what that person's sign-in email made (minji.k@example.com -> minji.k). */
const HANDLES: Record<PreviewName, string> = { minji: "minji.k", seoyeon: "seoyeon", junho: "junho_92", doyun: "doyun", hana: "hana", jiwoo: "jiwoo", jay: "jay_77" };
const ARI = { name: "Ari", handle: "ari", email: "ari@example.com" } as const;
/** IDs the preview treats as someone else's, so changing to one reads as taken. */
export const PREVIEW_TAKEN_HANDLES: readonly string[] = Object.values(HANDLES);
/** The address the preview person signed in with, so adding it reads as your own. */
export const PREVIEW_SELF_EMAIL = ARI.email;

/** C: whose link each preview code is; any other code reads as a link that stopped working. */
const ARI_LINK_CODE = "7K2PQ9";
const HANA_LINK_CODE = "M4XR8T";
const DOYUN_LINK_CODE = "W3FN6H";
/** C: the codes "Make a new link" hands out in turn. */
export const PREVIEW_NEXT_LINK_CODES: readonly string[] = ["R8M3XW", "T5HB2N", "Q9ZC4K"];

function namesFor(language: DisplayLanguage): Record<PreviewName, string> {
  return NAMES[language === "ko" ? "ko" : "en"];
}

/** Every flow makes the ID from the sign-in email, untouched so far. */
function meFor(handle: string): FriendHandle {
  return { handle, acceptsRequests: true };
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

type CheerCounts = Partial<Record<FriendReaction, number>>;
function cheer(week: CheerCounts, day: CheerCounts = {}, myReaction: FriendReaction | null = null): FriendCheer {
  const list = (counts: CheerCounts) => (Object.entries(counts) as [FriendReaction, number][]).map(([reaction, count]) => ({ reaction, count }));
  return { myReaction, day: list(day), week: list(week) };
}

const REVIEW_CHEERS: readonly (readonly [string, FriendCheer])[] = [
  ["preview-minji", cheer({ muscle: 2, clap: 1 }, { muscle: 1 })],
  ["self", cheer({ clap: 2, fire: 1 }, { clap: 1 })],
  ["preview-seoyeon", cheer({ clap: 1 }, { clap: 1 }, "clap")],
];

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

function receiveRequests(flow: FriendsAddFlow, names: Record<PreviewName, string>, now: Date): FriendRequest[] {
  const jay: FriendRequest = { id: "preview-request-jay", direction: "incoming", displayName: names.jay, handle: HANDLES.jay, avatarUrl: null, createdAt: ago(now, 95), source: "handle" };
  switch (flow) {
    case "b":
      return [
        { id: "preview-request-ari", direction: "incoming", displayName: ARI.name, handle: ARI.handle, avatarUrl: null, createdAt: ago(now, 12), source: "handle", mutualFriends: [names.minji, names.seoyeon] },
        { ...jay, mutualFriends: [] },
      ];
    case "c":
      // Ari's link opened the app; requests by ID still arrive beside it.
      return [jay];
    default:
      // Ari typed Hana's email.
      return [{ id: "preview-request-ari", direction: "incoming", displayName: ARI.name, handle: ARI.handle, avatarUrl: null, createdAt: ago(now, 12), source: "email" }];
  }
}

export function previewFriendsBoard(scenario: FriendsPreviewScenario, windowEndDay: string, language: DisplayLanguage, now: Date = new Date(), flow: FriendsAddFlow = "a"): FriendsPreviewBoard {
  const names = namesFor(language);
  const fresh = ago(now, 20);
  const stale = ago(now, 2 * 24 * 60);
  const minji = friend("preview-minji", names.minji, HANDLES.minji, HOURS.minji, windowEndDay, fresh, { days: 12, today: false });
  const seoyeon = friend("preview-seoyeon", names.seoyeon, HANDLES.seoyeon, HOURS.seoyeon, windowEndDay, fresh, { days: 7, today: true });
  const junho = friend("preview-junho", names.junho, HANDLES.junho, HOURS.junho, windowEndDay, stale);
  const empty = { suggestions: [], requests: [], news: [], cheers: new Map(REVIEW_CHEERS), me: meFor(ARI.handle), friendLinkCode: ARI_LINK_CODE, pendingLinkCode: null };
  switch (scenario) {
    case "one":
      return { ...empty, selfName: "Ari", selfDays: week(HOURS.self, windowEndDay), friends: [minji], news: reviewNews(windowEndDay, "Ari", names, now).filter((item) => item.friendId === "preview-minji") };
    case "empty":
      return { ...empty, cheers: new Map(), selfName: "Ari", selfDays: week(HOURS.self, windowEndDay), friends: [] };
    case "first":
      return { ...empty, selfName: "Ari", selfDays: week(HOURS.selfLead, windowEndDay), friends: [minji, seoyeon, junho], news: reviewNews(windowEndDay, "Ari", names, now) };
    case "many": {
      const crowd = CROWD.map((person, index) => ({
        ...friend("preview-many-" + index, person.name, person.handle, person.hours, windowEndDay, person.stale ? stale : fresh, { days: person.streak, today: true }),
        hidesMyFocus: person.hides === true,
      }));
      const [long, unbroken, , emoji] = crowd;
      return {
        ...empty,
        cheers: new Map([
          ...REVIEW_CHEERS,
          ["preview-many-0", cheer({ clap: 999, fire: 240, muscle: 31, party: 8, heart: 2 }, { clap: 12 }, "clap")],
          ["preview-many-1", cheer({ party: 12 }, { party: 2 })],
          ["preview-many-3", cheer({ heart: 4, clap: 3 }, { heart: 1 }, "heart")],
          ["self", cheer({ clap: 5, fire: 4, muscle: 3, party: 2, heart: 1 }, { clap: 5, fire: 4 })],
        ]),
        selfName: "Ari",
        selfDays: week(HOURS.self, windowEndDay),
        friends: [...crowd, minji, seoyeon, junho],
        requests: [{ id: "preview-request-long", direction: "incoming", displayName: CROWD[0]?.name ?? "", handle: "alexandria.montgomery", avatarUrl: null, createdAt: ago(now, 180), source: "handle" }],
        news: [
          ...[long, unbroken, emoji].flatMap((person, index) => (person ? [
            news({ id: "preview-many-run-" + index, friendId: person.id, isMine: false, displayName: person.displayName, kind: "focus_run", value: 134, detail: 30, eventDate: windowEndDay, updatedAt: ago(now, 30 + index), reactions: [{ reaction: "clap", count: 12 }] }),
            news({ id: "preview-many-streak-" + index, friendId: person.id, isMine: false, displayName: person.displayName, kind: "friend_streak", value: 30, eventDate: windowEndDay, updatedAt: ago(now, 60 + index) }),
          ] : [])),
          news({ id: "preview-many-mine", friendId: null, isMine: true, displayName: "Ari", kind: "daily_focus", value: 8, eventDate: windowEndDay, updatedAt: ago(now, 90), reactions: [{ reaction: "clap", count: 5 }, { reaction: "fire", count: 4 }, { reaction: "muscle", count: 3 }, { reaction: "party", count: 2 }, { reaction: "heart", count: 1 }], reactors: [] }),
          ...reviewNews(windowEndDay, "Ari", names, now),
        ],
      };
    }
    case "suggest":
      return {
        ...empty,
        selfName: names.doyun,
        me: meFor(HANDLES.doyun),
        selfDays: week(HOURS.selfNew, windowEndDay),
        friends: [],
        friendLinkCode: DOYUN_LINK_CODE,
        suggestions: [{ id: "preview-suggestion-ari", displayName: "Ari", avatarUrl: null, createdAt: fresh, via: flow === "c" ? "link" : "gift" }],
      };
    case "receive":
      return {
        ...empty,
        selfName: names.hana,
        me: meFor(HANDLES.hana),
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
          { id: "preview-request-hana", direction: "incoming", displayName: names.hana, handle: HANDLES.hana, avatarUrl: null, createdAt: ago(now, 180), source: "handle", mutualFriends: flow === "b" ? [names.minji] : null },
          // Sent requests read as what was typed until they are accepted.
          { id: "preview-request-doyun", direction: "outgoing", displayName: "@" + HANDLES.doyun, handle: HANDLES.doyun, avatarUrl: null, createdAt: ago(now, 26 * 60), source: "handle" },
          { id: "preview-request-email", direction: "outgoing", displayName: "seo.jun@example.com", handle: null, avatarUrl: null, createdAt: ago(now, 30 * 60), source: "email" },
        ],
        news: reviewNews(windowEndDay, "Ari", names, now),
      };
  }
}

/**
 * The request Add friend sends in the preview, so it can be clicked through.
 * It reads as the ID or email typed, the way the server answers.
 */
export function previewSentRequest(target: FriendTarget, now: Date = new Date()): FriendRequest {
  const label = friendTargetLabel(target);
  return {
    id: "preview-request-" + label,
    direction: "outgoing",
    displayName: label,
    handle: target.kind === "handle" ? target.handle : null,
    avatarUrl: null,
    createdAt: now.toISOString(),
    source: target.kind,
  };
}

/** Whether a typed ID belongs to someone in the preview; unknown IDs read as not found. */
export function previewHandleExists(handle: string): boolean {
  return PREVIEW_TAKEN_HANDLES.includes(handle) || handle === ARI.handle;
}

/** C: the owner of a preview friend link, or null for a link that stopped working. */
export function previewFriendLinkOwner(code: string): { readonly displayName: string; readonly handle: string | null; readonly avatarUrl: null } | null {
  if (code !== ARI_LINK_CODE) return null;
  return { displayName: ARI.name, handle: ARI.handle, avatarUrl: null };
}

/** Ari's ID, the person most preview invitations come from. */
export function previewAriId(): string {
  return ARI.handle;
}

/** The friend an accepted preview request, suggestion or link becomes. */
export function previewNewFriend(id: string, displayName: string, handle: string | null, windowEndDay: string, now: Date = new Date()): FriendEntry {
  return friend(id, displayName, handle, displayName === ARI.name ? HOURS.ari : HOURS.hana, windowEndDay, now.toISOString());
}
