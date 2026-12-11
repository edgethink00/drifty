import { Fragment, useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { shiftIsoDate } from "@drifty/domain";
import { ActionLabel } from "../../components/ActionLabel";
import { DayWeekToggle } from "../../components/DayWeekToggle";
import { KeyHint } from "../../components/KeyHint";
import { ModalPresence } from "../../components/ModalPresence";
import { formatLocalizedDateRangeLabel, formatLocalizedDuration, localeForDisplayLanguage } from "../../lib/formatting";
import { useAnchoredDialog } from "../../lib/useAnchoredDialog";
import { useDismissOnOutsidePress } from "../../lib/useDismissOnOutsidePress";
import { useModalDismiss } from "../../lib/useModalDismiss";
import { useOverlayDismiss } from "../../lib/useOverlayDismiss";
import type { CommunityFocusPercentileModel } from "../companion/communityFocusPercentile";
import { estimateCommunityFocusPercentile } from "../companion/communityFocusPercentile";
import { useLocalization } from "../localization/LocalizationContext";
import type { FriendGap, FriendNewsItem, FriendReaction, FriendReactionCount, FriendsPeriod, FriendStanding, FriendWeekDay } from "./friendsModel";
import {
  defaultComparisonFriendId,
  describeFriendGap,
  describeFriendStreak,
  FRIEND_REACTION_EMOJI,
  FRIEND_REACTIONS,
  FRIEND_STREAK_DAY_SECONDS,
  friendReactionDigest,
  friendTodaySeconds,
  friendWeekDays,
  friendWeekTotal,
  isFriendWeekStale,
  normalizeFriendHandle,
  rankFriends,
} from "./friendsModel";
import type { FriendHandle, FriendRequest } from "./friendsService";
import type { FriendsController } from "./useFriendsController";
import "./friends.css";

export type FriendsInviteLink = {
  /** The personal invite link, once created. */
  readonly url: string | null;
  readonly durationDays: number;
  /** uncreated: the account can make one; unavailable: invites are closed or unknown. */
  readonly state: "ready" | "uncreated" | "unavailable";
  readonly onCreate: (() => Promise<boolean>) | null;
};

export type FriendsCommunityModels = {
  readonly daily: CommunityFocusPercentileModel | null;
  readonly weekly: CommunityFocusPercentileModel | null;
};

export type FriendsPageProps = {
  readonly controller: FriendsController;
  readonly self: { readonly displayName: string; readonly avatarUrl: string | null; readonly days: readonly FriendWeekDay[] };
  readonly windowEndDay: string;
  readonly usualWeekSeconds: number | null;
  readonly communityModels: FriendsCommunityModels;
  readonly invite: FriendsInviteLink;
  /** Reactions after this moment are new; null shows every reaction from the last week. */
  readonly reactionsSeenAt: number | null;
  readonly onSignIn: () => void;
};

type T = ReturnType<typeof useLocalization>["t"];
type Language = Parameters<typeof formatLocalizedDuration>[1];

export function FriendsPage(props: FriendsPageProps) {
  const { t, effectiveLanguage } = useLocalization();
  const locale = localeForDisplayLanguage(effectiveLanguage);
  const { controller, windowEndDay } = props;
  const [period, setPeriod] = useState<FriendsPeriod>("week");
  const days = friendWeekDays(windowEndDay);
  const range = formatLocalizedDateRangeLabel(days[0] ?? windowEndDay, windowEndDay, effectiveLanguage);
  const todayLabel = new Intl.DateTimeFormat(locale, { month: "long", day: "numeric" }).format(new Date(windowEndDay + "T12:00:00"));
  const self = useMemo(() => ({
    id: "self",
    displayName: props.self.displayName,
    handle: controller.me?.handle ?? null,
    avatarUrl: props.self.avatarUrl,
    days: props.self.days,
    isSelf: true,
    updatedAt: null,
  }), [controller.me?.handle, props.self]);
  const standings = useMemo(
    () => rankFriends(self, controller.friends, windowEndDay, locale, period),
    [controller.friends, locale, period, self, windowEndDay],
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"add" | "invite" | null>(null);
  const [removeTarget, setRemoveTarget] = useState<FriendStanding | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [digestClosed, setDigestClosed] = useState(false);
  const friendIds = standings.filter((entry) => !entry.isSelf).map((entry) => entry.id);
  const comparisonId = selectedId && friendIds.includes(selectedId) ? selectedId : defaultComparisonFriendId(standings);
  const comparison = standings.find((entry) => entry.id === comparisonId && !entry.isSelf) ?? null;
  const selfStanding = standings.find((entry) => entry.isSelf) ?? null;
  const ready = controller.status === "ready";
  const hasFriends = friendIds.length > 0;
  const incoming = controller.requests.filter((request) => request.direction === "incoming");
  const outgoing = controller.requests.filter((request) => request.direction === "outgoing");
  const muted = useMemo(() => new Set(controller.friends.filter((entry) => entry.mutesNews).map((entry) => entry.id)), [controller.friends]);
  const digest = useMemo(() => friendReactionDigest(controller.news, props.reactionsSeenAt, muted), [controller.news, muted, props.reactionsSeenAt]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const changePreference = async (entry: FriendStanding, change: "hide" | "mute") => {
    const next = change === "hide" ? !entry.hidesMyFocus : !entry.mutesNews;
    const ok = await controller.setPreferences(entry.id, change === "hide" ? { hideMyFocus: next } : { muteNews: next });
    const key = !ok ? "friends.notice.preferenceFailed"
      : change === "hide" ? (next ? "friends.notice.hidden" : "friends.notice.shown")
        : next ? "friends.notice.muted" : "friends.notice.unmuted";
    setNotice(t(key, { name: entry.displayName }));
  };

  return (
    <div className="page friends-page">
      <header className="pg-head fr-head">
        <div className="fr-head__lead">
          <h1>{t("friends.title")}</h1>
          <p>{period === "day" ? t("friends.metaDay", { date: todayLabel }) : t("friends.meta", { range })}</p>
        </div>
        {ready ? (
          <div className="fr-head__actions">
            {hasFriends ? <PeriodSwitch period={period} onChange={setPeriod} /> : null}
            {hasFriends ? (
              <button type="button" className="app-btn app-btn--primary app-btn--header-action fr-add" onClick={() => setDialog("add")}>
                <UserPlusIcon />
                {t("friends.add")}
              </button>
            ) : null}
          </div>
        ) : null}
      </header>

      {notice ? <p className="fr-notice" role="status">{notice}</p> : null}

      {ready ? incoming.map((request) => (
        <RequestCard
          key={request.id}
          request={request}
          onRespond={async (accept) => {
            const result = await controller.respondRequest(request.id, accept);
            if (result.kind !== "done") return false;
            if (result.status === "added") {
              setNotice(t("friends.dialog.added", { name: result.displayName ?? request.displayName }));
              if (result.friendId) setSelectedId(result.friendId);
            }
            return true;
          }}
        />
      )) : null}

      {ready ? controller.suggestions.map((suggestion) => (
        <SuggestionCard
          key={suggestion.id}
          name={suggestion.displayName}
          avatarUrl={suggestion.avatarUrl}
          onAccept={async () => {
            const result = await controller.acceptSuggestion(suggestion.id);
            if (result.kind === "done" && result.status === "added") {
              setNotice(t("friends.dialog.added", { name: result.displayName ?? suggestion.displayName }));
              if (result.friendId) setSelectedId(result.friendId);
              return true;
            }
            return result.kind === "done";
          }}
          onDismiss={() => controller.dismissSuggestion(suggestion.id)}
        />
      )) : null}

      {ready && digest && !digestClosed ? <DigestCard counts={digest.counts} names={digest.names} onClose={() => setDigestClosed(true)} /> : null}

      <StatusBody status={controller.status} onRetry={controller.reload} onSignIn={props.onSignIn} />

      {ready ? (
        <div className={"fr-body" + (hasFriends ? "" : " fr-body--empty")}>
          <div className="fr-col">
            <section className="fr-card fr-list" aria-labelledby="fr-list-title">
              <div className="fr-cardhead">
                <h2 id="fr-list-title" className="fr-label">{t(period === "day" ? "friends.listTitleDay" : "friends.listTitle")}</h2>
                {hasFriends ? <span className="fr-label">{t("friends.listDiff")}</span> : null}
              </div>
              <ol className="fr-rows">
                {standings.map((entry) => (
                  <FriendRow
                    key={entry.id}
                    entry={entry}
                    period={period}
                    scaleSeconds={maxDaySeconds(standings)}
                    selected={!entry.isSelf && entry.id === comparison?.id}
                    onSelect={() => setSelectedId(entry.id)}
                    onHide={() => void changePreference(entry, "hide")}
                    onMute={() => void changePreference(entry, "mute")}
                    onRemove={() => setRemoveTarget(entry)}
                  />
                ))}
                {outgoing.map((request) => (
                  <PendingRow key={request.id} request={request} onCancel={() => controller.cancelRequest(request.id)} />
                ))}
                <InviteRow durationDays={props.invite.durationDays} showGift={props.invite.state !== "unavailable"} onInvite={() => setDialog("invite")} />
              </ol>
              <StandardLine
                period={period}
                selfSeconds={selfStanding?.totalSeconds ?? 0}
                usualWeekSeconds={props.usualWeekSeconds}
                communityModel={period === "day" ? props.communityModels.daily : props.communityModels.weekly}
              />
              <p className="fr-privacy"><EyeIcon />{t("friends.privacy")}</p>
            </section>
            {hasFriends ? <NewsCard news={controller.news} windowEndDay={windowEndDay} onReact={controller.react} /> : null}
          </div>
          <div className="fr-col">
            {hasFriends && selfStanding ? (
              comparison ? (
                <>
                  <ComparisonCard self={selfStanding} friend={comparison} period={period} />
                  {comparison.updatedAt ? <StreakCard self={selfStanding} friend={comparison} /> : null}
                </>
              ) : <p className="fr-card fr-soft">{t("friends.compare.pick")}</p>
            ) : (
              <EmptyCard durationDays={props.invite.durationDays} onInvite={() => setDialog("invite")} onAddById={() => setDialog("add")} />
            )}
          </div>
        </div>
      ) : null}

      <ModalPresence>
        {dialog === "add" ? (
          <AddFriendDialog
            me={controller.me}
            onAdd={controller.addByHandle}
            onChangeHandle={controller.changeHandle}
            onSetAcceptsRequests={controller.setAcceptsRequests}
            onDone={(message, friendId) => {
              setDialog(null);
              setNotice(message);
              if (friendId) setSelectedId(friendId);
            }}
            onInvite={() => setDialog("invite")}
            onClose={() => setDialog(null)}
          />
        ) : null}
      </ModalPresence>
      <ModalPresence>
        {dialog === "invite" ? (
          <InviteDialog
            invite={props.invite}
            me={controller.me}
            onAddById={() => setDialog("add")}
            onClose={() => setDialog(null)}
          />
        ) : null}
      </ModalPresence>
      <ModalPresence>
        {removeTarget ? (
          <RemoveDialog
            name={removeTarget.displayName}
            onCancel={() => setRemoveTarget(null)}
            onConfirm={async () => {
              const ok = await controller.remove(removeTarget.id);
              if (ok) setRemoveTarget(null);
              return ok;
            }}
          />
        ) : null}
      </ModalPresence>
    </div>
  );
}

function maxDaySeconds(standings: readonly FriendStanding[]): number {
  let max = 3600;
  for (const entry of standings) for (const day of entry.days) max = Math.max(max, day.focusSeconds);
  return max;
}

function PeriodSwitch({ period, onChange }: { readonly period: FriendsPeriod; readonly onChange: (period: FriendsPeriod) => void }) {
  const { t } = useLocalization();
  return (
    <DayWeekToggle
      ariaLabel={t("friends.period.label")}
      dayLabel={t("friends.period.day")}
      weekLabel={t("friends.period.week")}
      period={period === "day" ? "Today" : "Week"}
      onChange={(value) => onChange(value === "Today" ? "day" : "week")}
    />
  );
}

function StatusBody({ status, onRetry, onSignIn }: { readonly status: FriendsController["status"]; readonly onRetry: () => void; readonly onSignIn: () => void }) {
  const { t } = useLocalization();
  if (status === "loading") {
    return (
      <div className="fr-body" role="status" aria-label={t("friends.title")}>
        <div className="fr-card fr-skeleton"><span className="fr-bone" /><span className="fr-bone" /><span className="fr-bone" /></div>
      </div>
    );
  }
  if (status === "signed-out") {
    return (
      <div className="fr-card fr-state">
        <strong>{t("friends.signedOut.title")}</strong>
        <p>{t("friends.signedOut.body")}</p>
        <button type="button" className="app-btn app-btn--primary" onClick={onSignIn}>{t("friends.signIn")}</button>
      </div>
    );
  }
  if (status === "error" || status === "unavailable") {
    return (
      <div className="fr-card fr-state" role="alert">
        <strong>{t(status === "error" ? "friends.error" : "friends.unavailable")}</strong>
        <button type="button" className="app-btn app-btn--secondary" onClick={onRetry}>{t("friends.retry")}</button>
      </div>
    );
  }
  return null;
}

function Avatar({ name, src, size = 28, self = false }: { readonly name: string; readonly src: string | null; readonly size?: number; readonly self?: boolean }) {
  const style = { width: size, height: size, fontSize: Math.round(size * 0.42) };
  if (src) return <img className="fr-avatar" src={src} alt="" style={style} />;
  return <span className={"fr-avatar" + (self ? " is-self" : "")} style={style} aria-hidden="true">{Array.from(name.trim())[0]?.toUpperCase() ?? "?"}</span>;
}

function FriendRow({ entry, period, scaleSeconds, selected, onSelect, onHide, onMute, onRemove }: {
  readonly entry: FriendStanding;
  readonly period: FriendsPeriod;
  readonly scaleSeconds: number;
  readonly selected: boolean;
  readonly onSelect: () => void;
  readonly onHide: () => void;
  readonly onMute: () => void;
  readonly onRemove: () => void;
}) {
  const { t, effectiveLanguage } = useLocalization();
  const locale = localeForDisplayLanguage(effectiveLanguage);
  const name = entry.isSelf ? t("friends.youName", { name: entry.displayName }) : entry.displayName;
  const stale = isFriendWeekStale(entry.updatedAt);
  const notes = [
    entry.isSelf && entry.handle ? "@" + entry.handle : null,
    stale && entry.updatedAt ? t("friends.updated", { date: new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(new Date(entry.updatedAt)) }) : null,
    entry.hidesMyFocus ? t("friends.hiddenByMe") : null,
    entry.mutesNews ? t("friends.mutedByMe") : null,
  ].filter((note): note is string => note !== null);
  const streak = !entry.isSelf && (entry.streakDays ?? 0) >= 2 ? entry.streakDays ?? 0 : 0;
  const cells = (
    <>
      <span className="fr-row__rank">{entry.rank}</span>
      <span className="fr-row__who">
        <Avatar name={entry.displayName} src={entry.avatarUrl} self={entry.isSelf} />
        <span className="fr-row__name">
          <span className="fr-row__nameline">
            <strong>{name}</strong>
            {streak ? (
              <span className="fr-row__streak" title={t("friends.streakBadge", { count: streak, name: entry.displayName })}>
                <FlameIcon />{streak}
                <span className="sr-only">{t("friends.streakBadge", { count: streak, name: entry.displayName })}</span>
              </span>
            ) : null}
          </span>
          {notes.length > 0 ? <small>{notes.join(" · ")}</small> : null}
        </span>
      </span>
      <span className={"fr-mini" + (period === "day" ? " is-day" : "")} aria-hidden="true">
        {entry.days.map((day) => (
          <i key={day.day} style={{ height: Math.max(2, Math.round((day.focusSeconds / scaleSeconds) * 22)) }} />
        ))}
      </span>
      <span className="fr-row__time">{formatLocalizedDuration(entry.totalSeconds, effectiveLanguage)}</span>
      <span className="fr-row__diff">{entry.diffFromSelfSeconds === null ? "" : formatSignedDuration(entry.diffFromSelfSeconds, effectiveLanguage)}</span>
    </>
  );
  return (
    <li className={"fr-row" + (entry.isSelf ? " is-self" : "") + (selected ? " is-selected" : "")}>
      {entry.isSelf ? <div className="fr-row__main">{cells}</div> : (
        <button type="button" className="fr-row__main" aria-pressed={selected} onClick={onSelect}>{cells}</button>
      )}
      {entry.isSelf ? <span className="fr-row__menu-slot" /> : (
        <RowMenu name={entry.displayName} handle={entry.handle ?? null} hidden={entry.hidesMyFocus === true} muted={entry.mutesNews === true} onHide={onHide} onMute={onMute} onRemove={onRemove} />
      )}
    </li>
  );
}

function PendingRow({ request, onCancel }: { readonly request: FriendRequest; readonly onCancel: () => Promise<boolean> }) {
  const { t } = useLocalization();
  const [busy, setBusy] = useState(false);
  return (
    <li className="fr-row is-pending">
      <div className="fr-row__main">
        <span className="fr-row__rank" />
        <span className="fr-row__who">
          <Avatar name={request.displayName} src={request.avatarUrl} />
          <span className="fr-row__name">
            <strong>{request.displayName}</strong>
            <small>{(request.handle ? "@" + request.handle + " · " : "") + t("friends.pending.sent")}</small>
          </span>
        </span>
        <span className="fr-row__pending-action">
          <button
            type="button"
            className="fr-linkbtn"
            disabled={busy}
            aria-label={t("friends.pending.cancelAria", { name: request.displayName })}
            onClick={() => {
              setBusy(true);
              void onCancel().finally(() => setBusy(false));
            }}
          >
            {t("friends.pending.cancel")}
          </button>
        </span>
      </div>
      <span className="fr-row__menu-slot" />
    </li>
  );
}

function InviteRow({ durationDays, showGift, onInvite }: { readonly durationDays: number; readonly showGift: boolean; readonly onInvite: () => void }) {
  const { t } = useLocalization();
  return (
    <li className="fr-row is-invite">
      <button type="button" className="fr-row__main" onClick={onInvite}>
        <span className="fr-row__rank" />
        <span className="fr-row__who">
          <span className="fr-avatar fr-avatar--add" aria-hidden="true"><PlusIcon /></span>
          <span className="fr-row__name">
            <strong>{t("friends.invite.row")}</strong>
            <small>{showGift ? t("friends.invite.rowBody", { days: durationDays }) : t("friends.invite.rowBodyNoGift")}</small>
          </span>
        </span>
      </button>
      <span className="fr-row__menu-slot" />
    </li>
  );
}

function formatSignedDuration(seconds: number, language: Language): string {
  if (Math.abs(seconds) < 60) return "±0";
  return (seconds > 0 ? "+" : "−") + formatLocalizedDuration(Math.abs(seconds), language);
}

function RowMenu({ name, handle, hidden, muted, onHide, onMute, onRemove }: {
  readonly name: string;
  readonly handle: string | null;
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
          {handle ? <span className="fr-menu__label" aria-hidden="true">@{handle}</span> : null}
          <button type="button" role="menuitem" onClick={pick(onHide)}>{hidden ? <EyeIcon /> : <EyeOffIcon />}{t(hidden ? "friends.menu.show" : "friends.menu.hide", { name })}</button>
          <button type="button" role="menuitem" onClick={pick(onMute)}>{muted ? <BellIcon /> : <BellOffIcon />}{t(muted ? "friends.menu.unmute" : "friends.menu.mute", { name })}</button>
          <button type="button" role="menuitem" className="is-danger" onClick={pick(onRemove)}><UserRemoveIcon />{t("friends.remove")}</button>
        </div>
      ) : null}
    </div>
  );
}

function StandardLine({ period, selfSeconds, usualWeekSeconds, communityModel }: {
  readonly period: FriendsPeriod;
  readonly selfSeconds: number;
  readonly usualWeekSeconds: number | null;
  readonly communityModel: CommunityFocusPercentileModel | null;
}) {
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
  if (parts.length === 0) return null;
  return <p className="fr-standard">{parts.map((part, index) => <Fragment key={index}>{index > 0 ? <span aria-hidden="true"> · </span> : null}<span>{part}</span></Fragment>)}</p>;
}

function formatTopPercent(value: number): string {
  if (value >= 10) return String(Math.round(value));
  return value.toFixed(1).replace(/\.0$/u, "");
}

function gapText(t: T, gap: FriendGap, name: string, language: Language): string {
  if (gap.kind === "tied") return t("friends.compare.tied", { name });
  const duration = formatLocalizedDuration(gap.seconds, language);
  return t(gap.kind === "friendAhead" ? "friends.compare.friendAhead" : "friends.compare.selfAhead", { name, duration });
}

function ComparisonCard({ self, friend, period }: { readonly self: FriendStanding; readonly friend: FriendStanding; readonly period: FriendsPeriod }) {
  const { t, effectiveLanguage } = useLocalization();
  const locale = localeForDisplayLanguage(effectiveLanguage);
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short" });
  const gap = describeFriendGap(self.totalSeconds, friend.totalSeconds);
  const scale = Math.max(3600, ...self.days.map((day) => day.focusSeconds), ...friend.days.map((day) => day.focusSeconds));
  const titleId = useId();
  const today = self.days[self.days.length - 1]?.day;
  const sideNote = (entry: FriendStanding) => (period === "day"
    ? t("friends.compare.weekTotal", { duration: formatLocalizedDuration(friendWeekTotal(entry.days), effectiveLanguage) })
    : t("friends.compare.activeDays", { count: entry.activeDays }));
  return (
    <section className="fr-card fr-compare" aria-labelledby={titleId}>
      <div className="fr-cardhead"><h2 id={titleId} className="fr-label">{t("friends.compare.title", { name: friend.displayName })}</h2></div>
      <div className="fr-vs">
        <div className="fr-vs__side">
          <Avatar name={self.displayName} src={self.avatarUrl} size={36} self />
          <span><small>{t("friends.you")}</small><b>{formatLocalizedDuration(self.totalSeconds, effectiveLanguage)}</b><em>{sideNote(self)}</em></span>
        </div>
        <div className="fr-vs__side is-friend">
          <span><small>{friend.displayName}</small><b>{formatLocalizedDuration(friend.totalSeconds, effectiveLanguage)}</b><em>{sideNote(friend)}</em></span>
          <Avatar name={friend.displayName} src={friend.avatarUrl} size={36} />
        </div>
      </div>
      <p className="fr-vs__gap" data-kind={gap.kind}>{gapText(t, gap, friend.displayName, effectiveLanguage)}</p>
      <div className={"fr-pairs" + (period === "day" ? " is-day" : "")} role="img" aria-label={t("friends.compare.chartAria", { name: friend.displayName })}>
        {self.days.map((day, index) => {
          const other = friend.days[index]?.focusSeconds ?? 0;
          const label = weekday.format(new Date(day.day + "T12:00:00"));
          return (
            <div key={day.day} className={"fr-pair" + (day.day === today ? " is-today" : "")}>
              <span className="fr-pair__bars">
                <i className="is-self" style={{ height: barHeight(day.focusSeconds, scale) }} />
                <i style={{ height: barHeight(other, scale) }} />
              </span>
              <span className="fr-pair__day">{label}</span>
              <span className="sr-only">{t("friends.compare.dayAria", { day: label, self: formatLocalizedDuration(day.focusSeconds, effectiveLanguage), name: friend.displayName, friend: formatLocalizedDuration(other, effectiveLanguage) })}</span>
            </div>
          );
        })}
      </div>
      <div className="fr-legend">
        <span><i className="is-self" />{t("friends.you")}</span>
        <span><i />{friend.displayName}</span>
      </div>
    </section>
  );
}

function barHeight(seconds: number, scale: number): string {
  return seconds <= 0 ? "2px" : Math.max(4, Math.round((seconds / scale) * 100)) + "%";
}

function StreakCard({ self, friend }: { readonly self: FriendStanding; readonly friend: FriendStanding }) {
  const { t, effectiveLanguage } = useLocalization();
  const locale = localeForDisplayLanguage(effectiveLanguage);
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short" });
  const streak = describeFriendStreak(friend, friendTodaySeconds(self.days), friendTodaySeconds(friend.days));
  const titleId = useId();
  const name = friend.displayName;
  const remaining = formatLocalizedDuration(streak.selfRemainingSeconds, effectiveLanguage);
  const started = streak.days > 0;
  const line = streak.state === "kept" ? t("friends.streak.kept")
    : streak.state === "friendLeft" ? t(started ? "friends.streak.friendLeft" : "friends.streak.startFriend", { name })
      : streak.state === "selfLeft" ? t(started ? "friends.streak.selfLeft" : "friends.streak.startSelf", { duration: remaining })
        : t(started ? "friends.streak.bothLeft" : "friends.streak.startBoth");
  const today = self.days[self.days.length - 1]?.day;
  return (
    <section className={"fr-card fr-streak" + (started ? "" : " is-none")} aria-labelledby={titleId}>
      <div className="fr-streak__head">
        <span className="fr-streak__flame" aria-hidden="true"><FlameIcon /></span>
        <h2 id={titleId}>{started ? t("friends.streak.title", { count: streak.days }) : t("friends.streak.none")}</h2>
        <span className="fr-soft">{t("friends.streak.with", { name })}</span>
      </div>
      <div className="fr-streak__days" role="img" aria-label={t("friends.streak.chartAria", { name })}>
        {self.days.map((day, index) => {
          const other = friend.days[index]?.focusSeconds ?? 0;
          const isToday = day.day === today;
          return (
            <div key={day.day} className={"fr-streak__day" + (isToday ? " is-today" : "")}>
              <span>{weekday.format(new Date(day.day + "T12:00:00"))}</span>
              <i className={day.focusSeconds >= FRIEND_STREAK_DAY_SECONDS ? "is-on is-self" : isToday ? "is-open" : ""} />
              <i className={other >= FRIEND_STREAK_DAY_SECONDS ? "is-on" : isToday ? "is-open" : ""} />
            </div>
          );
        })}
      </div>
      <div className="fr-streak__foot">
        <span className="fr-streak__legend"><i className="is-on is-self" />{t("friends.streak.legendSelf")}<i className="is-on" />{t("friends.streak.legendFriend", { name })}</span>
      </div>
      <p className={"fr-streak__line" + (streak.state === "kept" ? " is-kept" : started ? " is-warn" : "")}>{line}</p>
    </section>
  );
}

function newsWhen(t: T, item: FriendNewsItem, windowEndDay: string, locale: string): string {
  if (item.kind === "weekly_top") return t("friends.news.thisWeek");
  if (item.eventDate === windowEndDay) return t("friends.news.today");
  if (item.eventDate === shiftIsoDate(windowEndDay, -1)) return t("friends.news.yesterday");
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(new Date(item.eventDate + "T12:00:00"));
}

function newsTitle(t: T, item: FriendNewsItem): string {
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

function newsDetail(t: T, item: FriendNewsItem, language: Language): string | null {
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

function NewsCard({ news, windowEndDay, onReact }: { readonly news: readonly FriendNewsItem[]; readonly windowEndDay: string; readonly onReact: FriendsController["react"] }) {
  const { t, effectiveLanguage } = useLocalization();
  const locale = localeForDisplayLanguage(effectiveLanguage);
  const titleId = useId();
  return (
    <section className="fr-card fr-news" aria-labelledby={titleId}>
      <div className="fr-cardhead">
        <h2 id={titleId} className="fr-label">{t("friends.news.title")}</h2>
        <span className="fr-label">{t("friends.news.range")}</span>
      </div>
      {news.length === 0 ? <p className="fr-soft fr-news__empty">{t("friends.news.empty")}</p> : (
        <ul className="fr-news__list">
          {news.map((item) => {
            const detail = newsDetail(t, item, effectiveLanguage);
            const reactors = item.isMine && item.reactors && item.reactors.length > 0
              ? item.reactors.map((reactor) => reactor.name + " " + FRIEND_REACTION_EMOJI[reactor.reaction]).join(" · ")
              : null;
            const sub = reactors ?? [newsWhen(t, item, windowEndDay, locale), detail].filter(Boolean).join(" · ");
            return (
              <li key={item.id} className={"fr-news__item" + (item.isMine ? " is-mine" : "")}>
                {item.kind === "friend_streak" ? (
                  <span className="fr-avatar fr-avatar--flame" style={{ width: 28, height: 28 }} aria-hidden="true"><FlameIcon /></span>
                ) : <Avatar name={item.displayName} src={item.avatarUrl} self={item.isMine} />}
                <span className="fr-news__text">
                  <strong>{newsTitle(t, item)}</strong>
                  <small>{sub}</small>
                </span>
                {item.isMine ? <ReactionTotals counts={item.reactions} /> : <ReactionControl item={item} onReact={onReact} />}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function ReactionTotals({ counts }: { readonly counts: readonly FriendReactionCount[] }) {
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
function ReactionControl({ item, onReact }: { readonly item: FriendNewsItem; readonly onReact: FriendsController["react"] }) {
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

function DigestCard({ counts, names, onClose }: { readonly counts: readonly FriendReactionCount[]; readonly names: readonly string[]; readonly onClose: () => void }) {
  const { t } = useLocalization();
  const shownNames = names.slice(0, 2).join(", ");
  const others = names.length - 2;
  return (
    <section className="fr-card fr-digest" role="status">
      <span className="fr-kudos" aria-hidden="true">
        {counts.map((entry) => <span key={entry.reaction} className="fr-kudo is-on">{FRIEND_REACTION_EMOJI[entry.reaction]}<b>{entry.count}</b></span>)}
      </span>
      <span className="fr-digest__text">{others > 0 ? t("friends.digest.more", { names: shownNames, count: others }) : t("friends.digest.one", { names: shownNames })}</span>
      <button type="button" className="fr-iconbtn" aria-label={t("friends.digest.close")} onClick={onClose}><CloseIcon /></button>
    </section>
  );
}

function EmptyCard({ durationDays, onInvite, onAddById }: { readonly durationDays: number; readonly onInvite: () => void; readonly onAddById: () => void }) {
  const { t } = useLocalization();
  return (
    <section className="fr-card fr-empty">
      <span className="fr-empty__icon" aria-hidden="true"><UserPlusIcon /></span>
      <strong>{t("friends.empty.title")}</strong>
      <p>{t("friends.empty.body", { days: durationDays })}</p>
      <div className="fr-empty__actions">
        <button type="button" className="app-btn app-btn--primary" onClick={onInvite}>{t("friends.invite.row")}</button>
        <button type="button" className="app-btn app-btn--secondary" onClick={onAddById}>{t("friends.invite.addById")}</button>
      </div>
    </section>
  );
}

function RequestCard({ request, onRespond }: { readonly request: FriendRequest; readonly onRespond: (accept: boolean) => Promise<boolean> }) {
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
    <section className="fr-card fr-suggest" aria-label={t("friends.request.title", { name: request.displayName })}>
      <Avatar name={request.displayName} src={request.avatarUrl} size={40} />
      <div className="fr-suggest__text">
        <strong>{t("friends.request.title", { name: request.displayName })}</strong>
        {request.handle ? <span className="fr-handle">@{request.handle}</span> : null}
        <p>{t("friends.request.body")}</p>
        {failed ? <p className="fr-error" role="alert">{t("friends.request.failed")}</p> : null}
        <div className="fr-suggest__actions">
          <button type="button" className="app-btn app-btn--primary" disabled={busy !== null} aria-busy={busy === "accept"} onClick={() => void run(true)}>{t("friends.request.accept")}</button>
          <button type="button" className="app-btn app-btn--secondary" disabled={busy !== null} aria-busy={busy === "decline"} onClick={() => void run(false)}>{t("friends.request.decline")}</button>
        </div>
      </div>
    </section>
  );
}

function SuggestionCard({ name, avatarUrl, onAccept, onDismiss }: { readonly name: string; readonly avatarUrl: string | null; readonly onAccept: () => Promise<boolean>; readonly onDismiss: () => Promise<boolean> }) {
  const { t } = useLocalization();
  const [busy, setBusy] = useState<"accept" | "dismiss" | null>(null);
  const [failed, setFailed] = useState(false);
  const run = async (kind: "accept" | "dismiss") => {
    setBusy(kind);
    setFailed(false);
    const ok = kind === "accept" ? await onAccept() : await onDismiss();
    setBusy(null);
    if (!ok) setFailed(true);
  };
  return (
    <section className="fr-card fr-suggest" aria-label={t("friends.suggestion.title", { name })}>
      <Avatar name={name} src={avatarUrl} size={40} />
      <div className="fr-suggest__text">
        <strong>{t("friends.suggestion.title", { name })}</strong>
        <p>{t("friends.suggestion.body")}</p>
        {failed ? <p className="fr-error" role="alert">{t("friends.suggestion.failed")}</p> : null}
        <div className="fr-suggest__actions">
          <button type="button" className="app-btn app-btn--primary" disabled={busy !== null} aria-busy={busy === "accept"} onClick={() => void run("accept")}>{t("friends.suggestion.accept")}</button>
          <button type="button" className="app-btn app-btn--secondary" disabled={busy !== null} onClick={() => void run("dismiss")}>{t("friends.suggestion.dismiss")}</button>
        </div>
      </div>
    </section>
  );
}

function Bold({ text }: { readonly text: string }): ReactNode {
  const parts = text.split("**");
  return <>{parts.map((part, index) => (index % 2 === 1 ? <strong key={index}>{part}</strong> : <Fragment key={index}>{part}</Fragment>))}</>;
}

function AddFriendDialog({ me, onAdd, onChangeHandle, onSetAcceptsRequests, onDone, onInvite, onClose }: {
  readonly me: FriendHandle | null;
  readonly onAdd: FriendsController["addByHandle"];
  readonly onChangeHandle: FriendsController["changeHandle"];
  readonly onSetAcceptsRequests: FriendsController["setAcceptsRequests"];
  readonly onDone: (message: string, friendId: string | null) => void;
  readonly onInvite: () => void;
  readonly onClose: () => void;
}) {
  const { t } = useLocalization();
  const panelRef = useRef<HTMLElement>(null);
  const [value, setValue] = useState("");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [allowBusy, setAllowBusy] = useState(false);
  const inputId = useId();
  const allowId = useId();
  useModalDismiss(onClose, { disabled: adding });
  const overlayDismiss = useOverlayDismiss(onClose, { disabled: adding });
  useAnchoredDialog(panelRef);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (adding) return;
    setAdding(true);
    setError(null);
    const result = await onAdd(value);
    setAdding(false);
    if (result.kind === "invalid") return setError(t("friends.dialog.invalid"));
    if (result.kind === "failed") return setError(t("friends.dialog.failed"));
    const name = result.displayName ?? "";
    switch (result.status) {
      case "requested":
        onDone(t("friends.dialog.requested", { name }), null);
        return;
      case "added":
        onDone(t("friends.dialog.added", { name }), result.friendId);
        return;
      case "already_requested":
        return setError(t("friends.dialog.alreadyRequested", { name }));
      case "already_friends":
        return setError(t("friends.dialog.already", { name }));
      case "own_handle":
        return setError(t("friends.dialog.ownId"));
      case "rate_limited":
        return setError(t("friends.dialog.rateLimited"));
      case "not_found":
        return setError(t("friends.dialog.notFound", { handle: normalizeFriendHandle(value) ?? value.trim() }));
    }
  };

  return (
    <div className="auth-modal__overlay" {...overlayDismiss}>
      <section
        ref={panelRef}
        className="auth-modal modal-shell fr-dialog"
        data-modal-variant="compact"
        role="dialog"
        aria-modal="true"
        aria-labelledby="fr-add-title"
        data-modal-initial-selector="[data-fr-friend-id]"
      >
        <div className="fr-dialog__head">
          <h2 id="fr-add-title">{t("friends.dialog.title")}</h2>
          <button type="button" className="fr-iconbtn" aria-label={t("friends.dialog.close")} onClick={onClose}><CloseIcon /></button>
        </div>
        <form className="fr-dialog__block" onSubmit={(event) => void submit(event)}>
          <label className="fr-label" htmlFor={inputId}>{t("friends.dialog.idLabel")}</label>
          <div className="fr-linkrow">
            <span className="fr-field fr-field--input fr-handle-field">
              <span aria-hidden="true">@</span>
              <input
                id={inputId}
                data-fr-friend-id
                value={value}
                placeholder={t("friends.dialog.idPlaceholder")}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? inputId + "-error" : undefined}
                onChange={(event) => { setValue(event.currentTarget.value); setError(null); }}
              />
            </span>
            <button type="submit" className="app-btn app-btn--primary" disabled={adding || value.trim() === ""} aria-busy={adding}>
              <ActionLabel busy={adding} busyLabel={t("friends.dialog.adding")}>{t("friends.dialog.codeSubmit")}</ActionLabel>
            </button>
          </div>
          {error ? <p id={inputId + "-error"} className="fr-error" role="alert">{error}</p> : null}
        </form>
        <div className="fr-dialog__block fr-dialog__mine">
          <span className="fr-label">{t("friends.dialog.myId")}</span>
          <MyIdField me={me} onChange={onChangeHandle} />
          {me ? (
            <label className="fr-check" htmlFor={allowId}>
              <input
                id={allowId}
                type="checkbox"
                checked={me.acceptsRequests}
                disabled={allowBusy}
                onChange={(event) => {
                  const next = event.currentTarget.checked;
                  setAllowBusy(true);
                  void onSetAcceptsRequests(next).finally(() => setAllowBusy(false));
                }}
              />
              <span><strong>{t("friends.dialog.allowRequests")}</strong><small>{t("friends.dialog.allowRequestsHint")}</small></span>
            </label>
          ) : null}
        </div>
        <p className="fr-dialog__switch">
          <span>{t("friends.dialog.inviteInstead")}</span>
          <button type="button" className="fr-linkbtn fr-linkbtn--accent" onClick={onInvite}><GiftIcon />{t("friends.dialog.inviteInsteadAction")}</button>
        </p>
      </section>
    </div>
  );
}

/** The person's own ID: copy it to share, or change it in place. */
function MyIdField({ me, onChange }: { readonly me: FriendHandle | null; readonly onChange: FriendsController["changeHandle"] }) {
  const { t } = useLocalization();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ readonly text: string; readonly error: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  const inputId = useId();
  const editRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (editing) editRef.current?.focus();
  }, [editing]);
  if (!me) return <p className="fr-soft">{t("friends.dialog.idUnavailable")}</p>;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const typed = normalizeFriendHandle(draft);
    if (!typed) return setMessage({ text: t("friends.dialog.invalid"), error: true });
    setSaving(true);
    const result = await onChange(draft);
    setSaving(false);
    if (result.kind === "failed") return setMessage({ text: t("friends.dialog.idFailed"), error: true });
    switch (result.status) {
      case "ok":
        setEditing(false);
        setMessage({ text: t("friends.dialog.idSaved", { handle: result.handle ?? typed }), error: false });
        return;
      case "taken":
        return setMessage({ text: t("friends.dialog.idTaken", { handle: typed }), error: true });
      case "reserved":
        return setMessage({ text: t("friends.dialog.idReserved"), error: true });
      case "invalid":
        return setMessage({ text: t("friends.dialog.invalid"), error: true });
    }
  };

  if (editing) {
    return (
      <form className="fr-dialog__block" onSubmit={(event) => void save(event)}>
        <label className="sr-only" htmlFor={inputId}>{t("friends.dialog.newIdLabel")}</label>
        <div className="fr-linkrow">
          <span className="fr-field fr-field--input fr-handle-field">
            <span aria-hidden="true">@</span>
            <input
              id={inputId}
              ref={editRef}
              value={draft}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={message?.error ? true : undefined}
              aria-describedby={inputId + "-hint"}
              onChange={(event) => { setDraft(event.currentTarget.value); setMessage(null); }}
            />
          </span>
          <button type="submit" className="app-btn app-btn--primary" disabled={saving || draft.trim() === ""} aria-busy={saving}>{t("friends.dialog.saveId")}</button>
          <button type="button" className="app-btn app-btn--secondary" disabled={saving} onClick={() => { setEditing(false); setMessage(null); }}>{t("friends.dialog.cancelEdit")}</button>
        </div>
        <p id={inputId + "-hint"} className={message?.error ? "fr-error" : "fr-hint"} role={message?.error ? "alert" : undefined}>{message?.text ?? t("friends.dialog.idRules")}</p>
      </form>
    );
  }

  return (
    <>
      <div className="fr-linkrow">
        <span className="fr-field fr-handle-field is-mine">@{me.handle}</span>
        <button
          type="button"
          className="app-btn app-btn--secondary"
          onClick={() => {
            if (!navigator.clipboard) return;
            void navigator.clipboard.writeText("@" + me.handle).then(() => setCopied(true), () => undefined);
          }}
        >
          <CopyIcon />{copied ? t("friends.dialog.copied") : t("friends.dialog.copy")}
        </button>
        <button type="button" className="fr-linkbtn" onClick={() => { setDraft(me.handle); setEditing(true); setMessage(null); }}>{t("friends.dialog.editId")}</button>
      </div>
      {message ? <p className="fr-hint" role="status">{message.text}</p> : null}
    </>
  );
}

function InviteDialog({ invite, me, onAddById, onClose }: {
  readonly invite: FriendsInviteLink;
  readonly me: FriendHandle | null;
  readonly onAddById: () => void;
  readonly onClose: () => void;
}) {
  const { t } = useLocalization();
  const panelRef = useRef<HTMLElement>(null);
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");
  const [creating, setCreating] = useState<"idle" | "creating" | "failed">("idle");
  useModalDismiss(onClose);
  const overlayDismiss = useOverlayDismiss(onClose);
  useAnchoredDialog(panelRef);

  const copyLink = () => {
    if (!invite.url || !navigator.clipboard) return setCopy("failed");
    navigator.clipboard.writeText(invite.url).then(() => setCopy("copied"), () => setCopy("failed"));
  };

  return (
    <div className="auth-modal__overlay" {...overlayDismiss}>
      <section
        ref={panelRef}
        className="auth-modal modal-shell fr-dialog fr-invite"
        data-modal-variant="compact"
        role="dialog"
        aria-modal="true"
        aria-labelledby="fr-invite-title"
        data-modal-initial-selector={invite.url ? "[data-fr-copy]" : "[data-fr-add-by-id]"}
      >
        <div className="fr-dialog__head">
          <h2 id="fr-invite-title">{t("friends.invite.title")}</h2>
          <button type="button" className="fr-iconbtn" aria-label={t("friends.dialog.close")} onClick={onClose}><CloseIcon /></button>
        </div>
        <div className="fr-dialog__block">
          <span className="fr-label">{t("friends.dialog.linkLabel")}</span>
          {invite.state === "ready" && invite.url ? (
            <div className="fr-linkrow">
              <input className="fr-field" readOnly value={invite.url} aria-label={t("friends.dialog.linkLabel")} onFocus={(event) => event.currentTarget.select()} />
              <button type="button" className="app-btn app-btn--primary" data-fr-copy onClick={copyLink}><CopyIcon />{copy === "copied" ? t("friends.dialog.copied") : t("friends.dialog.copy")}</button>
            </div>
          ) : invite.state === "uncreated" && invite.onCreate ? (
            <div className="fr-linkrow">
              <button
                type="button"
                className="app-btn app-btn--primary"
                disabled={creating === "creating"}
                aria-busy={creating === "creating"}
                onClick={() => {
                  setCreating("creating");
                  void invite.onCreate?.().then((ok) => setCreating(ok ? "idle" : "failed"));
                }}
              >
                <ActionLabel busy={creating === "creating"} busyLabel={t("friends.dialog.creating")}>{t("friends.dialog.create")}</ActionLabel>
              </button>
              {creating === "failed" ? <span className="fr-error" role="alert">{t("friends.dialog.createFailed")}</span> : null}
            </div>
          ) : (
            <p className="fr-soft">{t("friends.dialog.noLink")}</p>
          )}
          {copy === "failed" ? <p className="fr-error" role="alert">{t("friends.dialog.createFailed")}</p> : null}
        </div>
        <ul className="fr-points">
          {invite.state !== "unavailable" ? <li><GiftIcon /><span><Bold text={t("friends.dialog.pointGift", { days: invite.durationDays })} /></span></li> : null}
          <li><LinkIcon /><span><Bold text={t("friends.dialog.pointLink")} /></span></li>
          <li><UserPlusIcon /><span><Bold text={me ? t("friends.invite.pointExisting", { handle: me.handle }) : t("friends.invite.pointExistingNoId")} /></span></li>
          <li><EyeIcon /><span><Bold text={t("friends.dialog.pointPrivacy")} /></span></li>
        </ul>
        <p className="fr-dialog__switch">
          <button type="button" className="fr-linkbtn fr-linkbtn--accent" data-fr-add-by-id onClick={onAddById}><UserPlusIcon />{t("friends.invite.addById")}</button>
        </p>
      </section>
    </div>
  );
}

function RemoveDialog({ name, onCancel, onConfirm }: { readonly name: string; readonly onCancel: () => void; readonly onConfirm: () => Promise<boolean> }) {
  const { t } = useLocalization();
  const panelRef = useRef<HTMLElement>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useModalDismiss(onCancel, { disabled: busy });
  const overlayDismiss = useOverlayDismiss(onCancel, { disabled: busy });
  useAnchoredDialog(panelRef);
  return (
    <div className="auth-modal__overlay" {...overlayDismiss}>
      <section
        ref={panelRef}
        className="auth-modal modal-shell fr-remove"
        data-modal-variant="compact"
        role="dialog"
        aria-modal="true"
        aria-busy={busy}
        aria-labelledby="fr-remove-title"
        aria-describedby="fr-remove-body"
        data-modal-initial-selector="[data-fr-remove-cancel]"
      >
        <div className="auth-modal__header">
          <h2 id="fr-remove-title">{t("friends.removeDialog.title", { name })}</h2>
          <p id="fr-remove-body" className="fr-soft">{t("friends.removeDialog.body")}</p>
          {failed && !busy ? <p className="fr-error" role="alert">{t("friends.removeDialog.failed")}</p> : null}
        </div>
        <div className="fr-remove__actions">
          <button type="button" className="modal-btn modal-btn--ghost" data-fr-remove-cancel disabled={busy} onClick={onCancel}>
            {t("common.cancel")}
            <KeyHint shortcut="escape" />
          </button>
          <button
            type="button"
            className="modal-btn modal-btn--danger"
            disabled={busy}
            aria-busy={busy}
            onClick={() => {
              setBusy(true);
              setFailed(false);
              void onConfirm().then((ok) => { setBusy(false); if (!ok) setFailed(true); });
            }}
          >
            <ActionLabel busy={busy} busyLabel={t("friends.removeDialog.removing")}>{t("friends.removeDialog.confirm")}</ActionLabel>
          </button>
        </div>
      </section>
    </div>
  );
}

const iconProps = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
function UserPlusIcon() { return <svg {...iconProps} width="16" height="16"><path d="M15 20v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1" /><circle cx="8.5" cy="8" r="3.5" /><path d="M19 8v6M22 11h-6" /></svg>; }
function UserRemoveIcon() { return <svg {...iconProps} width="15" height="15"><path d="M15 20v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1" /><circle cx="8.5" cy="8" r="3.5" /><path d="m17 8 4 4m0-4-4 4" /></svg>; }
function EyeIcon() { return <svg {...iconProps} width="14" height="14"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></svg>; }
function EyeOffIcon() { return <svg {...iconProps} width="15" height="15"><path d="M3 3l18 18M10.6 6.1A9.8 9.8 0 0 1 12 6c6 0 9.5 6 9.5 6a16 16 0 0 1-3 3.6M6.6 6.6C3.9 8.3 2.5 12 2.5 12S6 18 12 18c1.6 0 3-.4 4.2-1" /><path d="M9.9 10a3 3 0 0 0 4.1 4.1" /></svg>; }
function BellIcon() { return <svg {...iconProps} width="15" height="15"><path d="M6 9a6 6 0 0 1 12 0c0 3 .8 5.2 2 6.5H4c1.2-1.3 2-3.5 2-6.5Z" /><path d="M10.3 19.5a2 2 0 0 0 3.4 0" /></svg>; }
function BellOffIcon() { return <svg {...iconProps} width="15" height="15"><path d="M3 3l18 18M17.7 12.7c.2 1.2.7 2.2 1.8 2.8H8M6.3 8.2A6 6 0 0 1 16.6 6.4" /><path d="M6 9v.5c0 2.6-.7 4.6-2 6h4M10.3 19.5a2 2 0 0 0 3.4 0" /></svg>; }
function DotsIcon() { return <svg {...iconProps} width="16" height="16"><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></svg>; }
function CopyIcon() { return <svg {...iconProps} width="14" height="14"><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>; }
function CloseIcon() { return <svg {...iconProps} width="16" height="16"><path d="M6 6l12 12M18 6 6 18" /></svg>; }
function PlusIcon() { return <svg {...iconProps} width="14" height="14"><path d="M12 5v14M5 12h14" /></svg>; }
function FlameIcon() { return <svg {...iconProps} width="14" height="14"><path d="M12 3c1 3 4.5 4.6 4.5 9a4.5 4.5 0 0 1-9 0c0-1.8.8-3.1 1.8-4.1.2 1.4 1 2.3 2.1 2.5C11 8 11 5.4 12 3Z" /></svg>; }
function LinkIcon() { return <svg {...iconProps} width="16" height="16"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" /><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" /></svg>; }
function GiftIcon() { return <svg {...iconProps} width="16" height="16"><rect x="3" y="8" width="18" height="4" rx="1" /><path d="M12 8v13M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" /><path d="M7.5 8a2.5 2.5 0 0 1 0-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5" /></svg>; }
