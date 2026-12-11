import { useId, useState, type ReactNode } from "react";
import { PageTabs, pageTabId } from "../../components/PageTabs";
import { formatLocalizedDuration, localeForDisplayLanguage } from "../../lib/formatting";
import { useLocalization } from "../localization/LocalizationContext";
import { sourceLine } from "./FriendsAddFlowParts";
import type { StandardInput } from "./FriendsShared";
import { Avatar, formatSignedDuration, gapText, newsDetail, newsTitle, newsWhen, pendingRowLabel, ReactionControl, ReactionTotals, RowMenu, useStandardParts } from "./FriendsShared";
import type { FriendsAddFlow, FriendsLayout } from "./friendsAddFlow";
import { useFriendsFlowCopy } from "./friendsAddFlowCopy";
import { ChevronIcon, CloseIcon, EyeIcon, FlameIcon, LinkIcon, MailIcon, PlusIcon, UserPlusIcon } from "./friendsIcons";
import type { FriendNewsItem, FriendReactionDigest, FriendsPeriod, FriendStanding } from "./friendsModel";
import { describeFriendGap, describeFriendStreak, FRIEND_REACTION_EMOJI, FRIEND_STREAK_DAY_SECONDS, friendTodaySeconds } from "./friendsModel";
import type { FriendRequest } from "./friendsService";
import type { FriendsController } from "./useFriendsController";
import "./friendsLayouts.css";

/**
 * Layouts for the whole Friends tab, under review (2026-12-11, second round
 * after checking Oura Circles, WakaTime, Discord, Spotify, Duolingo and Apple
 * Fitness screens). Only the browser preview shows them
 * (`&layout=board|rows|desk`); the app keeps the current page until the
 * owner picks one. All share one line under the title, compact requests, one
 * accent (the person's own focus) and the privacy note at the foot.
 *
 *  board  the ranking and the chosen friend side by side, the streak folded
 *         into the comparison, news under the ranking
 *  rows   one flat row per person with their seven days (Oura, WakaTime); the
 *         friend compared opens under their row; news follows (Duolingo)
 *  desk   Friends and Pending as tabs over the list (Discord), news in a
 *         rail beside it (Spotify)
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
  /** Desk shows incoming requests under its Pending tab instead of above the page. */
  readonly incoming: readonly FriendRequest[];
  readonly onRespond: (request: FriendRequest) => (accept: boolean) => Promise<boolean>;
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
  if (props.layout === "rows") return <RowsLayout {...props} />;
  if (props.layout === "desk") return <DeskLayout {...props} />;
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
export function RequestStrip({ request, flow, onRespond, bare = false }: { readonly request: FriendRequest; readonly flow: FriendsAddFlow; readonly onRespond: (accept: boolean) => Promise<boolean>; readonly bare?: boolean }) {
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
    <section className={bare ? "frx-request is-bare" : "fr-card frx-request"} aria-label={t("friends.request.title", { name: request.displayName })}>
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

/* ---------- Rows (Oura, WakaTime, Duolingo) ---------- */

/** One flat row per person, the person included; the friend compared opens under their row, news follows the list. */
function RowsLayout(props: FriendsLayoutProps) {
  const { t } = useLocalization();
  const expanded = useExpandedFriend(props);
  return (
    <div className="frx-rowsview">
      <section className="fr-card frx-peoplecard" aria-labelledby="frx-people-title">
        <div className="fr-cardhead">
          <h2 id="frx-people-title" className="fr-label">{t(props.period === "day" ? "friends.listTitleDay" : "friends.listTitle")}</h2>
          <span className="fr-label">{t("friends.listDiff")}</span>
        </div>
        <PeopleList {...props} viz="spark" expandedId={expanded.id} onToggle={expanded.toggle} />
        <div className="frx-rank__foot">
          <PendingList outgoing={props.outgoing} onCancel={props.onCancelRequest} />
          <InviteLine flow={props.flow} days={props.inviteDays} showGift={props.showGift} onInvite={props.onInvite} />
        </div>
      </section>
      <NewsPanel {...props} />
    </div>
  );
}

/* ---------- Desk (Discord, Spotify) ---------- */

type DeskTab = "friends" | "pending";

/** Friends and pending requests as tabs over the list, news in a rail beside it. */
function DeskLayout(props: FriendsLayoutProps) {
  const copy = useFriendsFlowCopy();
  const [tab, setTab] = useState<DeskTab>("friends");
  const expanded = useExpandedFriend(props);
  const friends = props.standings.length - 1;
  const pending = props.incoming.length + props.outgoing.length;
  return (
    <div className="frx-desk">
      <div className="page-toolbar frx-desk__toolbar">
        <PageTabs<DeskTab>
          tabs={[
            { id: "friends", label: copy("layout.tabFriends", { count: friends }) },
            { id: "pending", label: pending > 0 ? copy("layout.tabPending", { count: pending }) : copy("layout.tabPendingNone"), badgeLabel: props.incoming.length > 0 ? copy("layout.newRequests") : undefined },
          ]}
          activeTab={tab}
          onChange={setTab}
          ariaLabel={copy("layout.tabsAria")}
          idPrefix="frx-desk"
          panelId="frx-desk-panel"
        />
      </div>
      <div className="frx-desk__body">
        <section id="frx-desk-panel" role="tabpanel" aria-labelledby={pageTabId("frx-desk", tab)} className="fr-card frx-peoplecard">
          {tab === "friends" ? (
            <>
              <PeopleList {...props} viz="bar" expandedId={expanded.id} onToggle={expanded.toggle} />
              <div className="frx-rank__foot">
                <InviteLine flow={props.flow} days={props.inviteDays} showGift={props.showGift} onInvite={props.onInvite} />
              </div>
            </>
          ) : <PendingPanel {...props} />}
        </section>
        <NewsPanel {...props} rail />
      </div>
    </div>
  );
}

function PendingPanel(props: FriendsLayoutProps) {
  const copy = useFriendsFlowCopy();
  if (props.incoming.length === 0 && props.outgoing.length === 0) return <p className="frx-quiet frx-pendingpanel__none">{copy("layout.noPending")}</p>;
  return (
    <div className="frx-pendingpanel">
      {props.incoming.length > 0 ? (
        <div className="frx-pending">
          <h3 className="fr-label">{copy("layout.received")} <span className="frx-count">{props.incoming.length}</span></h3>
          <ul className="frx-received">
            {props.incoming.map((request) => <li key={request.id}><RequestStrip request={request} flow={props.flow} onRespond={props.onRespond(request)} bare /></li>)}
          </ul>
        </div>
      ) : null}
      <PendingList outgoing={props.outgoing} onCancel={props.onCancelRequest} />
    </div>
  );
}

/* ---------- People rows ---------- */

function useExpandedFriend(props: FriendsLayoutProps) {
  const [closed, setClosed] = useState(false);
  const current = props.comparison?.id ?? null;
  return {
    id: closed ? null : current,
    toggle: (id: string) => {
      if (id === current && !closed) { setClosed(true); return; }
      setClosed(false);
      props.onSelect(id);
    },
  };
}

function PeopleList(props: FriendsLayoutProps & { readonly viz: "spark" | "bar"; readonly expandedId: string | null; readonly onToggle: (id: string) => void }) {
  const daysScale = Math.max(3600, ...props.standings.flatMap((entry) => entry.days.map((day) => day.focusSeconds)));
  const totalScale = Math.max(60, ...props.standings.map((entry) => entry.totalSeconds));
  return (
    <ol className={"frx-people frx-people--" + props.viz}>
      {props.standings.map((entry) => (
        <PersonRow
          key={entry.id}
          entry={entry}
          self={props.self}
          period={props.period}
          viz={props.viz}
          scale={props.viz === "spark" ? daysScale : totalScale}
          expanded={!entry.isSelf && props.expandedId === entry.id}
          onToggle={() => props.onToggle(entry.id)}
          onHide={() => props.onHide(entry)}
          onMute={() => props.onMute(entry)}
          onRemove={() => props.onRemove(entry)}
        />
      ))}
    </ol>
  );
}

function PersonRow({ entry, self, period, viz, scale, expanded, onToggle, onHide, onMute, onRemove }: {
  readonly entry: FriendStanding;
  readonly self: FriendStanding;
  readonly period: FriendsPeriod;
  readonly viz: "spark" | "bar";
  readonly scale: number;
  readonly expanded: boolean;
  readonly onToggle: () => void;
  readonly onHide: () => void;
  readonly onMute: () => void;
  readonly onRemove: () => void;
}) {
  const { t, effectiveLanguage } = useLocalization();
  const copy = useFriendsFlowCopy();
  const detailId = useId();
  const streak = !entry.isSelf && (entry.streakDays ?? 0) >= 2 ? entry.streakDays ?? 0 : 0;
  const sub = [
    entry.isSelf ? entry.handle : null,
    streak ? copy("layout.streakShort", { count: streak }) : null,
    entry.hidesMyFocus ? t("friends.hiddenByMe") : null,
    entry.mutesNews ? t("friends.mutedByMe") : null,
  ].filter(Boolean).join(" · ");
  const today = entry.days[entry.days.length - 1]?.day;
  const cells = (
    <>
      <span className="frx-row__rank">{entry.rank}</span>
      <span className="frx-person__who">
        <Avatar name={entry.displayName} src={entry.avatarUrl} self={entry.isSelf} />
        <span className="frx-person__name">
          <span><strong>{entry.displayName}</strong>{entry.isSelf ? <span className="frx-tag">{t("friends.you")}</span> : null}</span>
          {sub ? <small>{streak ? <FlameIcon /> : null}{sub}</small> : null}
        </span>
      </span>
      {viz === "spark" ? (
        <span className={"frx-spark" + (entry.isSelf ? " is-self" : "") + (period === "day" ? " is-day" : "")} aria-hidden="true">
          {entry.days.map((day) => <i key={day.day} className={day.day === today ? "is-today" : undefined} style={{ height: day.focusSeconds <= 0 ? 2 : Math.max(3, Math.round((day.focusSeconds / scale) * 28)) }} />)}
        </span>
      ) : (
        <span className="frx-row__bar" aria-hidden="true"><span style={{ width: (entry.totalSeconds <= 0 ? 0 : Math.max(2, Math.round((entry.totalSeconds / scale) * 100))) + "%" }} /></span>
      )}
      <span className="frx-person__time">{formatLocalizedDuration(entry.totalSeconds, effectiveLanguage)}</span>
      <span className="frx-person__diff">{entry.diffFromSelfSeconds === null ? "" : formatSignedDuration(entry.diffFromSelfSeconds, effectiveLanguage)}</span>
      <span className="frx-person__chev" aria-hidden="true">{entry.isSelf ? null : <ChevronIcon />}</span>
    </>
  );
  return (
    <li className={"frx-person" + (entry.isSelf ? " is-self" : "") + (expanded ? " is-open" : "")}>
      <div className="frx-person__line">
        {entry.isSelf
          ? <div className="frx-person__main">{cells}</div>
          : <button type="button" className="frx-person__main" aria-expanded={expanded} aria-controls={expanded ? detailId : undefined} onClick={onToggle}>{cells}</button>}
        <span className="frx-row__menu">
          {entry.isSelf ? null : <RowMenu name={entry.displayName} idLabel={entry.handle ? "@" + entry.handle : null} hidden={entry.hidesMyFocus === true} muted={entry.mutesNews === true} onHide={onHide} onMute={onMute} onRemove={onRemove} />}
        </span>
      </div>
      {expanded ? <PersonDetail id={detailId} self={self} friend={entry} period={period} /> : null}
    </li>
  );
}

/** Under an open row: me against the friend day by day, and the streak. */
function PersonDetail({ id, self, friend, period }: { readonly id: string; readonly self: FriendStanding; readonly friend: FriendStanding; readonly period: FriendsPeriod }) {
  const { t, effectiveLanguage } = useLocalization();
  const copy = useFriendsFlowCopy();
  const gap = describeFriendGap(self.totalSeconds, friend.totalSeconds);
  const streak = useStreak(self, friend);
  return (
    <div id={id} className="frx-detail">
      <div className="frx-detail__head">
        <strong>{gapText(t, gap, friend.displayName, effectiveLanguage)}</strong>
        <span className="frx-legend"><i className="is-self" />{t("friends.you")}<i />{friend.displayName}<i className="is-mark"><FlameIcon /></i>{copy("layout.bothDay")}</span>
      </div>
      <PairBars self={self} friend={friend} period={period} size="row" marks />
      {streak ? (
        <p className={"frx-streakline" + (streak.atRisk ? " is-risk" : "")}>
          <FlameIcon />
          <b>{streak.started ? copy("layout.streakShort", { count: streak.days }) : copy("layout.streakNone")}</b>
          <span>{streak.status}</span>
        </p>
      ) : null}
    </div>
  );
}


/* ---------- Shared parts ---------- */

/** Me against one friend: both totals, the gap, the seven days and the streak in one card. */
function DuelCard({ self, friend, period, size, menu }: { readonly self: FriendStanding; readonly friend: FriendStanding; readonly period: FriendsPeriod; readonly size: "md"; readonly menu?: ReactNode }) {
  const { t, effectiveLanguage } = useLocalization();
  const copy = useFriendsFlowCopy();
  const gap = describeFriendGap(self.totalSeconds, friend.totalSeconds);
  const streak = useStreak(self, friend);
  const titleId = useId();
  const avatar = 32;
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

function PairBars({ self, friend, period, size, marks = false }: { readonly self: FriendStanding; readonly friend: FriendStanding; readonly period: FriendsPeriod; readonly size: "row" | "md"; readonly marks?: boolean }) {
  const { t, effectiveLanguage } = useLocalization();
  const locale = localeForDisplayLanguage(effectiveLanguage);
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short" });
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

function NewsPanel(props: FriendsLayoutProps & { readonly rail?: boolean }) {
  const { t } = useLocalization();
  const titleId = useId();
  return (
    <section className={"fr-card frx-news" + (props.rail ? " is-rail" : "")} aria-labelledby={titleId}>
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
