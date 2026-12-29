import { useState, type ReactNode } from "react";
import { formatLocalizedDuration, localeForDisplayLanguage } from "../../lib/formatting";
import { useLocalization } from "../localization/LocalizationContext";
import { Avatar, Cheer, RowMenu } from "./FriendsShared";
import { EyeOffIcon, FlameIcon, LinkIcon, UserPlusIcon } from "./friendsIcons";
import type { FriendCheer, FriendsPeriod, FriendStanding } from "./friendsModel";
import { isFriendWeekStale, NO_FRIEND_CHEER } from "./friendsModel";
import type { FriendRequest } from "./friendsService";
import "./friendsList.css";

/**
 * The Friends list (owner decision 2026-12-28): one line a person with a name,
 * the days in a row together, emoji and a figure. Sizes follow the list the
 * owner pointed at (Capy): 36px group bars, 44px rows, 13px text, 20px avatars.
 * Rows never stretch to fill the window; what is left below stays empty.
 */
export type FriendsListProps = {
  readonly period: FriendsPeriod;
  readonly standings: readonly FriendStanding[];
  readonly requests: readonly FriendRequest[];
  readonly inviteBody: string;
  readonly onRespond: (request: FriendRequest) => (accept: boolean) => Promise<boolean>;
  readonly cheers: ReadonlyMap<string, FriendCheer>;
  readonly onCheer: (entry: FriendStanding, reaction: FriendCheer["myReaction"]) => void;
  readonly onInvite: () => void;
  readonly onAdd: () => void;
  readonly onHide: (entry: FriendStanding) => void;
  readonly onRemove: (entry: FriendStanding) => void;
};

export function FriendsList(props: FriendsListProps) {
  const { t } = useLocalization();
  const { period, standings, requests } = props;
  const alone = !standings.some((entry) => !entry.isSelf);
  return (
    <div className="frl">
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
            cheer={props.cheers.get(entry.id) ?? NO_FRIEND_CHEER}
            period={period}
            onCheer={(reaction) => props.onCheer(entry, reaction)}
            onHide={() => props.onHide(entry)}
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

function PersonRow({ entry, cheer, period, onCheer, onHide, onRemove }: {
  readonly entry: FriendStanding;
  readonly cheer: FriendCheer;
  readonly period: FriendsPeriod;
  readonly onCheer: (reaction: FriendCheer["myReaction"]) => void;
  readonly onHide: () => void;
  readonly onRemove: () => void;
}) {
  const { t, effectiveLanguage } = useLocalization();
  const locale = localeForDisplayLanguage(effectiveLanguage);
  const stale = isFriendWeekStale(entry.updatedAt) && entry.updatedAt
    ? t("friends.updated", { date: new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(new Date(entry.updatedAt)) })
    : null;
  const streak = !entry.isSelf && (entry.streakDays ?? 0) >= 2 ? entry.streakDays ?? 0 : 0;
  const name = entry.isSelf ? t("friends.you") : entry.displayName;
  return (
    <li className="frl-row frl-person">
      <Avatar name={entry.displayName} src={entry.avatarUrl} size={20} />
      <span className="frl-name">
        <b title={entry.isSelf ? undefined : entry.displayName}>{name}</b>
        {streak ? <Mark label={t("friends.streakBadge", { count: streak, name: entry.displayName })}><FlameIcon />{streak}</Mark> : null}
        {entry.hidesMyFocus ? <Mark label={t("friends.hiddenByMe")}><EyeOffIcon /></Mark> : null}
      </span>
      <span className="frl-menu">
        {entry.isSelf ? null : <RowMenu name={entry.displayName} idLabel={entry.handle ? "@" + entry.handle : null} hidden={entry.hidesMyFocus === true} onHide={onHide} onRemove={onRemove} />}
      </span>
      <Cheer counts={cheer[period]} mine={cheer.myReaction} onCheer={entry.isSelf ? null : onCheer} />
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
      <button type="button" className="app-btn app-btn--quiet app-btn--compact fr-pill" disabled={busy !== null} aria-busy={busy === "decline"} onClick={() => void run(false)}>{t("friends.request.decline")}</button>
      <button type="button" className="app-btn app-btn--secondary app-btn--compact fr-pill" disabled={busy !== null} aria-busy={busy === "accept"} onClick={() => void run(true)}>{t("friends.request.accept")}</button>
    </li>
  );
}
