import { Fragment, useRef, useState } from "react";
import { shiftIsoDate } from "@drifty/domain";
import { formatLocalizedDuration } from "../../lib/formatting";
import { useDismissOnOutsidePress } from "../../lib/useDismissOnOutsidePress";
import type { CommunityFocusPercentileModel } from "../companion/communityFocusPercentile";
import { estimateCommunityFocusPercentile } from "../companion/communityFocusPercentile";
import { useLocalization } from "../localization/LocalizationContext";
import { BellIcon, BellOffIcon, DotsIcon, EyeIcon, EyeOffIcon, UserRemoveIcon } from "./friendsIcons";
import type { FriendGap, FriendNewsItem, FriendReaction, FriendReactionCount, FriendsPeriod } from "./friendsModel";
import { FRIEND_REACTION_EMOJI, FRIEND_REACTIONS } from "./friendsModel";
import type { FriendRequest } from "./friendsService";
import type { FriendsController } from "./useFriendsController";

/**
 * Pieces the Friends page and its layouts under review share: avatars, the
 * friend menu, the standard line, news wording and the five reactions.
 */

export type T = ReturnType<typeof useLocalization>["t"];
export type Language = Parameters<typeof formatLocalizedDuration>[1];

export function Avatar({ name, src, size = 28, self = false }: { readonly name: string; readonly src: string | null; readonly size?: number; readonly self?: boolean }) {
  const style = { width: size, height: size, fontSize: Math.round(size * 0.42) };
  if (src) return <img className="fr-avatar" src={src} alt="" style={style} />;
  return <span className={"fr-avatar" + (self ? " is-self" : "")} style={style} aria-hidden="true">{Array.from(name.trim())[0]?.toUpperCase() ?? "?"}</span>;
}

/** A sent request reads as what was typed: the ID or the email. */
export function pendingRowLabel(request: FriendRequest): string {
  if (request.source === "email") return request.displayName;
  return request.handle && request.source === "handle" ? "@" + request.handle : request.displayName;
}

export function formatSignedDuration(seconds: number, language: Language): string {
  if (Math.abs(seconds) < 60) return "±0";
  return (seconds > 0 ? "+" : "−") + formatLocalizedDuration(Math.abs(seconds), language);
}

export function RowMenu({ name, idLabel, hidden, muted, onHide, onMute, onRemove }: {
  readonly name: string;
  readonly idLabel: string | null;
  readonly hidden: boolean;
  readonly muted: boolean;
  readonly onHide: () => void;
  readonly onMute: () => void;
  readonly onRemove: () => void;
}) {
  const { t } = useLocalization();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useDismissOnOutsidePress(open, () => setOpen(false), [root]);
  const pick = (action: () => void) => () => {
    setOpen(false);
    action();
  };
  return (
    <div className="fr-row__menu" ref={root}>
      <button type="button" className="fr-iconbtn" aria-label={t("friends.rowMenu", { name })} title={t("friends.rowMenu", { name })} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((value) => !value)}><DotsIcon /></button>
      {open ? (
        <div className="fr-menu" role="menu">
          {idLabel ? <span className="fr-menu__label" aria-hidden="true">{idLabel}</span> : null}
          <button type="button" role="menuitem" onClick={pick(onHide)}>{hidden ? <EyeIcon /> : <EyeOffIcon />}{t(hidden ? "friends.menu.show" : "friends.menu.hide", { name })}</button>
          <button type="button" role="menuitem" onClick={pick(onMute)}>{muted ? <BellIcon /> : <BellOffIcon />}{t(muted ? "friends.menu.unmute" : "friends.menu.mute", { name })}</button>
          <button type="button" role="menuitem" className="is-danger" onClick={pick(onRemove)}><UserRemoveIcon />{t("friends.remove")}</button>
        </div>
      ) : null}
    </div>
  );
}

export type StandardInput = {
  readonly period: FriendsPeriod;
  readonly selfSeconds: number;
  readonly usualWeekSeconds: number | null;
  readonly communityModel: CommunityFocusPercentileModel | null;
};

/** "내 평소보다 1시간 28분 많아요" and "리더보드 참가자 중 상위 17%", when each is known. */
export function useStandardParts({ period, selfSeconds, usualWeekSeconds, communityModel }: StandardInput): string[] {
  const { t, effectiveLanguage } = useLocalization();
  const parts: string[] = [];
  const usual = usualWeekSeconds === null ? null : period === "day" ? Math.round(usualWeekSeconds / 7) : usualWeekSeconds;
  if (usual !== null && usual > 0) {
    const difference = selfSeconds - usual;
    const suffix = period === "day" ? "Day" : "";
    parts.push(Math.abs(difference) < 60
      ? t(("friends.standard.usual" + suffix) as "friends.standard.usual", { duration: formatLocalizedDuration(usual, effectiveLanguage) })
      : t((difference > 0 ? "friends.standard.more" + suffix : "friends.standard.less" + suffix) as "friends.standard.more", { duration: formatLocalizedDuration(Math.abs(difference), effectiveLanguage) }));
  }
  const estimate = selfSeconds > 0 ? estimateCommunityFocusPercentile(selfSeconds, communityModel) : null;
  if (estimate) parts.push(t(period === "day" ? "friends.standard.topDay" : "friends.standard.top", { percent: formatTopPercent(estimate.topPercent) }));
  return parts;
}

export function StandardLine(props: StandardInput) {
  const parts = useStandardParts(props);
  if (parts.length === 0) return null;
  return <p className="fr-standard">{parts.map((part, index) => <Fragment key={index}>{index > 0 ? <span aria-hidden="true"> · </span> : null}<span>{part}</span></Fragment>)}</p>;
}

export function formatTopPercent(value: number): string {
  if (value >= 10) return String(Math.round(value));
  return value.toFixed(1).replace(/\.0$/u, "");
}

export function gapText(t: T, gap: FriendGap, name: string, language: Language): string {
  if (gap.kind === "tied") return t("friends.compare.tied", { name });
  const duration = formatLocalizedDuration(gap.seconds, language);
  return t(gap.kind === "friendAhead" ? "friends.compare.friendAhead" : "friends.compare.selfAhead", { name, duration });
}

export function newsWhen(t: T, item: FriendNewsItem, windowEndDay: string, locale: string): string {
  if (item.kind === "weekly_top") return t("friends.news.thisWeek");
  if (item.eventDate === windowEndDay) return t("friends.news.today");
  if (item.eventDate === shiftIsoDate(windowEndDay, -1)) return t("friends.news.yesterday");
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(new Date(item.eventDate + "T12:00:00"));
}

export function newsTitle(t: T, item: FriendNewsItem): string {
  const name = item.displayName;
  switch (item.kind) {
    case "daily_focus":
      return item.isMine ? t("friends.news.dailyFocusMine", { hours: item.value }) : t("friends.news.dailyFocus", { name, hours: item.value });
    case "focus_run":
      return item.isMine ? t("friends.news.focusRunMine", { days: item.detail ?? 7 }) : t("friends.news.focusRun", { name, days: item.detail ?? 7 });
    case "friend_streak":
      return t("friends.news.streak", { name, count: item.value });
    case "weekly_top":
      return item.isMine ? t("friends.news.weeklyTopMine") : t("friends.news.weeklyTop", { name });
  }
}

export function newsDetail(t: T, item: FriendNewsItem, language: Language): string | null {
  switch (item.kind) {
    case "focus_run":
      return t("friends.news.focusRunDetail", { duration: formatLocalizedDuration(item.value * 60, language) });
    case "friend_streak":
      return t("friends.news.streakDetail");
    case "weekly_top":
      return t("friends.news.weeklyTopDetail", { count: item.value });
    default:
      return null;
  }
}

export function ReactionTotals({ counts }: { readonly counts: readonly FriendReactionCount[] }) {
  const { t } = useLocalization();
  if (counts.length === 0) return <span className="fr-news__none">{t("friends.news.noReactions")}</span>;
  return (
    <span className="fr-kudos">
      {counts.map((entry) => (
        <span key={entry.reaction} className="fr-kudo is-on" title={t(("friends.reaction." + entry.reaction) as "friends.reaction.clap")}>
          <span aria-hidden="true">{FRIEND_REACTION_EMOJI[entry.reaction]}</span><b>{entry.count}</b>
          <span className="sr-only">{t(("friends.reaction." + entry.reaction) as "friends.reaction.clap")}</span>
        </span>
      ))}
    </span>
  );
}

/**
 * A plain press sends a clap or takes one's reaction back; hovering or tabbing
 * in opens the five reactions to pick from.
 */
export function ReactionControl({ item, onReact }: { readonly item: FriendNewsItem; readonly onReact: FriendsController["react"] }) {
  const { t } = useLocalization();
  const total = item.reactions.reduce((sum, entry) => sum + entry.count, 0);
  const shown: FriendReaction = item.myReaction ?? item.reactions[0]?.reaction ?? "clap";
  const label = (reaction: FriendReaction) => t(("friends.reaction." + reaction) as "friends.reaction.clap");
  return (
    <span className="fr-react">
      <span className="fr-react__picker" role="group" aria-label={t("friends.react.pick")}>
        {FRIEND_REACTIONS.map((reaction) => (
          <button
            key={reaction}
            type="button"
            aria-pressed={item.myReaction === reaction}
            aria-label={label(reaction)}
            title={label(reaction)}
            onClick={() => void onReact(item.id, item.myReaction === reaction ? null : reaction)}
          >
            {FRIEND_REACTION_EMOJI[reaction]}
          </button>
        ))}
      </span>
      <button
        type="button"
        className={"fr-kudo fr-react__main" + (item.myReaction ? " is-on" : "")}
        aria-pressed={item.myReaction !== null}
        aria-label={item.myReaction ? t("friends.react.remove", { reaction: label(item.myReaction) }) : t("friends.react.send", { reaction: label("clap") })}
        onClick={() => void onReact(item.id, item.myReaction ? null : "clap")}
      >
        <span aria-hidden="true">{FRIEND_REACTION_EMOJI[shown]}</span>
        {total > 0 ? <b>{total}</b> : null}
      </button>
    </span>
  );
}
