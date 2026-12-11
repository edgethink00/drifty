import { useId, useState, type ReactNode } from "react";
import { formatLocalizedDuration, localeForDisplayLanguage } from "../../lib/formatting";
import { useLocalization } from "../localization/LocalizationContext";
import { sourceLine } from "./FriendsAddFlowParts";
import type { Language, StandardInput } from "./FriendsShared";
import { Avatar, gapText, newsDetail, newsTitle, newsWhen, pendingRowLabel, ReactionControl, ReactionTotals, RowMenu, useStandardParts } from "./FriendsShared";
import type { FriendsAddFlow, FriendsLayout } from "./friendsAddFlow";
import type { FriendsFlowCopy } from "./friendsAddFlowCopy";
import { useFriendsFlowCopy } from "./friendsAddFlowCopy";
import { CloseIcon, EyeIcon, FlameIcon, GiftIcon, LinkIcon, MailIcon, PlusIcon, UserPlusIcon } from "./friendsIcons";
import type { FriendNewsItem, FriendReactionDigest, FriendsPeriod, FriendStanding } from "./friendsModel";
import { describeFriendGap, describeFriendStreak, FRIEND_REACTION_EMOJI, FRIEND_STREAK_DAY_SECONDS, friendTodaySeconds } from "./friendsModel";
import type { FriendRequest } from "./friendsService";
import type { FriendsController } from "./useFriendsController";
import "./friendsLayouts.css";

/**
 * Three layouts for the whole Friends tab, under review (2026-12-11). Only
 * the browser preview shows them (`&layout=board|cards|duel`); the app keeps
 * the current page until the owner picks one. All three share one standard
 * line under the title, compact requests, one accent (the person's own
 * focus) and the privacy note at the foot of the page.
 *
 *  board  the ranking and the chosen friend side by side, the streak folded
 *         into the comparison, news under the ranking
 *  cards  one card per friend, each friend against the person, with the
 *         friend's latest news; ranking only as order and the line under the title
 *  duel   one friend at a time: everyone as chips in ranking order, a large
 *         comparison, news and requests underneath
 */

export type FriendsLayoutProps = {
  readonly layout: Exclude<FriendsLayout, "current">;
  readonly flow: FriendsAddFlow;
  readonly period: FriendsPeriod;
  readonly windowEndDay: string;
  readonly standings: readonly FriendStanding[];
  readonly self: FriendStanding;
  readonly comparison: FriendStanding | null;
  readonly onSelect: (id: string) => void;
  readonly news: readonly FriendNewsItem[];
  readonly digest: FriendReactionDigest | null;
  readonly onCloseDigest: () => void;
  readonly onReact: FriendsController["react"];
  readonly outgoing: readonly FriendRequest[];
  readonly onCancelRequest: (id: string) => Promise<boolean>;
  readonly inviteDays: number;
  readonly showGift: boolean;
  readonly onInvite: () => void;
  readonly onAdd: () => void;
  readonly onHide: (entry: FriendStanding) => void;
  readonly onMute: (entry: FriendStanding) => void;
  readonly onRemove: (entry: FriendStanding) => void;
};

export function FriendsLayoutBody(props: FriendsLayoutProps) {
  const friends = props.standings.filter((entry) => !entry.isSelf);
  if (friends.length === 0) return <LayoutEmpty {...props} />;
  if (props.layout === "cards") return <CardsLayout {...props} friends={friends} />;
  if (props.layout === "duel") return <DuelLayout {...props} />;
  return <BoardLayout {...props} />;
}

/** The line under the title: where the person stands, then their usual and the leaderboard. */
export function FriendsSubline({ standings, standard }: { readonly standings: readonly FriendStanding[]; readonly standard: StandardInput }) {
  const copy = useFriendsFlowCopy();
  const parts = useStandardParts(standard);
  const self = standings.find((entry) => entry.isSelf);
  const lead = self && standings.length > 1
    ? copy(standard.period === "day" ? "layout.myRankDay" : "layout.myRank", { rank: self.rank, count: standings.length })
    : null;
  const all = [lead, ...parts].filter((part): part is string => Boolean(part));
  if (all.length === 0) return null;
  return (
    <p className="frx-subline">
      {all.map((part, index) => <span key={index} className={index === 0 && lead ? "is-lead" : undefined}>{part}</span>)}
    </p>
  );
}

export function FriendsPrivacyFoot() {
  const { t } = useLocalization();
  return <p className="frx-privacy"><EyeIcon />{t("friends.privacy")}</p>;
}

/** An incoming request in two lines: who, by which way, and accept or decline. */
export function RequestStrip({ request, flow, onRespond }: { readonly request: FriendRequest; readonly flow: FriendsAddFlow; readonly onRespond: (accept: boolean) => Promise<boolean> }) {
  const { t } = useLocalization();
  const copy = useFriendsFlowCopy();
  const [busy, setBusy] = useState<"accept" | "decline" | null>(null);
  const [failed, setFailed] = useState(false);
  const run = async (accept: boolean) => {
    setBusy(accept ? "accept" : "decline");
    setFailed(false);
    const ok = await onRespond(accept);
    setBusy(null);
    if (!ok) setFailed(true);
  };
  const meta = [request.handle ? "@" + request.handle : null, sourceLine(t, copy, flow, request.source), copy("layout.requestBody")].filter(Boolean).join(" · ");
  return (
    <section className="fr-card frx-request" aria-label={t("friends.request.title", { name: request.displayName })}>
      <Avatar name={request.displayName} src={request.avatarUrl} size={32} />
      <div className="frx-request__text">
        <strong>{t("friends.request.title", { name: request.displayName })}</strong>
        <small>{meta}</small>
        {failed ? <span className="fr-error" role="alert">{t("friends.request.failed")}</span> : null}
      </div>
      <div className="frx-request__actions">
        <button type="button" className="app-btn app-btn--primary app-btn--compact" disabled={busy !== null} aria-busy={busy === "accept"} onClick={() => void run(true)}>{t("friends.request.accept")}</button>
        <button type="button" className="app-btn app-btn--secondary app-btn--compact" disabled={busy !== null} aria-busy={busy === "decline"} onClick={() => void run(false)}>{t("friends.request.decline")}</button>
      </div>
    </section>
  );
}

/* ---------- Board ---------- */

function BoardLayout(props: FriendsLayoutProps) {
  const { t } = useLocalization();
  const { standings, period, comparison, self } = props;
  const scale = Math.max(60, ...standings.map((entry) => entry.totalSeconds));
  return (
    <div className="frx-board">
      <div className="frx-col">
        <section className="fr-card frx-rank" aria-labelledby="frx-rank-title">
          <div className="fr-cardhead"><h2 id="frx-rank-title" className="fr-label">{t(period === "day" ? "friends.listTitleDay" : "friends.listTitle")}</h2></div>
          <ol className="frx-rows">
            {standings.map((entry) => (
              <BoardRow
                key={entry.id}
                entry={entry}
                scale={scale}
                selected={!entry.isSelf && entry.id === comparison?.id}
                onSelect={() => props.onSelect(entry.id)}
                onHide={() => props.onHide(entry)}
                onMute={() => props.onMute(entry)}
                onRemove={() => props.onRemove(entry)}
              />
            ))}
          </ol>
          <div className="frx-rank__foot">
            <PendingList outgoing={props.outgoing} onCancel={props.onCancelRequest} />
            <InviteLine flow={props.flow} days={props.inviteDays} showGift={props.showGift} onInvite={props.onInvite} />
          </div>
        </section>
        <NewsPanel {...props} />
      </div>
      <div className="frx-col">
        {comparison ? <DuelCard self={self} friend={comparison} period={period} size="md" /> : null}
      </div>
    </div>
  );
}

function BoardRow({ entry, scale, selected, onSelect, onHide, onMute, onRemove }: {
  readonly entry: FriendStanding;
  readonly scale: number;
  readonly selected: boolean;
  readonly onSelect: () => void;
  readonly onHide: () => void;
  readonly onMute: () => void;
  readonly onRemove: () => void;
}) {
  const { t, effectiveLanguage } = useLocalization();
  const streak = !entry.isSelf && (entry.streakDays ?? 0) >= 2 ? entry.streakDays ?? 0 : 0;
  const width = entry.totalSeconds <= 0 ? 0 : Math.max(2, Math.round((entry.totalSeconds / scale) * 100));
  const cells = (
    <>
      <span className="frx-row__rank">{entry.rank}</span>
      <span className="frx-row__who">
        <Avatar name={entry.displayName} src={entry.avatarUrl} self={entry.isSelf} />
        <strong>{entry.displayName}</strong>
        {entry.isSelf ? <span className="frx-tag">{t("friends.you")}</span> : null}
        {streak ? <span className="frx-streakbadge" title={t("friends.streakBadge", { count: streak, name: entry.displayName })}><FlameIcon />{streak}</span> : null}
      </span>
      <span className="frx-row__bar" aria-hidden="true"><span style={{ width: width + "%" }} /></span>
      <span className="frx-row__time">{formatLocalizedDuration(entry.totalSeconds, effectiveLanguage)}</span>
    </>
  );
  return (
    <li className={"frx-row" + (entry.isSelf ? " is-self" : "") + (selected ? " is-selected" : "")}>
      {entry.isSelf ? <div className="frx-row__main">{cells}</div> : <button type="button" className="frx-row__main" aria-pressed={selected} onClick={onSelect}>{cells}</button>}
      {entry.isSelf ? <span className="frx-row__menu" /> : (
        <span className="frx-row__menu">
          <RowMenu name={entry.displayName} idLabel={entry.handle ? "@" + entry.handle : null} hidden={entry.hidesMyFocus === true} muted={entry.mutesNews === true} onHide={onHide} onMute={onMute} onRemove={onRemove} />
        </span>
      )}
    </li>
  );
}

/* ---------- Cards ---------- */

function CardsLayout(props: FriendsLayoutProps & { readonly friends: readonly FriendStanding[] }) {
  const { t } = useLocalization();
  const copy = useFriendsFlowCopy();
  return (
    <div className="frx-cardsview">
      <div className="frx-cardsbar">
        {props.digest ? <DigestLine digest={props.digest} onClose={props.onCloseDigest} /> : null}
        <span className="frx-legend"><i className="is-self" />{t("friends.you")}<i />{copy("layout.friend")}</span>
      </div>
      <div className="frx-cards">
        {props.friends.map((friend) => (
          <FriendCard
            key={friend.id}
            self={props.self}
            friend={friend}
            period={props.period}
            windowEndDay={props.windowEndDay}
            news={props.news.filter((item) => !item.isMine && item.friendId === friend.id)}
            onReact={props.onReact}
            onHide={() => props.onHide(friend)}
            onMute={() => props.onMute(friend)}
            onRemove={() => props.onRemove(friend)}
          />
        ))}
        <InviteTile flow={props.flow} days={props.inviteDays} showGift={props.showGift} onInvite={props.onInvite} onAdd={props.onAdd} />
      </div>
      <PendingList outgoing={props.outgoing} onCancel={props.onCancelRequest} boxed />
    </div>
  );
}

function FriendCard({ self, friend, period, windowEndDay, news, onReact, onHide, onMute, onRemove }: {
  readonly self: FriendStanding;
  readonly friend: FriendStanding;
  readonly period: FriendsPeriod;
  readonly windowEndDay: string;
  readonly news: readonly FriendNewsItem[];
  readonly onReact: FriendsController["react"];
  readonly onHide: () => void;
  readonly onMute: () => void;
  readonly onRemove: () => void;
}) {
  const { t, effectiveLanguage } = useLocalization();
  const copy = useFriendsFlowCopy();
  const streak = useStreak(self, friend);
  const latest = news[0] ?? null;
  const titleId = useId();
  return (
    <article className="fr-card frx-fcard" aria-labelledby={titleId}>
      <header className="frx-fcard__head">
        <Avatar name={friend.displayName} src={friend.avatarUrl} size={32} />
        <span className="frx-fcard__who">
          <strong id={titleId}>{friend.displayName}</strong>
          <small>{[friend.handle ? "@" + friend.handle : null, friend.hidesMyFocus ? t("friends.hiddenByMe") : null, friend.mutesNews ? t("friends.mutedByMe") : null].filter(Boolean).join(" · ")}</small>
        </span>
        <RowMenu name={friend.displayName} idLabel={friend.handle ? "@" + friend.handle : null} hidden={friend.hidesMyFocus === true} muted={friend.mutesNews === true} onHide={onHide} onMute={onMute} onRemove={onRemove} />
      </header>
      <div className="frx-fcard__figure">
        <b>{formatLocalizedDuration(friend.totalSeconds, effectiveLanguage)}</b>
        <span data-kind={describeFriendGap(self.totalSeconds, friend.totalSeconds).kind}>{vsMe(copy, self, friend, effectiveLanguage)}</span>
      </div>
      <PairBars self={self} friend={friend} period={period} size="sm" />
      {streak ? (
        <p className={"frx-fcard__streak" + (streak.atRisk ? " is-risk" : "")}>
          <FlameIcon />
          <b>{streak.started ? copy("layout.streakShort", { count: streak.days }) : copy("layout.streakNone")}</b>
          <span>{streak.status}</span>
        </p>
      ) : null}
      <div className="frx-fcard__news">
        {latest ? <NewsRow item={latest} windowEndDay={windowEndDay} onReact={onReact} bare /> : <p className="frx-quiet">{copy("layout.noNews")}</p>}
      </div>
    </article>
  );
}

function InviteTile({ flow, days, showGift, onInvite, onAdd }: { readonly flow: FriendsAddFlow; readonly days: number; readonly showGift: boolean; readonly onInvite: () => void; readonly onAdd: () => void }) {
  const { t } = useLocalization();
  const copy = useFriendsFlowCopy();
  const body = flow === "c" ? copy("c.rowBody", { days }) : showGift ? t("friends.invite.rowBody", { days }) : t("friends.invite.rowBodyNoGift");
  return (
    <section className="frx-invitetile">
      <span className="frx-invitetile__icon" aria-hidden="true"><UserPlusIcon /></span>
      <strong>{flow === "c" ? copy("c.row") : t("friends.invite.row")}</strong>
      <p>{body}</p>
      <div className="frx-invitetile__actions">
        <button type="button" className="app-btn app-btn--secondary app-btn--compact" onClick={onInvite}>{flow === "c" ? <LinkIcon /> : <GiftIcon />}{flow === "c" ? copy("c.emptyPrimary") : t("friends.dialog.inviteInsteadAction")}</button>
        <button type="button" className="app-btn app-btn--quiet app-btn--compact" onClick={onAdd}>{t("friends.invite.addById")}</button>
      </div>
    </section>
  );
}

/* ---------- Duel ---------- */

function DuelLayout(props: FriendsLayoutProps) {
  const { t, effectiveLanguage } = useLocalization();
  const { standings, comparison, self, period } = props;
  return (
    <div className="frx-duel">
      <div className="frx-chips" role="group" aria-label={t(period === "day" ? "friends.listTitleDay" : "friends.listTitle")}>
        {standings.map((entry) => {
          const inner = (
            <>
              <span className="frx-chip__rank">{entry.rank}</span>
              <Avatar name={entry.displayName} src={entry.avatarUrl} size={22} self={entry.isSelf} />
              <span className="frx-chip__name">{entry.isSelf ? t("friends.you") : entry.displayName}</span>
              <span className="frx-chip__time">{formatLocalizedDuration(entry.totalSeconds, effectiveLanguage)}</span>
            </>
          );
          return entry.isSelf
            ? <span key={entry.id} className="frx-chip is-self">{inner}</span>
            : <button key={entry.id} type="button" className="frx-chip" aria-pressed={entry.id === comparison?.id} onClick={() => props.onSelect(entry.id)}>{inner}</button>;
        })}
        <button type="button" className="frx-chip frx-chip--add" onClick={props.onInvite}><PlusIcon />{t("friends.invite.row")}</button>
      </div>
      {comparison ? (
        <DuelCard
          self={self}
          friend={comparison}
          period={period}
          size="lg"
          menu={<RowMenu name={comparison.displayName} idLabel={comparison.handle ? "@" + comparison.handle : null} hidden={comparison.hidesMyFocus === true} muted={comparison.mutesNews === true} onHide={() => props.onHide(comparison)} onMute={() => props.onMute(comparison)} onRemove={() => props.onRemove(comparison)} />}
        />
      ) : null}
      <div className="frx-duel__below">
        <NewsPanel {...props} />
        {props.outgoing.length > 0 ? (
          <section className="fr-card frx-manage">
            <PendingList outgoing={props.outgoing} onCancel={props.onCancelRequest} />
          </section>
        ) : null}
      </div>
    </div>
  );
}

/* ---------- Shared parts ---------- */

/** Me against one friend: both totals, the gap, the seven days and the streak in one card. */
function DuelCard({ self, friend, period, size, menu }: { readonly self: FriendStanding; readonly friend: FriendStanding; readonly period: FriendsPeriod; readonly size: "md" | "lg"; readonly menu?: ReactNode }) {
  const { t, effectiveLanguage } = useLocalization();
  const copy = useFriendsFlowCopy();
  const gap = describeFriendGap(self.totalSeconds, friend.totalSeconds);
  const streak = useStreak(self, friend);
  const titleId = useId();
  const avatar = size === "lg" ? 40 : 32;
  return (
    <section className={"fr-card frx-duelcard frx-duelcard--" + size} aria-labelledby={titleId}>
      <div className="fr-cardhead">
        <h2 id={titleId} className="fr-label">{t("friends.compare.title", { name: friend.displayName })}</h2>
        {menu ?? null}
      </div>
      <div className="frx-vs">
        <div className="frx-vs__side is-self">
          <Avatar name={self.displayName} src={self.avatarUrl} size={avatar} self />
          <span><small>{t("friends.you")}</small><b>{formatLocalizedDuration(self.totalSeconds, effectiveLanguage)}</b></span>
        </div>
        <p className="frx-vs__gap" data-kind={gap.kind}>{gapText(t, gap, friend.displayName, effectiveLanguage)}</p>
        <div className="frx-vs__side is-friend">
          <span><small>{friend.displayName}</small><b>{formatLocalizedDuration(friend.totalSeconds, effectiveLanguage)}</b></span>
          <Avatar name={friend.displayName} src={friend.avatarUrl} size={avatar} />
        </div>
      </div>
      <PairBars self={self} friend={friend} period={period} size={size} marks />
      <div className="frx-duelcard__foot">
        <span className="frx-legend"><i className="is-self" />{t("friends.you")}<i />{friend.displayName}<i className="is-mark" ><FlameIcon /></i>{copy("layout.bothDay")}</span>
      </div>
      {streak ? (
        <p className={"frx-streakline" + (streak.atRisk ? " is-risk" : "")}>
          <FlameIcon />
          <b>{streak.started ? copy("layout.streakShort", { count: streak.days }) : copy("layout.streakNone")}</b>
          <span>{streak.status}</span>
        </p>
      ) : null}
    </section>
  );
}

function PairBars({ self, friend, period, size, marks = false }: { readonly self: FriendStanding; readonly friend: FriendStanding; readonly period: FriendsPeriod; readonly size: "sm" | "md" | "lg"; readonly marks?: boolean }) {
  const { t, effectiveLanguage } = useLocalization();
  const locale = localeForDisplayLanguage(effectiveLanguage);
  const weekday = new Intl.DateTimeFormat(locale, { weekday: size === "sm" ? "narrow" : "short" });
  const scale = Math.max(3600, ...self.days.map((day) => day.focusSeconds), ...friend.days.map((day) => day.focusSeconds));
  const today = self.days[self.days.length - 1]?.day;
  return (
    <div className={"frx-pairs frx-pairs--" + size + (period === "day" ? " is-day" : "")} role="img" aria-label={t("friends.compare.chartAria", { name: friend.displayName })}>
      {self.days.map((day, index) => {
        const other = friend.days[index]?.focusSeconds ?? 0;
        const both = day.focusSeconds >= FRIEND_STREAK_DAY_SECONDS && other >= FRIEND_STREAK_DAY_SECONDS;
        return (
          <div key={day.day} className={"frx-pair" + (day.day === today ? " is-today" : "")}>
            <span className="frx-pair__bars">
              <i className="is-self" style={{ height: barHeight(day.focusSeconds, scale) }} />
              <i style={{ height: barHeight(other, scale) }} />
            </span>
            <span className="frx-pair__day">{weekday.format(new Date(day.day + "T12:00:00"))}</span>
            {marks ? <span className={"frx-pair__mark" + (both ? " is-on" : "")} aria-hidden="true">{both ? <FlameIcon /> : null}</span> : null}
          </div>
        );
      })}
    </div>
  );
}

function barHeight(seconds: number, scale: number): string {
  return seconds <= 0 ? "2px" : Math.max(4, Math.round((seconds / scale) * 100)) + "%";
}

function NewsPanel(props: FriendsLayoutProps) {
  const { t } = useLocalization();
  const titleId = useId();
  return (
    <section className="fr-card frx-news" aria-labelledby={titleId}>
      <div className="fr-cardhead">
        <h2 id={titleId} className="fr-label">{t("friends.news.title")}</h2>
        <span className="fr-label">{t("friends.news.range")}</span>
      </div>
      {props.digest ? <DigestLine digest={props.digest} onClose={props.onCloseDigest} /> : null}
      {props.news.length === 0 ? <p className="frx-quiet">{t("friends.news.empty")}</p> : (
        <ul className="frx-newslist">
          {props.news.map((item) => <li key={item.id}><NewsRow item={item} windowEndDay={props.windowEndDay} onReact={props.onReact} /></li>)}
        </ul>
      )}
    </section>
  );
}

function NewsRow({ item, windowEndDay, onReact, bare = false }: { readonly item: FriendNewsItem; readonly windowEndDay: string; readonly onReact: FriendsController["react"]; readonly bare?: boolean }) {
  const { t, effectiveLanguage } = useLocalization();
  const locale = localeForDisplayLanguage(effectiveLanguage);
  const detail = newsDetail(t, item, effectiveLanguage);
  const reactors = item.isMine && item.reactors && item.reactors.length > 0
    ? item.reactors.map((reactor) => reactor.name + " " + FRIEND_REACTION_EMOJI[reactor.reaction]).join(" · ")
    : null;
  const sub = reactors ?? [newsWhen(t, item, windowEndDay, locale), detail].filter(Boolean).join(" · ");
  return (
    <div className={"frx-newsrow" + (bare ? " is-bare" : "") + (item.isMine ? " is-mine" : "")}>
      {bare ? null : item.kind === "friend_streak"
        ? <span className="fr-avatar frx-avatar--mark" style={{ width: 24, height: 24 }} aria-hidden="true"><FlameIcon /></span>
        : <Avatar name={item.displayName} src={item.avatarUrl} size={24} self={item.isMine} />}
      <span className="frx-newsrow__text">
        <strong>{newsTitle(t, item)}</strong>
        <small>{sub}</small>
      </span>
      {item.isMine ? <ReactionTotals counts={item.reactions} /> : <ReactionControl item={item} onReact={onReact} />}
    </div>
  );
}

function DigestLine({ digest, onClose }: { readonly digest: FriendReactionDigest; readonly onClose: () => void }) {
  const { t } = useLocalization();
  const shown = digest.names.slice(0, 2).join(", ");
  const others = digest.names.length - 2;
  return (
    <div className="frx-digest" role="status">
      <span className="frx-digest__kudos" aria-hidden="true">
        {digest.counts.map((entry) => <span key={entry.reaction}>{FRIEND_REACTION_EMOJI[entry.reaction]}<b>{entry.count}</b></span>)}
      </span>
      <span className="frx-digest__text">{others > 0 ? t("friends.digest.more", { names: shown, count: others }) : t("friends.digest.one", { names: shown })}</span>
      <button type="button" className="fr-iconbtn" aria-label={t("friends.digest.close")} onClick={onClose}><CloseIcon /></button>
    </div>
  );
}

function PendingList({ outgoing, onCancel, boxed = false }: { readonly outgoing: readonly FriendRequest[]; readonly onCancel: (id: string) => Promise<boolean>; readonly boxed?: boolean }) {
  const { t } = useLocalization();
  const copy = useFriendsFlowCopy();
  const [busy, setBusy] = useState<string | null>(null);
  if (outgoing.length === 0) return null;
  return (
    <div className={"frx-pending" + (boxed ? " is-boxed" : "")}>
      <h3 className="fr-label">{copy("layout.pending")} <span className="frx-count">{outgoing.length}</span></h3>
      <ul>
        {outgoing.map((request) => {
          const label = pendingRowLabel(request);
          return (
            <li key={request.id}>
              {request.source === "email" ? <span className="fr-avatar frx-avatar--mark" style={{ width: 22, height: 22 }} aria-hidden="true"><MailIcon /></span> : <Avatar name={request.handle ?? request.displayName} src={request.avatarUrl} size={22} />}
              <span className="frx-pending__name">{label}</span>
              <button
                type="button"
                className="fr-linkbtn"
                disabled={busy === request.id}
                aria-label={t("friends.pending.cancelAria", { name: label })}
                onClick={() => {
                  setBusy(request.id);
                  void onCancel(request.id).finally(() => setBusy(null));
                }}
              >
                {t("friends.pending.cancel")}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function InviteLine({ flow, days, showGift, onInvite }: { readonly flow: FriendsAddFlow; readonly days: number; readonly showGift: boolean; readonly onInvite: () => void }) {
  const { t } = useLocalization();
  const copy = useFriendsFlowCopy();
  const body = flow === "c" ? copy("c.rowBody", { days }) : showGift ? t("friends.invite.rowBody", { days }) : t("friends.invite.rowBodyNoGift");
  return (
    <button type="button" className="frx-inviteline" onClick={onInvite}>
      <span className="fr-avatar fr-avatar--add" aria-hidden="true">{flow === "c" ? <LinkIcon /> : <PlusIcon />}</span>
      <strong>{flow === "c" ? copy("c.row") : t("friends.invite.row")}</strong>
      <small>{body}</small>
    </button>
  );
}

function LayoutEmpty(props: FriendsLayoutProps) {
  const { t } = useLocalization();
  const copy = useFriendsFlowCopy();
  const body = props.flow === "c" ? copy("c.emptyBody", { days: props.inviteDays }) : t("friends.empty.body", { days: props.inviteDays });
  return (
    <div className="frx-emptyview">
      <section className="fr-card frx-empty">
        <span className="frx-empty__icon" aria-hidden="true"><UserPlusIcon /></span>
        <strong>{t("friends.empty.title")}</strong>
        <p>{body}</p>
        <div className="frx-empty__actions">
          <button type="button" className="app-btn app-btn--primary" onClick={props.onInvite}>{props.flow === "c" ? copy("c.emptyPrimary") : t("friends.invite.row")}</button>
          <button type="button" className="app-btn app-btn--secondary" onClick={props.onAdd}>{t("friends.invite.addById")}</button>
        </div>
      </section>
      <PendingList outgoing={props.outgoing} onCancel={props.onCancelRequest} boxed />
    </div>
  );
}

function useStreak(self: FriendStanding, friend: FriendStanding) {
  const { t, effectiveLanguage } = useLocalization();
  if (!friend.updatedAt) return null;
  const streak = describeFriendStreak(friend, friendTodaySeconds(self.days), friendTodaySeconds(friend.days));
  const name = friend.displayName;
  const started = streak.days > 0;
  const remaining = formatLocalizedDuration(streak.selfRemainingSeconds, effectiveLanguage);
  const status = streak.state === "kept" ? t("friends.streak.kept")
    : streak.state === "friendLeft" ? t(started ? "friends.streak.friendLeft" : "friends.streak.startFriend", { name })
      : streak.state === "selfLeft" ? t(started ? "friends.streak.selfLeft" : "friends.streak.startSelf", { duration: remaining })
        : t(started ? "friends.streak.bothLeft" : "friends.streak.startBoth");
  return { days: streak.days, started, status, atRisk: started && streak.state !== "kept" };
}

function vsMe(copy: FriendsFlowCopy, self: FriendStanding, friend: FriendStanding, language: Language): string {
  const gap = describeFriendGap(self.totalSeconds, friend.totalSeconds);
  if (gap.kind === "tied") return copy("layout.vsTied");
  const duration = formatLocalizedDuration(gap.seconds, language);
  return copy(gap.kind === "friendAhead" ? "layout.vsAhead" : "layout.vsBehind", { duration });
}

