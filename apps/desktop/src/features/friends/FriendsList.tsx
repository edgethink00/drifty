import { useState, type ReactNode } from "react";
import { formatLocalizedDuration, localeForDisplayLanguage } from "../../lib/formatting";
import { useLocalization } from "../localization/LocalizationContext";
import { Avatar, Cheer, newsTitle, newsWhen, ReactionControl, ReactionTotals, RowMenu, shortNews } from "./FriendsShared";
import type { FriendsLayout } from "./friendsAddFlow";
import { EyeOffIcon, FlameIcon, LinkIcon, UserPlusIcon } from "./friendsIcons";
import type { FriendCheer, FriendNewsItem, FriendsPeriod, FriendStanding } from "./friendsModel";
import { isFriendWeekStale, latestNewsByPerson, NO_FRIEND_CHEER } from "./friendsModel";
import type { FriendRequest } from "./friendsService";
import type { FriendsController } from "./useFriendsController";
import "./friendsList.css";

/**
 * The Friends list, at the sizes of the list the owner pointed at (Capy,
 * 2026-12-27): 36px group bars, 44px rows, 13px text, 20px avatars, 24px chips.
 * Rows never stretch to fill the window; what is left below stays empty.
 *
 *  list   one line a person, with their latest news as a chip
 *  plain  a name, a figure and emoji; no news and no chip (owner, 2026-12-28)
 */
export type FriendsListProps = {
  readonly look: FriendsLayout;
  readonly period: FriendsPeriod;
  readonly windowEndDay: string;
  readonly standings: readonly FriendStanding[];
  readonly news: readonly FriendNewsItem[];
  readonly requests: readonly FriendRequest[];
  readonly inviteBody: string;
  readonly onRespond: (request: FriendRequest) => (accept: boolean) => Promise<boolean>;
  readonly onReact: FriendsController["react"];
  readonly cheers: ReadonlyMap<string, FriendCheer>;
  readonly onCheer: FriendsController["cheer"];
  readonly onInvite: () => void;
  readonly onAdd: () => void;
  readonly onHide: (entry: FriendStanding) => void;
  readonly onMute: (entry: FriendStanding) => void;
  readonly onRemove: (entry: FriendStanding) => void;
};

export function FriendsList(props: FriendsListProps) {
  const { t } = useLocalization();
  const { look, period, windowEndDay, standings, requests } = props;
  const latest = latestNewsByPerson(props.news, period, windowEndDay);
  const alone = !standings.some((entry) => !entry.isSelf);
  return (
    <div className={"frl is-" + look}>
      {requests.length > 0 ? (
        <Group title={t("friends.list.requests")} count={requests.length}>
          {requests.map((request) => <RequestRow key={request.id} request={request} onRespond={props.onRespond(request)} />)}
        </Group>
      ) : null}
      <Group title={t(period === "day" ? "friends.listTitleDay" : "friends.listTitle")}>
        {standings.map((entry) => (
          <PersonRow
            key={entry.id}
            entry={entry}
            item={latest.get(entry.isSelf ? "self" : entry.id)}
            cheer={look === "plain" ? props.cheers.get(entry.id) ?? NO_FRIEND_CHEER : null}
            period={period}
            windowEndDay={windowEndDay}
            onReact={props.onReact}
            onCheer={(reaction) => props.onCheer(entry.id, reaction)}
            onHide={() => props.onHide(entry)}
            onMute={() => props.onMute(entry)}
            onRemove={() => props.onRemove(entry)}
          />
        ))}
        {alone ? (
          <>
            <ActionRow icon={<LinkIcon />} label={t("friends.invite.row")} note={props.inviteBody} onClick={props.onInvite} />
            <ActionRow icon={<UserPlusIcon />} label={t("friends.invite.addById")} onClick={props.onAdd} />
          </>
        ) : null}
      </Group>
    </div>
  );
}

function Group({ title, count, children }: { readonly title: string; readonly count?: number; readonly children: ReactNode }) {
  return (
    <section className="frl-group" aria-label={title}>
      <h2>{title}{count ? <span>{count}</span> : null}</h2>
      <ul>{children}</ul>
    </section>
  );
}

function PersonRow({ entry, item, cheer, period, windowEndDay, onReact, onCheer, onHide, onMute, onRemove }: {
  readonly entry: FriendStanding;
  readonly item: FriendNewsItem | undefined;
  /** Set in the plain list, which shows neither news nor streaks. */
  readonly cheer: FriendCheer | null;
  readonly period: FriendsPeriod;
  readonly windowEndDay: string;
  readonly onReact: FriendsController["react"];
  readonly onCheer: (reaction: FriendCheer["myReaction"]) => void;
  readonly onHide: () => void;
  readonly onMute: () => void;
  readonly onRemove: () => void;
}) {
  const { t, effectiveLanguage } = useLocalization();
  const locale = localeForDisplayLanguage(effectiveLanguage);
  const stale = isFriendWeekStale(entry.updatedAt) && entry.updatedAt
    ? t("friends.updated", { date: new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(new Date(entry.updatedAt)) })
    : null;
  // A streak in the news already names its days; do not say it twice.
  const streak = !cheer && !entry.isSelf && item?.kind !== "friend_streak" && (entry.streakDays ?? 0) >= 2 ? entry.streakDays ?? 0 : 0;
  const name = entry.isSelf ? t("friends.you") : entry.displayName;
  const reactions = item ? (item.isMine ? (item.reactions.length > 0 ? <ReactionTotals counts={item.reactions} /> : null) : <ReactionControl item={item} onReact={onReact} />) : null;
  return (
    <li className="frl-row frl-person">
      <Avatar name={entry.displayName} src={entry.avatarUrl} size={20} />
      <span className="frl-name">
        <b title={entry.isSelf ? undefined : entry.displayName}>{name}</b>
        {streak ? <Mark label={t("friends.streakBadge", { count: streak, name: entry.displayName })}><FlameIcon />{streak}</Mark> : null}
        {entry.hidesMyFocus ? <Mark label={t("friends.hiddenByMe")}><EyeOffIcon /></Mark> : null}
      </span>
      {item && !cheer ? (
        <span className="frl-chip">
          <span title={newsTitle(t, item) + " · " + newsWhen(t, item, windowEndDay, locale)}>{shortNews(t, item)}</span>
          {reactions}
        </span>
      ) : null}
      <span className="frl-menu">
        {entry.isSelf ? null : <RowMenu name={entry.displayName} idLabel={entry.handle ? "@" + entry.handle : null} hidden={entry.hidesMyFocus === true} muted={entry.mutesNews === true} onHide={onHide} onMute={onMute} onRemove={onRemove} />}
      </span>
      {cheer ? <Cheer counts={cheer[period]} mine={cheer.myReaction} onCheer={entry.isSelf ? null : onCheer} /> : null}
      <span className={"frl-time" + (stale ? " is-stale" : "")} title={stale ?? undefined}>
        {formatLocalizedDuration(entry.totalSeconds, effectiveLanguage)}
        {stale ? <span className="sr-only">{stale}</span> : null}
      </span>
    </li>
  );
}

function Mark({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return <span className="frl-mark" title={label}>{children}<span className="sr-only">{label}</span></span>;
}

function ActionRow({ icon, label, note, onClick }: { readonly icon: ReactNode; readonly label: string; readonly note?: string; readonly onClick: () => void }) {
  return (
    <li>
      <button type="button" className="frl-row frl-action" onClick={onClick}>
        <span className="frl-action__icon" aria-hidden="true">{icon}</span>
        <b>{label}</b>
        {note ? <span className="frl-note">{note}</span> : null}
      </button>
    </li>
  );
}

/** An incoming request: who, their ID, what accepting shares, accept or decline. */
function RequestRow({ request, onRespond }: { readonly request: FriendRequest; readonly onRespond: (accept: boolean) => Promise<boolean> }) {
  const { t } = useLocalization();
  const [busy, setBusy] = useState<"accept" | "decline" | null>(null);
  const [failed, setFailed] = useState(false);
  const run = async (accept: boolean) => {
    setBusy(accept ? "accept" : "decline");
    setFailed(false);
    const ok = await onRespond(accept);
    setBusy(null);
    if (!ok) setFailed(true);
  };
  return (
    <li className="frl-row frl-request" aria-label={t("friends.request.title", { name: request.displayName })}>
      <Avatar name={request.displayName} src={request.avatarUrl} size={20} />
      <b title={[request.handle ? "@" + request.handle : null, request.source === "email" ? t("friends.request.viaEmail") : null].filter(Boolean).join(" · ") || undefined}>{request.displayName}</b>
      <span className="frl-note">{failed ? <span className="fr-error" role="alert">{t("friends.request.failed")}</span> : t("friends.request.body")}</span>
      <button type="button" className="frl-btn" disabled={busy !== null} aria-busy={busy === "decline"} onClick={() => void run(false)}>{t("friends.request.decline")}</button>
      <button type="button" className="frl-btn is-strong" disabled={busy !== null} aria-busy={busy === "accept"} onClick={() => void run(true)}>{t("friends.request.accept")}</button>
    </li>
  );
}
