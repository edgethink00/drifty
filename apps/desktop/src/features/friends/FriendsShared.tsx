import { useRef, useState } from "react";
import { shiftIsoDate } from "@drifty/domain";
import { useDismissOnOutsidePress } from "../../lib/useDismissOnOutsidePress";
import { useLocalization } from "../localization/LocalizationContext";
import { BellIcon, BellOffIcon, DotsIcon, EyeIcon, EyeOffIcon, SmileIcon, UserRemoveIcon } from "./friendsIcons";
import type { FriendNewsItem, FriendReaction, FriendReactionCount } from "./friendsModel";
import { FRIEND_REACTION_EMOJI, FRIEND_REACTIONS } from "./friendsModel";
import type { FriendRequest } from "./friendsService";
import type { FriendsController } from "./useFriendsController";

/**
 * Pieces the Friends page and its layouts under review share: avatars, the
 * friend menu, news wording and the five reactions.
 */

export type T = ReturnType<typeof useLocalization>["t"];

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

/** News beside the person it is about, without their name. */
export function shortNews(t: T, item: FriendNewsItem): string {
  switch (item.kind) {
    case "daily_focus": return t("friends.news.shortDay", { hours: item.value });
    case "focus_run": return t("friends.news.shortRun", { days: item.detail ?? 7 });
    case "friend_streak": return t("friends.news.shortStreak", { count: item.value });
    case "weekly_top": return t("friends.news.weeklyTopMine");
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

type ReactionLabel = (reaction: FriendReaction) => string;
function useReactionLabel(): ReactionLabel {
  const { t } = useLocalization();
  return (reaction) => t(("friends.reaction." + reaction) as "friends.reaction.clap");
}

function ReactionPicker({ mine, onPick }: { readonly mine: FriendReaction | null; readonly onPick: (reaction: FriendReaction | null) => void }) {
  const { t } = useLocalization();
  const label = useReactionLabel();
  return (
    <span className="fr-react__picker" role="group" aria-label={t("friends.react.pick")}>
      {FRIEND_REACTIONS.map((reaction) => (
        <button key={reaction} type="button" aria-pressed={mine === reaction} aria-label={label(reaction)} title={label(reaction)} onClick={() => onPick(mine === reaction ? null : reaction)}>
          {FRIEND_REACTION_EMOJI[reaction]}
        </button>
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
  const label = useReactionLabel();
  const total = item.reactions.reduce((sum, entry) => sum + entry.count, 0);
  const shown: FriendReaction = item.myReaction ?? item.reactions[0]?.reaction ?? "clap";
  return (
    <span className="fr-react">
      <ReactionPicker mine={item.myReaction} onPick={(reaction) => void onReact(item.id, reaction)} />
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

/** Up to three emoji and how many people sent them, with nothing around them. */
function CheerFaces({ counts }: { readonly counts: readonly FriendReactionCount[] }) {
  return (
    <>
      <span className="fr-cheer__faces" aria-hidden="true">{counts.slice(0, 3).map((entry) => <span key={entry.reaction}>{FRIEND_REACTION_EMOJI[entry.reaction]}</span>)}</span>
      <b>{counts.reduce((sum, entry) => sum + entry.count, 0)}</b>
    </>
  );
}

/** Emoji on a person's focus: read-only on one's own row, a press joins the first one shown. */
export function Cheer({ counts, mine, onCheer }: { readonly counts: readonly FriendReactionCount[]; readonly mine: FriendReaction | null; readonly onCheer: ((reaction: FriendReaction | null) => void) | null }) {
  const { t } = useLocalization();
  const label = useReactionLabel();
  if (!onCheer) {
    if (counts.length === 0) return null;
    return <span className="fr-cheer" title={counts.map((entry) => label(entry.reaction) + " " + entry.count).join(" · ")}><CheerFaces counts={counts} /></span>;
  }
  const next = counts[0]?.reaction ?? "clap";
  return (
    <span className="fr-react">
      <ReactionPicker mine={mine} onPick={onCheer} />
      <button
        type="button"
        className={"fr-cheer" + (mine ? " is-on" : "")}
        aria-pressed={mine !== null}
        aria-label={mine ? t("friends.react.remove", { reaction: label(mine) }) : t("friends.react.send", { reaction: label(next) })}
        onClick={() => onCheer(mine ? null : next)}
      >
        {counts.length > 0 ? <CheerFaces counts={counts} /> : <SmileIcon />}
      </button>
    </span>
  );
}
