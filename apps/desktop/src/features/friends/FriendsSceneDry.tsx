import type { CSSProperties } from "react";
import { useState } from "react";
import { formatLocalizedDuration, localeForDisplayLanguage } from "../../lib/formatting";
import { useLocalization } from "../localization/LocalizationContext";
import { shortNews, type FriendsSceneProps } from "./FriendsScene";
import { Avatar, newsTitle, newsWhen, ReactionControl, ReactionTotals, RowMenu } from "./FriendsShared";
import { EyeOffIcon, FlameIcon } from "./friendsIcons";
import type { FriendNewsItem, FriendStanding } from "./friendsModel";
import { isFriendWeekStale } from "./friendsModel";
import { latestNewsByPerson } from "./friendsSceneModel";
import "./friendsDry.css";

/**
 * The dry looks under review (2026-12-27), browser preview only: ink, greys and
 * hairlines. Each person's rule is filled as far as their share of the longest focus.
 */
export const DRY_LOOKS = ["panes", "cells", "names"] as const;
export type DryLook = (typeof DRY_LOOKS)[number];
export const isDryLook = (look: string): look is DryLook => (DRY_LOOKS as readonly string[]).includes(look);

export function FriendsDry({ look, ...props }: FriendsSceneProps & { readonly look: DryLook }) {
  if (look === "panes") return <Panes {...props} />;
  return <Rows look={look} {...props} />;
}

const shareOf = (entry: FriendStanding, top: number) => ({ "--share": top > 0 ? entry.totalSeconds / top : 0 }) as CSSProperties;
const topOf = (standings: readonly FriendStanding[]) => Math.max(0, ...standings.map((entry) => entry.totalSeconds));

/** Your own moment says something only once a friend reacted to it. */
const hasNews = (item: FriendNewsItem) => !(item.isMine && item.reactions.length === 0);

/* ---------- Everyone on the left, the chosen person on the right ---------- */

function Panes(props: FriendsSceneProps) {
  const { t, effectiveLanguage } = useLocalization();
  const [chosen, setChosen] = useState<string | null>(null);
  const top = topOf(props.standings);
  const fresh = latestNewsByPerson(props.news, props.period, props.windowEndDay);
  const alone = props.standings.length === 1;
  // Opens on the friend with the most focus; you are never the first thing to read.
  const person = props.standings.find((entry) => entry.id === chosen) ?? props.standings.find((entry) => !entry.isSelf) ?? props.standings[0]!;
  const streak = person.isSelf ? 0 : person.streakDays ?? 0;
  const news = props.news
    .filter((item) => hasNews(item) && (props.period === "week" || item.eventDate === props.windowEndDay))
    .filter((item) => (person.isSelf ? item.isMine : item.friendId === person.id))
    .sort((a, b) => b.eventDate.localeCompare(a.eventDate) || Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  return (
    <div className="frd-stage frd-panes">
      <ol aria-label={t(props.period === "day" ? "friends.listTitleDay" : "friends.listTitle")}>
        {props.standings.map((entry) => {
          const item = fresh.get(entry.isSelf ? "self" : entry.id);
          return (
            <li key={entry.id} className={"frd-rule" + (entry.isSelf ? " is-self" : "")} style={shareOf(entry, top)}>
              <button type="button" aria-pressed={!alone && entry.id === person.id} onClick={() => setChosen(entry.id)}>
                <Avatar name={entry.displayName} src={entry.avatarUrl} size={28} self={entry.isSelf} />
                <span className="frd-two">
                  <Name entry={entry} />
                  {item && hasNews(item) ? <em>{shortNews(item, effectiveLanguage === "ko")}</em> : null}
                </span>
                <Time entry={entry} />
              </button>
            </li>
          );
        })}
      </ol>
      <section className={alone ? "is-alone" : undefined}>
        {alone ? <Invite {...props} /> : (
          <>
            <header>
              <div className="frd-who">
                <Avatar name={person.displayName} src={person.avatarUrl} size={32} self={person.isSelf} />
                <div><b title={person.displayName}>{person.isSelf ? t("friends.you") : person.displayName}</b>{person.handle ? <span>{"@" + person.handle.replace(/^@/u, "")}</span> : null}</div>
                <Menu key={person.id} entry={person} {...props} />
              </div>
              <strong><Figure value={formatLocalizedDuration(person.totalSeconds, effectiveLanguage)} /></strong>
              {streak >= 2 ? <p>{t("friends.streakBadge", { count: streak, name: person.displayName })}</p> : null}
            </header>
            <Log items={news} windowEndDay={props.windowEndDay} onReact={props.onReact} />
          </>
        )}
      </section>
    </div>
  );
}

function Log({ items, windowEndDay, onReact }: { readonly items: readonly FriendNewsItem[]; readonly windowEndDay: string; readonly onReact: FriendsSceneProps["onReact"] }) {
  const { t, effectiveLanguage } = useLocalization();
  const locale = localeForDisplayLanguage(effectiveLanguage);
  let day = "";
  return (
    <ul className="frd-log">
      {items.map((item) => {
        const when = newsWhen(t, item, windowEndDay, locale);
        const first = when !== day;
        day = when;
        return (
          <li key={item.id} className={first ? "is-first" : undefined}>
            <time dateTime={item.eventDate}>{first ? when : <span className="sr-only">{when}</span>}</time>
            <span className="frd-log__text" title={newsTitle(t, item)}>{shortNews(item, effectiveLanguage === "ko")}</span>
            {item.isMine ? <ReactionTotals counts={item.reactions} /> : <ReactionControl item={item} onReact={onReact} />}
          </li>
        );
      })}
    </ul>
  );
}

/* ---------- One place a person, sharing the page out evenly: cells or full-width names ---------- */

function Rows({ look, ...props }: FriendsSceneProps & { readonly look: "cells" | "names" }) {
  const { t, effectiveLanguage } = useLocalization();
  const top = topOf(props.standings);
  const fresh = latestNewsByPerson(props.news, props.period, props.windowEndDay);
  const count = props.standings.length;
  const columns = look === "names" ? 1 : count <= 3 ? count : count === 4 ? 2 : count <= 9 ? 3 : 4;
  return (
    <ol className={"frd-stage frd-" + look} style={{ "--columns": columns, "--rows": Math.ceil(count / columns) } as CSSProperties} aria-label={t(props.period === "day" ? "friends.listTitleDay" : "friends.listTitle")}>
      {props.standings.map((entry, index) => {
        // Menus near the bottom edge open upwards.
        const low = look === "names" ? index >= 2 && index >= count - 3 : count > columns && index >= Math.floor((count - 1) / columns) * columns;
        const item = fresh.get(entry.isSelf ? "self" : entry.id);
        const shown = item && hasNews(item) ? item : null;
        return (
          <li key={entry.id} className={"frd-rule" + (entry.isSelf ? " is-self" : "") + (low ? " is-low" : "")} style={shareOf(entry, top)}>
            <div className="frd-place">
              <div className="frd-line">
                <Name entry={entry} />
                {shown ? (
                  <span className="frd-moment">
                    <em title={newsTitle(t, shown)}>{shortNews(shown, effectiveLanguage === "ko")}</em>
                    {shown.isMine ? <ReactionTotals counts={shown.reactions} /> : <ReactionControl item={shown} onReact={props.onReact} />}
                  </span>
                ) : null}
                <Menu entry={entry} {...props} />
              </div>
              {count === 1 ? <Invite {...props} /> : null}
              <Time entry={entry} />
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/* ---------- Words ---------- */

function Name({ entry }: { readonly entry: FriendStanding }) {
  const { t } = useLocalization();
  const streak = !entry.isSelf && (entry.streakDays ?? 0) >= 2 ? entry.streakDays ?? 0 : 0;
  return (
    <span className="frd-name">
      <b title={entry.displayName}>{entry.isSelf ? t("friends.you") : entry.displayName}</b>
      {streak ? <small title={t("friends.streakBadge", { count: streak, name: entry.displayName })}><FlameIcon />{streak}</small> : null}
      {entry.hidesMyFocus ? <small title={t("friends.hiddenByMe")}><EyeOffIcon /><span className="sr-only">{t("friends.hiddenByMe")}</span></small> : null}
    </span>
  );
}

function Time({ entry }: { readonly entry: FriendStanding }) {
  const { t, effectiveLanguage } = useLocalization();
  const stale = isFriendWeekStale(entry.updatedAt) && entry.updatedAt
    ? t("friends.updated", { date: new Intl.DateTimeFormat(localeForDisplayLanguage(effectiveLanguage), { month: "short", day: "numeric" }).format(new Date(entry.updatedAt)) })
    : null;
  return (
    <strong className={"frd-time" + (stale ? " is-stale" : "")} title={stale ?? undefined}>
      <Figure value={formatLocalizedDuration(entry.totalSeconds, effectiveLanguage)} />
      {stale ? <span className="sr-only">{stale}</span> : null}
    </strong>
  );
}

function Menu({ entry, onHide, onMute, onRemove }: { readonly entry: FriendStanding } & FriendsSceneProps) {
  if (entry.isSelf) return null;
  return <RowMenu name={entry.displayName} idLabel={entry.handle ? "@" + entry.handle : null} hidden={entry.hidesMyFocus === true} muted={entry.mutesNews === true} onHide={() => onHide(entry)} onMute={() => onMute(entry)} onRemove={() => onRemove(entry)} />;
}

function Invite({ onInvite, onAdd }: Pick<FriendsSceneProps, "onInvite" | "onAdd">) {
  const { t } = useLocalization();
  return (
    <div className="frd-invite">
      <button type="button" className="app-btn app-btn--primary" onClick={onInvite}>{t("friends.invite.row")}</button>
      <button type="button" className="app-btn app-btn--secondary" onClick={onAdd}>{t("friends.invite.addById")}</button>
    </div>
  );
}

/** Digits in ink, their units small and soft. */
function Figure({ value }: { readonly value: string }) {
  return <>{value.split(/(\d+)/u).map((part, index) => (index % 2 === 1 ? part : part ? <small key={index}>{part}</small> : null))}</>;
}
