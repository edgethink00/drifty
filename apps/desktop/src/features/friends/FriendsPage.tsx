import { Fragment, useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { shiftIsoDate } from "@drifty/domain";
import { ActionLabel } from "../../components/ActionLabel";
import { DayWeekToggle } from "../../components/DayWeekToggle";
import { KeyHint } from "../../components/KeyHint";
import { ModalPresence } from "../../components/ModalPresence";
import type { NoticeIconName, NoticeTone } from "../../components/NoticeCard";
import { NoticeCard } from "../../components/NoticeCard";
import { useFloatingNotice } from "../../components/useFloatingNotice";
import { formatLocalizedDateRangeLabel, formatLocalizedDuration, localeForDisplayLanguage } from "../../lib/formatting";
import { useAnchoredDialog } from "../../lib/useAnchoredDialog";
import { useDismissOnOutsidePress } from "../../lib/useDismissOnOutsidePress";
import { useModalDismiss } from "../../lib/useModalDismiss";
import { useOverlayDismiss } from "../../lib/useOverlayDismiss";
import type { CommunityFocusPercentileModel } from "../companion/communityFocusPercentile";
import { estimateCommunityFocusPercentile } from "../companion/communityFocusPercentile";
import { useLocalization } from "../localization/LocalizationContext";
import { MutualLine, PendingLinkCard, sourceLine } from "./FriendsAddFlowParts";
import type { FriendsAddFlow, FriendsSentFeedback } from "./friendsAddFlow";
import { useFriendsFlowCopy } from "./friendsAddFlowCopy";
import {
  BellIcon,
  BellOffIcon,
  CheckIcon,
  CloseIcon,
  CopyIcon,
  DotsIcon,
  EyeIcon,
  EyeOffIcon,
  FlameIcon,
  GiftIcon,
  LinkIcon,
  MailIcon,
  PlusIcon,
  RefreshIcon,
  UserPlusIcon,
  UserRemoveIcon,
} from "./friendsIcons";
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
  friendTargetLabel,
  isFriendWeekStale,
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
  /** Where "request sent" shows; only the browser preview picks another than the page line. */
  readonly sentFeedback?: FriendsSentFeedback;
  readonly onSignIn: () => void;
};

type T = ReturnType<typeof useLocalization>["t"];
type Language = Parameters<typeof formatLocalizedDuration>[1];

/** A short page notice. The page line shows its text; the app notice shows title and detail. */
type PageNotice = {
  readonly id: number;
  readonly text: string;
  readonly title?: string;
  readonly detail?: string;
  readonly tone: NoticeTone;
  readonly icon: NoticeIconName;
};
type PageNoticeLook = Partial<Pick<PageNotice, "title" | "detail" | "tone" | "icon">>;

/** What the add dialog reports when it closes. */
type AddFriendOutcome =
  | { readonly kind: "requested"; readonly target: string }
  | { readonly kind: "added"; readonly name: string; readonly friendId: string | null };

export function FriendsPage(props: FriendsPageProps) {
  const { t, effectiveLanguage } = useLocalization();
  const copy = useFriendsFlowCopy();
  const locale = localeForDisplayLanguage(effectiveLanguage);
  const { controller, windowEndDay } = props;
  const flow = controller.addFlow;
  const sentFeedback = props.sentFeedback ?? "page";
  const [period, setPeriod] = useState<FriendsPeriod>("week");
  const days = friendWeekDays(windowEndDay);
  const range = formatLocalizedDateRangeLabel(days[0] ?? windowEndDay, windowEndDay, effectiveLanguage);
  const todayLabel = new Intl.DateTimeFormat(locale, { month: "long", day: "numeric" }).format(new Date(windowEndDay + "T12:00:00"));
  const self = useMemo(() => ({
    id: "self",
    displayName: props.self.displayName,
    handle: controller.me ? "@" + controller.me.handle : null,
    avatarUrl: props.self.avatarUrl,
    days: props.self.days,
    isSelf: true,
    updatedAt: null,
  }), [controller.me, props.self]);
  const standings = useMemo(
    () => rankFriends(self, controller.friends, windowEndDay, locale, period),
    [controller.friends, locale, period, self, windowEndDay],
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"add" | "invite" | null>(null);
  const [removeTarget, setRemoveTarget] = useState<FriendStanding | null>(null);
  const [notice, setNoticeState] = useState<PageNotice | null>(null);
  const noticeCount = useRef(0);
  const setNotice = (text: string, look: PageNoticeLook = {}) => {
    noticeCount.current += 1;
    setNoticeState({ id: noticeCount.current, text, tone: "ok", icon: "check", ...look });
  };
  /** The target of a request just sent ("@minji.k" or the email); its row lights up for a moment. */
  const [freshSent, setFreshSent] = useState<string | null>(null);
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
    // The app notice keeps its own five seconds, paused under the pointer.
    if (!notice || sentFeedback === "notice") return;
    const timer = window.setTimeout(() => setNoticeState(null), 5000);
    return () => window.clearTimeout(timer);
  }, [notice, sentFeedback]);

  useEffect(() => {
    if (!freshSent) return;
    const timer = window.setTimeout(() => setFreshSent(null), 6000);
    return () => window.clearTimeout(timer);
  }, [freshSent]);

  const changePreference = async (entry: FriendStanding, change: "hide" | "mute") => {
    const next = change === "hide" ? !entry.hidesMyFocus : !entry.mutesNews;
    const ok = await controller.setPreferences(entry.id, change === "hide" ? { hideMyFocus: next } : { muteNews: next });
    const key = !ok ? "friends.notice.preferenceFailed"
      : change === "hide" ? (next ? "friends.notice.hidden" : "friends.notice.shown")
        : next ? "friends.notice.muted" : "friends.notice.unmuted";
    setNotice(t(key, { name: entry.displayName }), !ok ? { tone: "warn", icon: "warn" } : change === "hide" && next ? { icon: "hidden" } : {});
  };

  const finishAdd = (outcome: AddFriendOutcome) => {
    setDialog(null);
    if (outcome.kind === "added") {
      setNotice(t("friends.dialog.added", { name: outcome.name }));
      if (outcome.friendId) setSelectedId(outcome.friendId);
      return;
    }
    if (sentFeedback === "row") {
      setFreshSent(outcome.target);
      return;
    }
    setNotice(t("friends.dialog.requestedTo", { target: outcome.target }), {
      title: copy("sent.noticeTitle"),
      detail: copy("sent.noticeDetail", { target: outcome.target }),
      icon: "mail",
    });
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
            {hasFriends && flow === "c" ? (
              <>
                <button type="button" className="app-btn app-btn--secondary app-btn--header-action fr-add" onClick={() => setDialog("add")}>
                  <UserPlusIcon />
                  {t("friends.invite.addById")}
                </button>
                <button type="button" className="app-btn app-btn--primary app-btn--header-action fr-add" onClick={() => setDialog("invite")}>
                  <LinkIcon />
                  {copy("c.headerInvite")}
                </button>
              </>
            ) : hasFriends ? (
              <button type="button" className="app-btn app-btn--primary app-btn--header-action fr-add" onClick={() => setDialog("add")}>
                <UserPlusIcon />
                {t("friends.add")}
              </button>
            ) : null}
          </div>
        ) : null}
      </header>

      {notice && sentFeedback !== "notice" ? <p className="fr-notice" role="status">{notice.text}</p> : null}
      {notice && sentFeedback === "notice" ? <FriendsNoticeCard key={notice.id} notice={notice} onDismiss={() => setNoticeState(null)} /> : null}
      {freshSent ? <p className="sr-only" role="status">{t("friends.dialog.requestedTo", { target: freshSent })}</p> : null}

      {ready && controller.pendingLink ? (
        <PendingLinkCard
          link={controller.pendingLink}
          onAccept={async () => {
            const result = await controller.acceptPendingLink();
            if (result.kind !== "done" || result.status !== "added") return false;
            setNotice(t("friends.dialog.added", { name: result.displayName ?? "" }));
            if (result.friendId) setSelectedId(result.friendId);
            return true;
          }}
          onDismiss={controller.dismissPendingLink}
        />
      ) : null}

      {ready ? incoming.map((request) => (
        <RequestCard
          key={request.id}
          request={request}
          flow={flow}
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
          title={suggestion.via === "link" ? copy("c.suggestTitle", { name: suggestion.displayName }) : t("friends.suggestion.title", { name: suggestion.displayName })}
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
                  <PendingRow
                    key={request.id}
                    request={request}
                    fresh={freshSent !== null && pendingRowLabel(request) === freshSent}
                    onCancel={() => controller.cancelRequest(request.id)}
                  />
                ))}
                <InviteRow flow={flow} durationDays={props.invite.durationDays} showGift={props.invite.state !== "unavailable"} onInvite={() => setDialog("invite")} />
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
              <EmptyCard flow={flow} durationDays={props.invite.durationDays} onInvite={() => setDialog("invite")} onAddById={() => setDialog("add")} />
            )}
          </div>
        </div>
      ) : null}

      <ModalPresence>
        {dialog === "add" ? (
          <AddFriendDialog
            flow={flow}
            keepOpen={sentFeedback === "dialog"}
            onAdd={controller.addFriend}
            onDone={finishAdd}
            onInvite={() => setDialog("invite")}
            onClose={() => setDialog(null)}
          />
        ) : null}
      </ModalPresence>
      <ModalPresence>
        {dialog === "invite" && flow === "c" ? (
          <FriendLinkDialog
            link={controller.friendLink}
            durationDays={props.invite.durationDays}
            showGift={props.invite.state !== "unavailable"}
            onRegenerate={controller.regenerateFriendLink}
            onAddById={() => setDialog("add")}
            onClose={() => setDialog(null)}
          />
        ) : dialog === "invite" ? (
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
    entry.isSelf && entry.handle ? entry.handle : null,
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
        <RowMenu name={entry.displayName} idLabel={entry.handle ? "@" + entry.handle : null} hidden={entry.hidesMyFocus === true} muted={entry.mutesNews === true} onHide={onHide} onMute={onMute} onRemove={onRemove} />
      )}
    </li>
  );
}

/**
 * A request the person sent, named by what they typed (the ID or the email)
 * until it is accepted; a request from an invite code keeps the owner's name.
 */
function FriendsNoticeCard({ notice, onDismiss }: { readonly notice: PageNotice; readonly onDismiss: () => void }) {
  const { t } = useLocalization();
  const floating = useFloatingNotice(onDismiss);
  return (
    <NoticeCard
      tone={notice.tone}
      icon={notice.icon}
      title={notice.title ?? notice.text}
      ariaLabel={notice.text}
      detail={notice.detail}
      floating={floating}
      timerLabel={t("settings.deleteHistory.noticeTimer")}
    />
  );
}

/** A sent request reads as what was typed: the ID or the email. */
function pendingRowLabel(request: FriendRequest): string {
  if (request.source === "email") return request.displayName;
  return request.handle && request.source === "handle" ? "@" + request.handle : request.displayName;
}

function PendingRow({ request, fresh, onCancel }: { readonly request: FriendRequest; readonly fresh: boolean; readonly onCancel: () => Promise<boolean> }) {
  const { t } = useLocalization();
  const copy = useFriendsFlowCopy();
  const rowRef = useRef<HTMLLIElement>(null);
  const [busy, setBusy] = useState(false);
  const byEmail = request.source === "email";
  const label = pendingRowLabel(request);
  const idNote = !byEmail && request.source !== "handle" && request.handle ? "@" + request.handle + " · " : "";
  useEffect(() => {
    if (fresh) rowRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [fresh]);
  return (
    <li ref={rowRef} className={"fr-row is-pending" + (fresh ? " is-fresh" : "")}>
      <div className="fr-row__main">
        <span className="fr-row__rank" />
        <span className="fr-row__who">
          {byEmail ? <span className="fr-avatar fr-avatar--add" aria-hidden="true"><MailIcon /></span> : <Avatar name={request.handle ?? request.displayName} src={request.avatarUrl} />}
          <span className="fr-row__name">
            <strong>{label}</strong>
            <small>{idNote + (fresh ? copy("sent.justNow") : t("friends.pending.sent"))}</small>
          </span>
        </span>
        <span className="fr-row__pending-action">
          <button
            type="button"
            className="fr-linkbtn"
            disabled={busy}
            aria-label={t("friends.pending.cancelAria", { name: label })}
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

function InviteRow({ flow, durationDays, showGift, onInvite }: { readonly flow: FriendsAddFlow; readonly durationDays: number; readonly showGift: boolean; readonly onInvite: () => void }) {
  const { t } = useLocalization();
  const copy = useFriendsFlowCopy();
  const title = flow === "c" ? copy("c.row") : t("friends.invite.row");
  const body = flow === "c" ? copy("c.rowBody", { days: durationDays })
    : showGift ? t("friends.invite.rowBody", { days: durationDays }) : t("friends.invite.rowBodyNoGift");
  return (
    <li className="fr-row is-invite">
      <button type="button" className="fr-row__main" onClick={onInvite}>
        <span className="fr-row__rank" />
        <span className="fr-row__who">
          <span className="fr-avatar fr-avatar--add" aria-hidden="true">{flow === "c" ? <LinkIcon /> : <PlusIcon />}</span>
          <span className="fr-row__name">
            <strong>{title}</strong>
            <small>{body}</small>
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

function RowMenu({ name, idLabel, hidden, muted, onHide, onMute, onRemove }: {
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

function EmptyCard({ flow, durationDays, onInvite, onAddById }: { readonly flow: FriendsAddFlow; readonly durationDays: number; readonly onInvite: () => void; readonly onAddById: () => void }) {
  const { t } = useLocalization();
  const copy = useFriendsFlowCopy();
  const body = flow === "c" ? copy("c.emptyBody", { days: durationDays }) : t("friends.empty.body", { days: durationDays });
  const linkLabel = flow === "c" ? copy("c.emptyPrimary") : t("friends.invite.row");
  return (
    <section className="fr-card fr-empty">
      <span className="fr-empty__icon" aria-hidden="true"><UserPlusIcon /></span>
      <strong>{t("friends.empty.title")}</strong>
      <p>{body}</p>
      <div className="fr-empty__actions">
        <button type="button" className="app-btn app-btn--primary" onClick={onInvite}>{linkLabel}</button>
        <button type="button" className="app-btn app-btn--secondary" onClick={onAddById}>{t("friends.invite.addById")}</button>
      </div>
    </section>
  );
}

function RequestCard({ request, flow, onRespond }: { readonly request: FriendRequest; readonly flow: FriendsAddFlow; readonly onRespond: (accept: boolean) => Promise<boolean> }) {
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
  const idLabel = request.handle ? "@" + request.handle : null;
  const source = sourceLine(t, copy, flow, request.source);
  const meta = [idLabel, source].filter(Boolean).join(" · ");
  const unfamiliar = flow === "b" && request.mutualFriends !== null && request.mutualFriends !== undefined && request.mutualFriends.length === 0;
  return (
    <section className={"fr-card fr-suggest" + (unfamiliar ? " is-unfamiliar" : "")} aria-label={t("friends.request.title", { name: request.displayName })}>
      <Avatar name={request.displayName} src={request.avatarUrl} size={40} />
      <div className="fr-suggest__text">
        <strong>{t("friends.request.title", { name: request.displayName })}</strong>
        {meta ? <span className="fr-handle">{meta}</span> : null}
        {flow === "b" && request.mutualFriends ? <MutualLine names={request.mutualFriends} /> : null}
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

function SuggestionCard({ title, name, avatarUrl, onAccept, onDismiss }: { readonly title: string; readonly name: string; readonly avatarUrl: string | null; readonly onAccept: () => Promise<boolean>; readonly onDismiss: () => Promise<boolean> }) {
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
    <section className="fr-card fr-suggest" aria-label={title}>
      <Avatar name={name} src={avatarUrl} size={40} />
      <div className="fr-suggest__text">
        <strong>{title}</strong>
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

function AddFriendDialog({ flow, keepOpen, onAdd, onDone, onInvite, onClose }: {
  readonly flow: FriendsAddFlow;
  /** Stay open after a request is sent, with the line under the field, so the next one can follow. */
  readonly keepOpen: boolean;
  readonly onAdd: FriendsController["addFriend"];
  readonly onDone: (outcome: AddFriendOutcome) => void;
  readonly onInvite: () => void;
  readonly onClose: () => void;
}) {
  const { t } = useLocalization();
  const copy = useFriendsFlowCopy();
  const panelRef = useRef<HTMLElement>(null);
  const [value, setValue] = useState("");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const inputId = useId();
  useModalDismiss(onClose, { disabled: adding });
  const overlayDismiss = useOverlayDismiss(onClose, { disabled: adding });
  useAnchoredDialog(panelRef);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (adding) return;
    setAdding(true);
    setError(null);
    setSent(null);
    const result = await onAdd(value);
    setAdding(false);
    if (result.kind === "invalid") return setError(t("friends.dialog.invalidTarget"));
    if (result.kind === "failed") return setError(t("friends.dialog.failed"));
    // A sent request names what was typed; the name comes with the friendship.
    const target = friendTargetLabel(result.target);
    switch (result.status) {
      case "requested":
        if (keepOpen) {
          setValue("");
          setSent(t("friends.dialog.requestedTo", { target }));
          return;
        }
        onDone({ kind: "requested", target });
        return;
      case "added":
        onDone({ kind: "added", name: result.displayName ?? target, friendId: result.friendId });
        return;
      case "already_requested":
        return setError(t("friends.dialog.alreadyRequestedTo", { target }));
      case "already_friends":
        return setError(t("friends.dialog.already", { name: result.displayName ?? target }));
      case "own_handle":
        return setError(t("friends.dialog.ownId"));
      case "own_email":
        return setError(t("friends.dialog.ownEmail"));
      case "rate_limited":
        return setError(t("friends.dialog.rateLimited"));
      case "not_found":
        return setError(t("friends.dialog.notFound", { handle: result.target.kind === "handle" ? result.target.handle : target }));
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
        data-flow={flow}
      >
        <div className="fr-dialog__head">
          <h2 id="fr-add-title">{t("friends.dialog.title")}</h2>
          <button type="button" className="fr-iconbtn" aria-label={t("friends.dialog.close")} onClick={onClose}><CloseIcon /></button>
        </div>
        <form className="fr-dialog__block" onSubmit={(event) => void submit(event)}>
          <label className="fr-label" htmlFor={inputId}>{t("friends.dialog.targetLabel")}</label>
          <div className="fr-linkrow">
            <input
              id={inputId}
              className="fr-field fr-field--input"
              data-fr-friend-id
              value={value}
              placeholder={t("friends.dialog.targetPlaceholder")}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={error ? true : undefined}
              aria-describedby={inputId + (error ? "-error" : sent ? "-sent" : "-hint")}
              onChange={(event) => { setValue(event.currentTarget.value); setError(null); }}
            />
            <button type="submit" className="app-btn app-btn--primary" disabled={adding || value.trim() === ""} aria-busy={adding}>
              <ActionLabel busy={adding} busyLabel={t("friends.dialog.adding")}>{t("friends.dialog.codeSubmit")}</ActionLabel>
            </button>
          </div>
          {error
            ? <p id={inputId + "-error"} className="fr-error" role="alert">{error}</p>
            : sent
              ? <p id={inputId + "-sent"} className="fr-sent" role="status"><CheckIcon />{sent}</p>
              : <p id={inputId + "-hint"} className="fr-hint">{t("friends.dialog.targetHint")}</p>}
        </form>
        <p className="fr-dialog__switch">
          <span>{flow === "c" ? copy("c.addSwitch") : t("friends.dialog.inviteInstead")}</span>
          <button type="button" className="fr-linkbtn fr-linkbtn--accent" onClick={onInvite}>
            {flow === "c" ? <LinkIcon /> : <GiftIcon />}{flow === "c" ? copy("c.emptyPrimary") : t("friends.dialog.inviteInsteadAction")}
          </button>
        </p>
      </section>
    </div>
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
  const [copyState, setCopy] = useState<"idle" | "copied" | "failed">("idle");
  const [creating, setCreating] = useState<"idle" | "creating" | "failed">("idle");
  useModalDismiss(onClose);
  const overlayDismiss = useOverlayDismiss(onClose);
  useAnchoredDialog(panelRef);

  const copyLink = () => {
    if (!invite.url || !navigator.clipboard) return setCopy("failed");
    navigator.clipboard.writeText(invite.url).then(() => setCopy("copied"), () => setCopy("failed"));
  };
  const existing = me ? t("friends.invite.pointExisting", { handle: me.handle }) : t("friends.invite.pointExistingNoId");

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
              <button type="button" className="app-btn app-btn--primary" data-fr-copy onClick={copyLink}><CopyIcon />{copyState === "copied" ? t("friends.dialog.copied") : t("friends.dialog.copy")}</button>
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
          {copyState === "failed" ? <p className="fr-error" role="alert">{t("friends.dialog.createFailed")}</p> : null}
        </div>
        <ul className="fr-points">
          {invite.state !== "unavailable" ? <li><GiftIcon /><span><Bold text={t("friends.dialog.pointGift", { days: invite.durationDays })} /></span></li> : null}
          <li><LinkIcon /><span><Bold text={t("friends.dialog.pointLink")} /></span></li>
          <li><UserPlusIcon /><span><Bold text={existing} /></span></li>
          <li><EyeIcon /><span><Bold text={t("friends.dialog.pointPrivacy")} /></span></li>
        </ul>
        <p className="fr-dialog__switch">
          <button type="button" className="fr-linkbtn fr-linkbtn--accent" data-fr-add-by-id onClick={onAddById}><UserPlusIcon />{t("friends.invite.addById")}</button>
        </p>
      </section>
    </div>
  );
}

/** C: one friend link for someone new and someone already on Drifty. */
function FriendLinkDialog({ link, durationDays, showGift, onRegenerate, onAddById, onClose }: {
  readonly link: FriendsController["friendLink"];
  readonly durationDays: number;
  readonly showGift: boolean;
  readonly onRegenerate: FriendsController["regenerateFriendLink"];
  readonly onAddById: () => void;
  readonly onClose: () => void;
}) {
  const { t } = useLocalization();
  const copy = useFriendsFlowCopy();
  const panelRef = useRef<HTMLElement>(null);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const [regenerate, setRegenerate] = useState<"idle" | "busy" | "done" | "failed">("idle");
  useModalDismiss(onClose);
  const overlayDismiss = useOverlayDismiss(onClose);
  useAnchoredDialog(panelRef);
  const copyLink = () => {
    if (!link || !navigator.clipboard) return setCopyState("failed");
    navigator.clipboard.writeText(link.url).then(() => setCopyState("copied"), () => setCopyState("failed"));
  };
  return (
    <div className="auth-modal__overlay" {...overlayDismiss}>
      <section
        ref={panelRef}
        className="auth-modal modal-shell fr-dialog fr-invite fr-friendlink"
        data-modal-variant="compact"
        role="dialog"
        aria-modal="true"
        aria-labelledby="fr-link-title"
        data-modal-initial-selector="[data-fr-copy]"
      >
        <div className="fr-dialog__head">
          <h2 id="fr-link-title">{t("friends.invite.title")}</h2>
          <button type="button" className="fr-iconbtn" aria-label={t("friends.dialog.close")} onClick={onClose}><CloseIcon /></button>
        </div>
        <div className="fr-dialog__block">
          <span className="fr-label">{copy("c.invite.linkLabel")}</span>
          {link ? (
            <div className="fr-linkrow">
              <input className="fr-field" readOnly value={link.url} aria-label={copy("c.invite.linkLabel")} onFocus={(event) => event.currentTarget.select()} />
              <button type="button" className="app-btn app-btn--primary" data-fr-copy onClick={copyLink}><CopyIcon />{copyState === "copied" ? t("friends.dialog.copied") : t("friends.dialog.copy")}</button>
            </div>
          ) : <p className="fr-soft">{t("friends.dialog.noLink")}</p>}
          {copyState === "failed" ? <p className="fr-error" role="alert">{t("friends.dialog.createFailed")}</p> : null}
        </div>
        <ul className="fr-points">
          <li><GiftIcon /><span><Bold text={showGift ? copy("c.invite.pointNew", { days: durationDays }) : copy("c.invite.pointNewNoGift")} /></span></li>
          <li><UserPlusIcon /><span><Bold text={copy("c.invite.pointExisting")} /></span></li>
          <li><EyeIcon /><span><Bold text={t("friends.dialog.pointPrivacy")} /></span></li>
        </ul>
        <div className="fr-regen">
          <button
            type="button"
            className="fr-linkbtn fr-regen__btn"
            disabled={regenerate === "busy" || !link}
            onClick={() => {
              setRegenerate("busy");
              setCopyState("idle");
              void onRegenerate().then((ok) => setRegenerate(ok ? "done" : "failed"));
            }}
          >
            <RefreshIcon />{copy("c.invite.regenerate")}
          </button>
          <small className={regenerate === "failed" ? "fr-error" : "fr-hint"} role={regenerate === "done" ? "status" : undefined}>
            {regenerate === "done" ? copy("c.invite.regenerated") : regenerate === "failed" ? t("friends.dialog.createFailed") : copy("c.invite.regenerateHint")}
          </small>
        </div>
        <p className="fr-dialog__switch">
          <span>{copy("c.invite.byId")}</span>
          <button type="button" className="fr-linkbtn fr-linkbtn--accent" onClick={onAddById}><UserPlusIcon />{t("friends.invite.addById")}</button>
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

