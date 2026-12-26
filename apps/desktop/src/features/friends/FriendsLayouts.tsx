import { useState } from "react";
import { formatLocalizedDuration, localeForDisplayLanguage } from "../../lib/formatting";
import { useLocalization } from "../localization/LocalizationContext";
import { Avatar, newsTitle, newsWhen, ReactionControl, ReactionTotals, RowMenu } from "./FriendsShared";
import type { FriendsAddFlow, FriendsLayout } from "./friendsAddFlow";
import { useFriendsFlowCopy } from "./friendsAddFlowCopy";
import { EyeOffIcon, FlameIcon } from "./friendsIcons";
import type { FriendNewsItem, FriendStanding } from "./friendsModel";
import { isFriendWeekStale } from "./friendsModel";
import type { FriendRequest } from "./friendsService";
import type { FriendsController } from "./useFriendsController";
import "./friendsLayouts.css";

/**
 * The Friends tab cut to what it needs (owner, 2026-12-11). People in focus order with the chosen period's total and the
 * streak count, and friend news with its reactions beside them (Discord,
 * Spotify). An incoming request is one line above; requests the person sent
 * live in the add dialog. A total that has not been updated for a day and a
 * half is dimmed, and a friend the person hides from keeps a mark. No rank numbers, gaps, bars, days, standard line,
 * reaction digest or privacy footnote.
 */

export type FriendsLayoutProps = {
  readonly layout: Exclude<FriendsLayout, "current">;
  readonly flow: FriendsAddFlow;
  readonly windowEndDay: string;
  readonly standings: readonly FriendStanding[];
  readonly news: readonly FriendNewsItem[];
  readonly onReact: FriendsController["react"];
  readonly inviteDays: number;
  readonly showGift: boolean;
  readonly onInvite: () => void;
  readonly onAdd: () => void;
  readonly onHide: (entry: FriendStanding) => void;
  readonly onMute: (entry: FriendStanding) => void;
  readonly onRemove: (entry: FriendStanding) => void;
};

export function FriendsLayoutBody(props: FriendsLayoutProps) {
  const { t } = useLocalization();
  if (!props.standings.some((entry) => !entry.isSelf)) return <LayoutEmpty {...props} />;
  return (
    <div className="frx-min">
      <section className="fr-card frx-list" aria-label={t("friends.listTitle")}>
        <ol className="frx-people">
          {props.standings.map((entry) => (
            <PersonRow
              key={entry.id}
              entry={entry}
              onHide={() => props.onHide(entry)}
              onMute={() => props.onMute(entry)}
              onRemove={() => props.onRemove(entry)}
            />
          ))}
        </ol>
      </section>
      <NewsPanel news={props.news} windowEndDay={props.windowEndDay} onReact={props.onReact} />
    </div>
  );
}

/** An incoming request: who, their ID, what accepting shares, accept or decline. */
export function RequestStrip({ request, onRespond }: { readonly request: FriendRequest; readonly onRespond: (accept: boolean) => Promise<boolean> }) {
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
    <section className="fr-card frx-request" aria-label={t("friends.request.title", { name: request.displayName })}>
      <Avatar name={request.displayName} src={request.avatarUrl} size={28} />
      <p>
        <strong>{t("friends.request.title", { name: request.displayName })}</strong>
        {request.handle ? <span>@{request.handle}</span> : null}
        <span className="frx-request__shares">{t("friends.request.body")}</span>
        {failed ? <span className="fr-error" role="alert">{t("friends.request.failed")}</span> : null}
      </p>
      <div className="frx-request__actions">
        <button type="button" className="app-btn app-btn--primary app-btn--compact" disabled={busy !== null} aria-busy={busy === "accept"} onClick={() => void run(true)}>{t("friends.request.accept")}</button>
        <button type="button" className="app-btn app-btn--secondary app-btn--compact" disabled={busy !== null} aria-busy={busy === "decline"} onClick={() => void run(false)}>{t("friends.request.decline")}</button>
      </div>
    </section>
  );
}

function PersonRow({ entry, onHide, onMute, onRemove }: {
  readonly entry: FriendStanding;
  readonly onHide: () => void;
  readonly onMute: () => void;
  readonly onRemove: () => void;
}) {
  const { t, effectiveLanguage } = useLocalization();
  const stale = isFriendWeekStale(entry.updatedAt) && entry.updatedAt
    ? t("friends.updated", { date: new Intl.DateTimeFormat(localeForDisplayLanguage(effectiveLanguage), { month: "short", day: "numeric" }).format(new Date(entry.updatedAt)) })
    : null;
  const streak = !entry.isSelf && (entry.streakDays ?? 0) >= 2 ? entry.streakDays ?? 0 : 0;
  return (
    <li className={"frx-person" + (entry.isSelf ? " is-self" : "")}>
      <Avatar name={entry.displayName} src={entry.avatarUrl} self={entry.isSelf} />
      <span className="frx-person__name">
        <strong>{entry.isSelf ? t("friends.you") : entry.displayName}</strong>
        {streak ? <span className="frx-streak" title={t("friends.streakBadge", { count: streak, name: entry.displayName })}><FlameIcon />{streak}<span className="sr-only">{t("friends.streakBadge", { count: streak, name: entry.displayName })}</span></span> : null}
        {entry.hidesMyFocus ? <span className="frx-streak" title={t("friends.hiddenByMe")}><EyeOffIcon /><span className="sr-only">{t("friends.hiddenByMe")}</span></span> : null}
      </span>
      <span className={"frx-person__time" + (stale ? " is-stale" : "")} title={stale ?? undefined}>{formatLocalizedDuration(entry.totalSeconds, effectiveLanguage)}{stale ? <span className="sr-only">{stale}</span> : null}</span>
      <span className="frx-person__menu">
        {entry.isSelf ? null : <RowMenu name={entry.displayName} idLabel={entry.handle ? "@" + entry.handle : null} hidden={entry.hidesMyFocus === true} muted={entry.mutesNews === true} onHide={onHide} onMute={onMute} onRemove={onRemove} />}
      </span>
    </li>
  );
}

function NewsPanel({ news, windowEndDay, onReact }: { readonly news: readonly FriendNewsItem[]; readonly windowEndDay: string; readonly onReact: FriendsController["react"] }) {
  const { t, effectiveLanguage } = useLocalization();
  const locale = localeForDisplayLanguage(effectiveLanguage);
  return (
    <section className="fr-card frx-news" aria-labelledby="frx-news-title">
      <div className="fr-cardhead"><h2 id="frx-news-title" className="fr-label">{t("friends.news.title")}</h2></div>
      {news.length === 0 ? <p className="frx-quiet">{t("friends.news.none")}</p> : (
        <ul className="frx-newslist">
          {news.map((item) => (
            <li key={item.id} className="frx-news__item">
              {item.kind === "friend_streak"
                ? <span className="fr-avatar frx-avatar--mark" style={{ width: 24, height: 24 }} aria-hidden="true"><FlameIcon /></span>
                : <Avatar name={item.displayName} src={item.avatarUrl} size={24} self={item.isMine} />}
              <span className="frx-news__text">
                <strong>{newsTitle(t, item)}</strong>
                <small>{newsWhen(t, item, windowEndDay, locale)}</small>
              </span>
              {item.isMine ? <ReactionTotals counts={item.reactions} /> : <ReactionControl item={item} onReact={onReact} />}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function LayoutEmpty(props: FriendsLayoutProps) {
  const { t } = useLocalization();
  const copy = useFriendsFlowCopy();
  const body = props.flow === "c" ? copy("c.rowBody", { days: props.inviteDays }) : props.showGift ? t("friends.invite.rowBody", { days: props.inviteDays }) : t("friends.invite.rowBodyNoGift");
  return (
    <section className="fr-card frx-empty">
      <strong>{t("friends.empty.title")}</strong>
      <p>{body}</p>
      <div className="frx-empty__actions">
        <button type="button" className="app-btn app-btn--primary" onClick={props.onInvite}>{props.flow === "c" ? copy("c.emptyPrimary") : t("friends.invite.row")}</button>
        <button type="button" className="app-btn app-btn--secondary" onClick={props.onAdd}>{t("friends.invite.addById")}</button>
      </div>
    </section>
  );
}

