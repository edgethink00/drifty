import type { CSSProperties } from "react";
import { formatLocalizedDuration, localeForDisplayLanguage } from "../../lib/formatting";
import { useLocalization } from "../localization/LocalizationContext";
import { shortNews, type FriendsSceneProps } from "./FriendsScene";
import { newsTitle, ReactionControl, ReactionTotals, RowMenu } from "./FriendsShared";
import { EyeOffIcon, FlameIcon } from "./friendsIcons";
import type { FriendNewsItem, FriendStanding } from "./friendsModel";
import { isFriendWeekStale } from "./friendsModel";
import { assignThingKinds, latestNewsByPerson, sceneUnits, towerHeight } from "./friendsSceneModel";
import "./friendsClean.css";

/**
 * The quiet looks under review (2026-12-27), browser preview only: no drawing,
 * one mark a person sized by their focus, the figure large beside it.
 */
export const CLEAN_LOOKS = ["panels", "orbs", "bars", "ticks", "dots"] as const;
export type CleanLook = (typeof CLEAN_LOOKS)[number];
export const isCleanLook = (look: string): look is CleanLook => (CLEAN_LOOKS as readonly string[]).includes(look);

const DOT_COLUMNS = 5;
const MOST_DOTS = 60;

export function FriendsClean({ look, ...props }: FriendsSceneProps & { readonly look: CleanLook }) {
  const { t } = useLocalization();
  const friends = props.standings.filter((entry) => !entry.isSelf);
  const kinds = assignThingKinds(friends.map((entry) => entry.id));
  const fresh = latestNewsByPerson(props.news, props.period, props.windowEndDay);
  const top = Math.max(0, ...props.standings.map((entry) => entry.totalSeconds));
  const count = props.standings.length;
  const density = count > 7 ? "crowd" : count > 2 ? "few" : "pair";
  return (
    <ol key={props.period} className={"frc is-" + density + " look-" + look} aria-label={t(props.period === "day" ? "friends.listTitleDay" : "friends.listTitle")}>
      {props.standings.map((entry) => (
        <li key={entry.id} className={entry.isSelf ? "is-self" : "tint-" + (kinds.get(entry.id) ?? 0)}>
          <Person entry={entry} item={fresh.get(entry.isSelf ? "self" : entry.id)} {...props} />
          <Mark look={look} seconds={entry.totalSeconds} topSeconds={top} />
        </li>
      ))}
      {friends.length === 0 ? (
        <li className="frc-open">
          <div className="frc-text">
            <button type="button" className="app-btn app-btn--primary" onClick={props.onInvite}>{t("friends.invite.row")}</button>
            <button type="button" className="app-btn app-btn--secondary" onClick={props.onAdd}>{t("friends.invite.addById")}</button>
          </div>
          <Mark look={look} seconds={look === "ticks" || look === "dots" ? 0 : Math.max(top, 3600) * 0.7} topSeconds={Math.max(top, 3600)} />
        </li>
      ) : null}
    </ol>
  );
}

function Mark({ look, seconds, topSeconds }: { readonly look: CleanLook; readonly seconds: number; readonly topSeconds: number }) {
  const share = towerHeight(seconds, topSeconds);
  if (look === "dots") {
    const { count, topCount } = sceneUnits(seconds, topSeconds, MOST_DOTS);
    const rows = Math.max(1, Math.ceil(topCount / DOT_COLUMNS));
    return (
      <div className="frc-mark" aria-hidden="true">
        <svg viewBox={"0 0 " + DOT_COLUMNS * 24 + " " + rows * 24} preserveAspectRatio="xMidYMax meet" style={{ maxHeight: rows * 34 }}>
          {Array.from({ length: rows * DOT_COLUMNS }, (_, index) => (
            <circle key={index} className={index < count ? "is-on" : undefined} cx={(index % DOT_COLUMNS) * 24 + 12} cy={(rows - Math.floor(index / DOT_COLUMNS)) * 24 - 12} r="5" />
          ))}
        </svg>
      </div>
    );
  }
  // Area, not diameter, carries the time, so twice the focus looks twice as big.
  const size = look === "orbs" ? Math.sqrt(share) : share;
  return <div className={"frc-mark" + (share === 0 ? " is-none" : "")} style={{ "--s": size } as CSSProperties} aria-hidden="true"><i /></div>;
}

function Person({ entry, item, onReact, onHide, onMute, onRemove }: { readonly entry: FriendStanding; readonly item: FriendNewsItem | undefined } & FriendsSceneProps) {
  const { t, effectiveLanguage } = useLocalization();
  const stale = isFriendWeekStale(entry.updatedAt) && entry.updatedAt
    ? t("friends.updated", { date: new Intl.DateTimeFormat(localeForDisplayLanguage(effectiveLanguage), { month: "short", day: "numeric" }).format(new Date(entry.updatedAt)) })
    : null;
  const streak = !entry.isSelf && (entry.streakDays ?? 0) >= 2 ? entry.streakDays ?? 0 : 0;
  const news = item && !(item.isMine && item.reactions.length === 0) ? item : null;
  return (
    <div className="frc-text">
      <div className="frc-name">
        <span title={entry.displayName}>{entry.isSelf ? t("friends.you") : entry.displayName}</span>
        {streak ? <small title={t("friends.streakBadge", { count: streak, name: entry.displayName })}><FlameIcon />{streak}</small> : null}
        {entry.hidesMyFocus ? <small title={t("friends.hiddenByMe")}><EyeOffIcon /><span className="sr-only">{t("friends.hiddenByMe")}</span></small> : null}
        {entry.isSelf ? null : <RowMenu name={entry.displayName} idLabel={entry.handle ? "@" + entry.handle : null} hidden={entry.hidesMyFocus === true} muted={entry.mutesNews === true} onHide={() => onHide(entry)} onMute={() => onMute(entry)} onRemove={() => onRemove(entry)} />}
      </div>
      <strong className={"frc-time" + (stale ? " is-stale" : "")} title={stale ?? undefined}>
        <Figure value={formatLocalizedDuration(entry.totalSeconds, effectiveLanguage)} />
        {stale ? <span className="sr-only">{stale}</span> : null}
      </strong>
      {news ? (
        <div className="frc-news" title={newsTitle(t, news)}>
          <span>{shortNews(news, effectiveLanguage === "ko")}</span>
          {news.isMine ? <ReactionTotals counts={news.reactions} /> : <ReactionControl item={news} onReact={onReact} />}
        </div>
      ) : null}
    </div>
  );
}

/** Digits large, their units small. */
function Figure({ value }: { readonly value: string }) {
  return <>{value.split(/(\d+)/u).map((part, index) => (index % 2 === 1 ? part : part ? <small key={index}>{part}</small> : null))}</>;
}
