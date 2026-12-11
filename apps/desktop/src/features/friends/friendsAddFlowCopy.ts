import { useMemo } from "react";
import { useLocalization } from "../localization/LocalizationContext";

/**
 * Review copy for flows B and C, the parts flow A does not have, in Korean
 * and English only. These flows exist for the owner's review; the chosen one
 * moves into the translation tables for every app language and the others
 * are removed.
 */
const EN = {
  "c.headerInvite": "Invite",
  "c.row": "Send your friend link",
  "c.rowBody": "New to Drifty: {{days}} days of Pro. Already on Drifty: friends right away",
  "c.emptyBody": "One friend link does it. Someone new gets {{days}} days of Pro, and someone already on Drifty opens it and becomes your friend in the app.",
  "c.emptyPrimary": "Send friend link",
  "c.invite.linkLabel": "Your friend link",
  "c.invite.pointNew": "Someone new gets **{{days}} days of Pro** and becomes your friend with **one tap** after signing up",
  "c.invite.pointNewNoGift": "Someone new becomes your friend with **one tap** after signing up",
  "c.invite.pointExisting": "Someone already on Drifty opens it and becomes your friend **right in the app**",
  "c.invite.regenerate": "Make a new link",
  "c.invite.regenerateHint": "If the link spread further than you meant, make a new one. The old link stops working at once.",
  "c.invite.regenerated": "New link ready. The old one no longer opens.",
  "c.invite.byId": "Know their ID or email?",
  "c.addSwitch": "Don't know their ID or email?",
  "c.link.title": "Become friends with {{name}}",
  "c.link.body": "You opened {{name}}'s friend link. You'll see only each other's daily focus totals.",
  "c.link.accept": "Become friends",
  "c.link.dismiss": "Not now",
  "c.link.invalidTitle": "This link no longer works",
  "c.link.invalidBody": "Its owner may have made a new one. Ask them for the new link.",
  "c.link.ownTitle": "This is your friend link",
  "c.link.ownBody": "Send it to a friend; it opens here for them.",
  "c.link.already": "You're already friends with {{name}}.",
  "c.link.unsupported": "Friend links open once this version of Drifty supports them.",
  "c.suggestTitle": "You joined through {{name}}'s friend link",
  "b.scopeLabel": "Who can send you requests",
  "b.scope.everyone": "Everyone",
  "b.scope.friendsOfFriends": "Friends of friends",
  "b.scope.nobody": "No one",
  "b.scopeHint": "Invite links and requests you send still work with any choice.",
  "b.mutual": "{{count}} mutual friends · {{names}}",
  "b.noMutual": "No mutual friends. Make sure you know them before accepting.",
  "source.handle": "Sent to your ID",
  "source.link": "Through your friend link",
  "layout.vsAhead": "{{duration}} more than you",
  "layout.vsBehind": "{{duration}} less than you",
  "layout.vsTied": "Same as you",
  "layout.myRank": "#{{rank}} of {{count}} this week",
  "layout.myRankDay": "#{{rank}} of {{count}} today",
  "layout.pending": "Waiting for them to accept",
  "layout.requestBody": "Accept to see each other's daily focus totals",
  "layout.noNews": "No news this week",
  "layout.streakShort": "{{count}}-day streak",
  "layout.streakNone": "No streak yet",
  "layout.riskSelf": "{{duration}} to go today",
  "layout.riskFriend": "Waiting on {{name}} today",
  "layout.riskBoth": "Both to go today",
  "layout.friend": "Friend",
  "layout.tabFriends": "Friends {{count}}",
  "layout.tabPending": "Pending {{count}}",
  "layout.tabPendingNone": "Pending",
  "layout.tabsAria": "Friends and pending requests",
  "layout.newRequests": "New requests",
  "layout.received": "Received",
  "layout.noPending": "No pending requests",
} as const;

export type FriendsFlowCopyKey = keyof typeof EN;

const KO: Record<FriendsFlowCopyKey, string> = {
  "c.headerInvite": "친구 초대",
  "c.row": "친구 링크 보내기",
  "c.rowBody": "처음 쓰는 친구는 Pro {{days}}일, 이미 쓰는 친구는 바로 친구",
  "c.emptyBody": "친구 링크 하나면 돼요. 처음 쓰는 친구는 Pro {{days}}일을 받고, 이미 쓰는 친구는 링크를 열어 앱에서 바로 친구가 돼요.",
  "c.emptyPrimary": "친구 링크 보내기",
  "c.invite.linkLabel": "내 친구 링크",
  "c.invite.pointNew": "처음 쓰는 친구는 **Pro {{days}}일**을 받고, 가입하면 **한 번 눌러** 친구가 돼요",
  "c.invite.pointNewNoGift": "처음 쓰는 친구는 가입하면 **한 번 눌러** 친구가 돼요",
  "c.invite.pointExisting": "이미 쓰는 친구는 링크를 열면 **앱에서 바로** 친구가 돼요",
  "c.invite.regenerate": "새 링크 만들기",
  "c.invite.regenerateHint": "링크가 생각보다 널리 퍼졌다면 새로 만드세요. 예전 링크는 바로 멈춰요.",
  "c.invite.regenerated": "새 링크를 만들었어요. 예전 링크는 더 이상 열리지 않아요.",
  "c.invite.byId": "친구 아이디나 이메일을 알고 있나요?",
  "c.addSwitch": "아이디나 이메일을 모르면 링크를 보내세요",
  "c.link.title": "{{name}}님과 친구 맺기",
  "c.link.body": "{{name}}님의 친구 링크로 열었어요. 서로 하루 집중 합계만 보여요.",
  "c.link.accept": "친구 맺기",
  "c.link.dismiss": "나중에",
  "c.link.invalidTitle": "이 링크는 더 이상 쓸 수 없어요",
  "c.link.invalidBody": "보낸 사람이 새 링크를 만들었을 수 있어요. 새 링크를 받아 주세요.",
  "c.link.ownTitle": "내 친구 링크예요",
  "c.link.ownBody": "친구에게 보내면 친구의 앱에서 이렇게 열려요.",
  "c.link.already": "이미 {{name}}님과 친구예요.",
  "c.link.unsupported": "이 버전의 Drifty는 아직 친구 링크를 열 수 없어요.",
  "c.suggestTitle": "{{name}}님의 친구 링크로 가입했어요",
  "b.scopeLabel": "친구 요청 받기",
  "b.scope.everyone": "누구나",
  "b.scope.friendsOfFriends": "친구의 친구만",
  "b.scope.nobody": "받지 않기",
  "b.scopeHint": "어느 쪽을 골라도 초대 링크와 내가 보낸 요청으로는 친구가 될 수 있어요.",
  "b.mutual": "공통 친구 {{count}}명 · {{names}}",
  "b.noMutual": "공통 친구가 없어요. 아는 사람인지 확인하고 수락하세요.",
  "source.handle": "아이디로 보낸 요청",
  "source.link": "친구 링크로 보낸 요청",
  "layout.vsAhead": "나보다 {{duration}} 많아요",
  "layout.vsBehind": "나보다 {{duration}} 적어요",
  "layout.vsTied": "나와 같아요",
  "layout.myRank": "이번 주 {{count}}명 중 {{rank}}위",
  "layout.myRankDay": "오늘 {{count}}명 중 {{rank}}위",
  "layout.pending": "수락을 기다리는 요청",
  "layout.requestBody": "수락하면 하루 집중 합계를 서로 봐요",
  "layout.noNews": "이번 주 소식은 아직 없어요",
  "layout.streakShort": "{{count}}일 연속",
  "layout.streakNone": "연속 기록 없음",
  "layout.riskSelf": "오늘 나 {{duration}} 남음",
  "layout.riskFriend": "오늘 {{name}}님만 남음",
  "layout.riskBoth": "오늘 둘 다 남음",
  "layout.friend": "친구",
  "layout.tabFriends": "친구 {{count}}",
  "layout.tabPending": "대기 중 {{count}}",
  "layout.tabPendingNone": "대기 중",
  "layout.tabsAria": "친구와 대기 중인 요청",
  "layout.newRequests": "새 요청",
  "layout.received": "받은 요청",
  "layout.noPending": "대기 중인 요청이 없어요",
};

export type FriendsFlowCopy = (key: FriendsFlowCopyKey, values?: Readonly<Record<string, string | number>>) => string;

export function friendsFlowCopy(language: string): FriendsFlowCopy {
  const table: Record<FriendsFlowCopyKey, string> = language === "ko" ? KO : EN;
  return (key, values) => table[key].replace(/\{\{(\w+)\}\}/gu, (whole, name: string) => (values && name in values ? String(values[name]) : whole));
}

export function useFriendsFlowCopy(): FriendsFlowCopy {
  const { effectiveLanguage } = useLocalization();
  return useMemo(() => friendsFlowCopy(effectiveLanguage), [effectiveLanguage]);
}

export const FRIENDS_FLOW_COPY_TABLES = { en: EN, ko: KO } as const;
