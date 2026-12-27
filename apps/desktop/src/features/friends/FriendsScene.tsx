import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { formatLocalizedDuration, localeForDisplayLanguage } from "../../lib/formatting";
import { useLocalization } from "../localization/LocalizationContext";
import { resolvePetModeCoatShown } from "../pet-mode/petModeData";
import { Avatar, newsTitle, newsWhen, ReactionControl, ReactionTotals, RowMenu } from "./FriendsShared";
import { BalloonCat, LongCat, SceneCat, SceneSupport, type SceneLook } from "./FriendsSceneLooks";
import { SceneThing, THING_LOOKS, ThingDefs, thingTint, waitingThing, type ThingLook } from "./FriendsSceneThings";
import { EyeOffIcon, FlameIcon } from "./friendsIcons";
import type { FriendNewsItem, FriendsPeriod, FriendStanding } from "./friendsModel";
import { isFriendWeekStale } from "./friendsModel";
import { assignFriendCoats, assignThingKinds, latestNewsByPerson, SELF_THING_KIND, towerHeight } from "./friendsSceneModel";
import type { FriendRequest } from "./friendsService";
import type { FriendsController } from "./useFriendsController";
import "./friendsScene.css";
import "./friendsThings.css";

/**
 * Two new structures for the Friends tab under review (2026-12-27), browser
 * preview only.
 *
 *  tower    each person is a cat on a post as tall as their focus; what is new
 *           about them, and the reaction to it, sits above the cat
 *  moments  news is the page, large; people are one strip above it
 */
export type FriendsSceneProps = {
  readonly period: FriendsPeriod;
  readonly windowEndDay: string;
  readonly standings: readonly FriendStanding[];
  readonly news: readonly FriendNewsItem[];
  readonly requests: readonly FriendRequest[];
  readonly onRespond: (request: FriendRequest) => (accept: boolean) => Promise<boolean>;
  readonly onReact: FriendsController["react"];
  readonly onInvite: () => void;
  readonly onAdd: () => void;
  readonly onHide: (entry: FriendStanding) => void;
  readonly onMute: (entry: FriendStanding) => void;
  readonly onRemove: (entry: FriendStanding) => void;
};

/** Review copy, Korean and English; the chosen structure moves to the translation tables. */
export function shortNews(item: FriendNewsItem, korean: boolean): string {
  switch (item.kind) {
    case "daily_focus": return korean ? "하루 " + item.value + "시간 넘김" : item.value + "+ hours in a day";
    case "focus_run": return korean ? (item.detail ?? 7) + "일 중 가장 긴 집중" : "Longest focus in " + (item.detail ?? 7) + " days";
    case "friend_streak": return korean ? "나와 " + item.value + "일 연속" : item.value + " days with you";
    case "weekly_top": return korean ? "이번 주 1위" : "First this week";
  }
}

export function FriendsTower({ look = "plain", ...props }: FriendsSceneProps & { readonly look?: SceneLook }) {
  const { t, effectiveLanguage } = useLocalization();
  const korean = effectiveLanguage === "ko";
  const [selfCoat] = useState(resolvePetModeCoatShown);
  const friends = props.standings.filter((entry) => !entry.isSelf);
  const coats = assignFriendCoats(friends.map((entry) => entry.id), selfCoat);
  const fresh = latestNewsByPerson(props.news, props.period, props.windowEndDay);
  const top = Math.max(0, ...props.standings.map((entry) => entry.totalSeconds));
  const columns = props.standings.length + props.requests.length;
  const density = columns > 7 ? "crowd" : columns > 3 ? "few" : "pair";
  // A long row scrolls sideways, so someone waiting for an answer comes first in it.
  const guests = props.requests.map((request) => <GuestPost key={request.id} request={request} onRespond={props.onRespond(request)} />);
  return (
    <section className={"frs-tower is-" + density + " look-" + look} aria-label={t(props.period === "day" ? "friends.listTitleDay" : "friends.listTitle")}>
      <ol>
        {density === "crowd" ? guests : null}
        {props.standings.map((entry, index) => {
          const item = fresh.get(entry.isSelf ? "self" : entry.id);
          const asleep = entry.totalSeconds < 60;
          const coat = entry.isSelf ? selfCoat : coats.get(entry.id) ?? "grey";
          const share = towerHeight(entry.totalSeconds, top);
          const bubble = <NewsBubble item={item} korean={korean} onReact={props.onReact} />;
          return (
            <li key={entry.id} className={"frs-post" + (entry.isSelf ? " is-self" : "")}>
              <div className="frs-post__plot">
                {look === "balloon" && !asleep ? (
                  <>
                    <BalloonCat coat={coat} index={index} />
                    {bubble}
                    <span className="frs-air" style={{ "--h": share } as CSSProperties} aria-hidden="true" />
                  </>
                ) : (
                  <>
                    {bubble}
                    <SceneCat coat={coat} asleep={asleep} />
                    {look === "balloon" ? null : <SceneSupport look={look} seconds={entry.totalSeconds} topSeconds={top} index={index} share={share} />}
                  </>
                )}
              </div>
              <PersonLabel entry={entry} onHide={() => props.onHide(entry)} onMute={() => props.onMute(entry)} onRemove={() => props.onRemove(entry)} />
            </li>
          );
        })}
        {density === "crowd" ? null : guests}
        {friends.length === 0 ? (
          <li className="frs-post frs-post--open">
            <div className="frs-post__plot"><span className="frs-post__bar" style={{ "--h": towerHeight(top * 0.7, top) } as CSSProperties} aria-hidden="true" /></div>
            <div className="frs-open">
              <button type="button" className="app-btn app-btn--primary" onClick={props.onInvite}>{t("friends.invite.row")}</button>
              <button type="button" className="app-btn app-btn--secondary" onClick={props.onAdd}>{t("friends.invite.addById")}</button>
            </div>
          </li>
        ) : null}
      </ol>
    </section>
  );
}

const isThingLook = (look: string): look is ThingLook => (THING_LOOKS as readonly string[]).includes(look);
export { isThingLook };

/** Drawing width and the room kept above the tallest for its top and its news, px. */
const THING_SIZE = { pair: { width: 132, head: 156 }, few: { width: 108, head: 142 }, crowd: { width: 62, head: 96 } } as const;

/** The same row of people with no cat: a street, a ridge, a windowsill. */
export function FriendsThings({ look, ...props }: FriendsSceneProps & { readonly look: ThingLook }) {
  const { t, effectiveLanguage } = useLocalization();
  const korean = effectiveLanguage === "ko";
  const list = useRef<HTMLOListElement | null>(null);
  const [plot, setPlot] = useState(460);
  useEffect(() => {
    const element = list.current;
    if (!element || typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(() => setPlot(element.clientHeight - 72));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const friends = props.standings.filter((entry) => !entry.isSelf);
  const kinds = assignThingKinds(friends.map((entry) => entry.id));
  const fresh = latestNewsByPerson(props.news, props.period, props.windowEndDay);
  const top = Math.max(0, ...props.standings.map((entry) => entry.totalSeconds));
  const columns = props.standings.length + props.requests.length;
  const density = columns > 7 ? "crowd" : columns > 3 ? "few" : "pair";
  const { width, head } = THING_SIZE[density];
  const room = Math.max(120, plot - head);
  const guests = props.requests.map((request) => <GuestPost key={request.id} request={request} onRespond={props.onRespond(request)} figure={waitingThing(look, width, room)} />);
  return (
    <section className={"frs-tower frt-scene is-" + density + " look-" + look} aria-label={t(props.period === "day" ? "friends.listTitleDay" : "friends.listTitle")}>
      <ThingDefs />
      <ol ref={list}>
        {density === "crowd" ? guests : null}
        {props.standings.map((entry) => {
          const kind = entry.isSelf ? SELF_THING_KIND : kinds.get(entry.id) ?? 0;
          return (
            <li key={entry.id + props.period} className={"frs-post" + (entry.isSelf ? " is-self" : "")}>
              <div className="frs-post__plot">
                <NewsBubble item={fresh.get(entry.isSelf ? "self" : entry.id)} korean={korean} onReact={props.onReact} />
                <SceneThing look={look} seconds={entry.totalSeconds} topSeconds={top} share={towerHeight(entry.totalSeconds, top)} room={room} width={width} kind={kind} tint={thingTint(look, kind, entry.isSelf)} />
              </div>
              <PersonLabel entry={entry} onHide={() => props.onHide(entry)} onMute={() => props.onMute(entry)} onRemove={() => props.onRemove(entry)} />
            </li>
          );
        })}
        {density === "crowd" ? null : guests}
        {friends.length === 0 ? (
          <li className="frs-post frs-post--open">
            <div className="frs-post__plot frt-ghost"><SceneThing look={look} seconds={Math.max(top, 3600) * 0.7} topSeconds={Math.max(top, 3600)} share={0.7} room={room} width={width} kind={3} tint="#888" /></div>
            <div className="frs-open">
              <button type="button" className="app-btn app-btn--primary" onClick={props.onInvite}>{t("friends.invite.row")}</button>
              <button type="button" className="app-btn app-btn--secondary" onClick={props.onAdd}>{t("friends.invite.addById")}</button>
            </div>
          </li>
        ) : null}
      </ol>
    </section>
  );
}

function NewsBubble({ item, korean, onReact }: { readonly item: FriendNewsItem | undefined; readonly korean: boolean; readonly onReact: FriendsController["react"] }) {
  const { t } = useLocalization();
  if (!item || (item.isMine && item.reactions.length === 0)) return null;
  return (
    <div className="frs-bubble" title={newsTitle(t, item)}>
      <span className="frs-bubble__text">{shortNews(item, korean)}</span>
      {item.isMine ? <ReactionTotals counts={item.reactions} /> : <ReactionControl item={item} onReact={onReact} />}
    </div>
  );
}

/** Rows of cats as long as their focus. */
export function FriendsLong(props: FriendsSceneProps) {
  const { t, effectiveLanguage } = useLocalization();
  const korean = effectiveLanguage === "ko";
  const [selfCoat] = useState(resolvePetModeCoatShown);
  const friends = props.standings.filter((entry) => !entry.isSelf);
  const coats = assignFriendCoats(friends.map((entry) => entry.id), selfCoat);
  const fresh = latestNewsByPerson(props.news, props.period, props.windowEndDay);
  const top = Math.max(0, ...props.standings.map((entry) => entry.totalSeconds));
  return (
    <ol className="frs-long" aria-label={t(props.period === "day" ? "friends.listTitleDay" : "friends.listTitle")}>
      {props.standings.map((entry) => (
        <li key={entry.id} className={entry.isSelf ? "is-self" : undefined}>
          <PersonLabel entry={entry} onHide={() => props.onHide(entry)} onMute={() => props.onMute(entry)} onRemove={() => props.onRemove(entry)} />
          <LongCat coat={entry.isSelf ? selfCoat : coats.get(entry.id) ?? "grey"} share={towerHeight(entry.totalSeconds, top)} asleep={entry.totalSeconds < 60}>
            <NewsBubble item={fresh.get(entry.isSelf ? "self" : entry.id)} korean={korean} onReact={props.onReact} />
          </LongCat>
        </li>
      ))}
      {friends.length === 0 ? (
        <li className="frs-long__open">
          <span />
          <div className="frs-open">
            <button type="button" className="app-btn app-btn--primary" onClick={props.onInvite}>{t("friends.invite.row")}</button>
            <button type="button" className="app-btn app-btn--secondary" onClick={props.onAdd}>{t("friends.invite.addById")}</button>
          </div>
        </li>
      ) : null}
    </ol>
  );
}

function PersonLabel({ entry, onHide, onMute, onRemove }: {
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
    <div className="frs-label">
      <strong className={stale ? "is-stale" : undefined} title={stale ?? undefined}>{formatLocalizedDuration(entry.totalSeconds, effectiveLanguage)}{stale ? <span className="sr-only">{stale}</span> : null}</strong>
      <span className="frs-label__name">
        <span title={entry.displayName}>{entry.isSelf ? t("friends.you") : entry.displayName}</span>
        {streak ? <small title={t("friends.streakBadge", { count: streak, name: entry.displayName })}><FlameIcon />{streak}</small> : null}
        {entry.hidesMyFocus ? <small title={t("friends.hiddenByMe")}><EyeOffIcon /><span className="sr-only">{t("friends.hiddenByMe")}</span></small> : null}
      </span>
      {entry.isSelf ? null : <RowMenu name={entry.displayName} idLabel={entry.handle ? "@" + entry.handle : null} hidden={entry.hidesMyFocus === true} muted={entry.mutesNews === true} onHide={onHide} onMute={onMute} onRemove={onRemove} />}
    </div>
  );
}

/** Someone asking to be friends waits on the floor beside the posts. */
function GuestPost({ request, onRespond, figure }: { readonly request: FriendRequest; readonly onRespond: (accept: boolean) => Promise<boolean>; readonly figure?: ReactNode }) {
  const { t } = useLocalization();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const run = async (accept: boolean) => {
    setBusy(true);
    setFailed(false);
    const ok = await onRespond(accept);
    setBusy(false);
    if (!ok) setFailed(true);
  };
  return (
    <li className="frs-post frs-post--guest" aria-label={t("friends.request.title", { name: request.displayName })}>
      <div className="frs-post__plot">
        <div className="frs-guest">
          <p>{t("friends.request.title", { name: request.displayName })}</p>
          <small>{t("friends.request.body")}</small>
          {failed ? <small className="fr-error" role="alert">{t("friends.request.failed")}</small> : null}
          <span>
            <button type="button" className="app-btn app-btn--primary app-btn--compact" disabled={busy} onClick={() => void run(true)}>{t("friends.request.accept")}</button>
            <button type="button" className="app-btn app-btn--secondary app-btn--compact" disabled={busy} onClick={() => void run(false)}>{t("friends.request.decline")}</button>
          </span>
        </div>
        {figure ?? <SceneCat coat="fog" />}
      </div>
      <div className="frs-label"><span className="frs-label__name"><span title={request.displayName}>{request.displayName}</span></span>{request.handle ? <small className="frs-label__id">@{request.handle}</small> : null}</div>
    </li>
  );
}

function momentFigure(item: FriendNewsItem, language: Parameters<typeof formatLocalizedDuration>[1], korean: boolean): string {
  switch (item.kind) {
    case "daily_focus": return korean ? item.value + "시간+" : item.value + "h+";
    case "focus_run": return formatLocalizedDuration(item.value * 60, language);
    case "friend_streak": return korean ? item.value + "일" : item.value + " days";
    case "weekly_top": return korean ? "1위" : "1st";
  }
}

export function FriendsMoments(props: FriendsSceneProps) {
  const { t, effectiveLanguage } = useLocalization();
  const korean = effectiveLanguage === "ko";
  const locale = localeForDisplayLanguage(effectiveLanguage);
  const news = props.period === "day" ? props.news.filter((item) => item.eventDate === props.windowEndDay) : props.news;
  return (
    <div className="frs-moments">
      <ol className="frs-strip" aria-label={t("friends.listTitle")}>
        {props.standings.map((entry) => (
          <li key={entry.id} className={entry.isSelf ? "is-self" : undefined}>
            <Avatar name={entry.displayName} src={entry.avatarUrl} size={48} self={entry.isSelf} />
            <PersonLabel entry={entry} onHide={() => props.onHide(entry)} onMute={() => props.onMute(entry)} onRemove={() => props.onRemove(entry)} />
          </li>
        ))}
      </ol>
      {props.standings.length === 1 ? (
        <div className="frs-open frs-open--start">
          <button type="button" className="app-btn app-btn--primary" onClick={props.onInvite}>{t("friends.invite.row")}</button>
          <button type="button" className="app-btn app-btn--secondary" onClick={props.onAdd}>{t("friends.invite.addById")}</button>
        </div>
      ) : news.length === 0 ? <p className="frs-quiet">{t("friends.news.none")}</p> : (
        <ul className="frs-feed" aria-label={t("friends.news.title")}>
          {news.map((item) => (
            <li key={item.id} className={"is-" + item.kind}>
              <strong>{momentFigure(item, effectiveLanguage, korean)}</strong>
              <p>{newsTitle(t, item)}</p>
              <footer><small>{newsWhen(t, item, props.windowEndDay, locale)}</small>{item.isMine ? <ReactionTotals counts={item.reactions} /> : <ReactionControl item={item} onReact={props.onReact} />}</footer>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
