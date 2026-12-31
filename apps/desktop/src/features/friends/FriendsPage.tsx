import { Fragment, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ActionLabel } from "../../components/ActionLabel";
import { DayWeekToggle } from "../../components/DayWeekToggle";
import { KeyHint } from "../../components/KeyHint";
import { ModalPresence } from "../../components/ModalPresence";
import type { NoticeIconName, NoticeTone } from "../../components/NoticeCard";
import { NoticeCard } from "../../components/NoticeCard";
import { useFloatingNotice } from "../../components/useFloatingNotice";
import { formatLocalizedDateRangeLabel, localeForDisplayLanguage } from "../../lib/formatting";
import { useAnchoredDialog } from "../../lib/useAnchoredDialog";
import { useModalDismiss } from "../../lib/useModalDismiss";
import { useOverlayDismiss } from "../../lib/useOverlayDismiss";
import { useLocalization } from "../localization/LocalizationContext";
import { PendingLinkCard } from "./FriendsAddFlowParts";
import { FriendsList } from "./FriendsList";
import { Avatar, pendingRowLabel } from "./FriendsShared";
import type { FriendsAddFlow } from "./friendsAddFlow";
import { useFriendsFlowCopy } from "./friendsAddFlowCopy";
import {
  CheckIcon,
  CloseIcon,
  CopyIcon,
  EyeIcon,
  GiftIcon,
  LinkIcon,
  RefreshIcon,
  UserPlusIcon,
} from "./friendsIcons";
import type { FriendReaction, FriendsPeriod, FriendStanding, FriendWeekDay } from "./friendsModel";
import {
  friendWeekDays,
  friendTargetLabel,
  rankFriends,
} from "./friendsModel";
import type { FriendHandle, FriendRequest } from "./friendsService";
import type { FriendsController } from "./useFriendsController";
import { PageTabs } from "../../components/PageTabs";
import "../../styles/page-tabs.css";
import "./friends.css";
import "./friendsAddLab.css";

/** Review only: ?addLab=1..4 are the options, "now" is main, "first" is PR #305. Any value opens the dialog. */
const ADD_LAB = typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("addLab") ?? "";

export type FriendsInviteLink = {
  /** The personal invite link, once created. */
  readonly url: string | null;
  readonly durationDays: number;
  /** uncreated: the account can make one; unavailable: invites are closed or unknown. */
  readonly state: "ready" | "uncreated" | "unavailable";
  readonly onCreate: (() => Promise<boolean>) | null;
};

export type FriendsPageProps = {
  readonly controller: FriendsController;
  readonly self: { readonly displayName: string; readonly avatarUrl: string | null; readonly days: readonly FriendWeekDay[] };
  readonly windowEndDay: string;
  readonly invite: FriendsInviteLink;
  readonly onSignIn: () => void;
};

/**
 * A short notice in the app's bottom-right stack, like a sent team invite
 * (owner decision 2026-12-11). The text is its accessible name.
 */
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
  const [dialog, setDialog] = useState<"add" | "invite" | null>(ADD_LAB ? "add" : null);
  const [removeTarget, setRemoveTarget] = useState<FriendStanding | null>(null);
  const [notice, setNoticeState] = useState<PageNotice | null>(null);
  const noticeCount = useRef(0);
  const setNotice = (text: string, look: PageNoticeLook = {}) => {
    noticeCount.current += 1;
    setNoticeState({ id: noticeCount.current, text, tone: "ok", icon: "check", ...look });
  };
  const friendIds = standings.filter((entry) => !entry.isSelf).map((entry) => entry.id);
  const selfStanding = standings.find((entry) => entry.isSelf) ?? null;
  const ready = controller.status === "ready";
  const hasFriends = friendIds.length > 0;
  const incoming = controller.requests.filter((request) => request.direction === "incoming");
  const outgoing = controller.requests.filter((request) => request.direction === "outgoing");
  const respond = (request: FriendRequest) => async (accept: boolean) => {
    const result = await controller.respondRequest(request.id, accept);
    if (result.kind !== "done") return false;
    if (result.status === "added") {
      setNotice(t("friends.dialog.added", { name: result.displayName ?? request.displayName }));
    }
    return true;
  };

  const toggleHidden = async (entry: FriendStanding) => {
    const hidden = !entry.hidesMyFocus;
    const ok = await controller.setHidesMyFocus(entry.id, hidden);
    const key = !ok ? "friends.notice.preferenceFailed" : hidden ? "friends.notice.hidden" : "friends.notice.shown";
    setNotice(t(key, { name: entry.displayName }), !ok ? { tone: "warn", icon: "warn" } : hidden ? { icon: "hidden" } : {});
  };

  const cheer = async (entry: FriendStanding, reaction: FriendReaction | null) => {
    if (!await controller.cheer(entry.id, reaction)) setNotice(t("friends.notice.cheerFailed", { name: entry.displayName }), { tone: "warn", icon: "warn" });
  };

  const finishAdd = (outcome: AddFriendOutcome) => {
    setDialog(null);
    if (outcome.kind === "added") {
      setNotice(t("friends.dialog.added", { name: outcome.name }));
      return;
    }
    setNotice(t("friends.dialog.requestedTo", { target: outcome.target }), {
      title: t("friends.sent.title"),
      detail: t("friends.sent.detail", { target: outcome.target }),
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
                <button type="button" className="app-btn app-btn--secondary app-btn--header-action fr-add" onClick={() => setDialog("invite")}>
                  <LinkIcon />
                  {copy("c.headerInvite")}
                </button>
              </>
            ) : hasFriends ? (
              <button type="button" className="app-btn app-btn--secondary app-btn--header-action fr-add" onClick={() => setDialog("add")}>
                <UserPlusIcon />
                {t("friends.add")}
              </button>
            ) : null}
          </div>
        ) : null}
      </header>

      {notice ? <FriendsNoticeCard key={notice.id} notice={notice} onDismiss={() => setNoticeState(null)} /> : null}

      {ready && controller.pendingLink ? (
        <PendingLinkCard
          link={controller.pendingLink}
          onAccept={async () => {
            const result = await controller.acceptPendingLink();
            if (result.kind !== "done" || result.status !== "added") return false;
            setNotice(t("friends.dialog.added", { name: result.displayName ?? "" }));
            return true;
          }}
          onDismiss={controller.dismissPendingLink}
        />
      ) : null}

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
              return true;
            }
            return result.kind === "done";
          }}
          onDismiss={() => controller.dismissSuggestion(suggestion.id)}
        />
      )) : null}

      <StatusBody status={controller.status} onRetry={controller.reload} onSignIn={props.onSignIn} />

      {ready && selfStanding ? (
        <FriendsList
          period={period}
          standings={standings}
          requests={incoming}
          inviteBody={flow === "c" ? copy("c.rowBody", { days: props.invite.durationDays })
            : props.invite.state === "unavailable" ? t("friends.invite.rowBodyNoGift") : t("friends.invite.rowBody", { days: props.invite.durationDays })}
          onRespond={respond}
          cheers={controller.cheers}
          onCheer={(entry, reaction) => void cheer(entry, reaction)}
          onInvite={() => setDialog("invite")}
          onAdd={() => setDialog("add")}
          onHide={(entry) => void toggleHidden(entry)}
          onRemove={setRemoveTarget}
        />
      ) : null}

      <ModalPresence>
        {dialog === "add" ? (
          <AddFriendDialog
            flow={flow}
            me={ADD_LAB === "now" ? null : controller.me}
            self={props.self}
            inviteUrl={props.invite.url}
            sent={outgoing}
            onCancelSent={controller.cancelRequest}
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
          <button type="button" className="app-btn app-btn--secondary app-btn--compact fr-pill" disabled={busy !== null} aria-busy={busy === "accept"} onClick={() => void run("accept")}>{t("friends.suggestion.accept")}</button>
          <button type="button" className="app-btn app-btn--quiet app-btn--compact fr-pill" disabled={busy !== null} onClick={() => void run("dismiss")}>{t("friends.suggestion.dismiss")}</button>
        </div>
      </div>
    </section>
  );
}

function Bold({ text }: { readonly text: string }): ReactNode {
  const parts = text.split("**");
  return <>{parts.map((part, index) => (index % 2 === 1 ? <strong key={index}>{part}</strong> : <Fragment key={index}>{part}</Fragment>))}</>;
}

function AddFriendDialog({ flow, me, self, inviteUrl, sent, onCancelSent, onAdd, onDone, onInvite, onClose }: {
  readonly flow: FriendsAddFlow;
  readonly me: FriendHandle | null;
  readonly self: { readonly displayName: string; readonly avatarUrl: string | null };
  readonly inviteUrl: string | null;
  /** Requests the person sent and can still cancel; the earlier page lists them itself. */
  readonly sent: readonly FriendRequest[] | null;
  readonly onCancelSent: (id: string) => Promise<boolean>;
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
  const inputId = useId();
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
    if (result.kind === "invalid") return setError(t("friends.dialog.invalidTarget"));
    if (result.kind === "failed") return setError(t("friends.dialog.failed"));
    // A sent request names what was typed; the name comes with the friendship.
    const target = friendTargetLabel(result.target);
    switch (result.status) {
      case "requested":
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

  const { effectiveLanguage } = useLocalization();
  const ko = effectiveLanguage === "ko";
  const [labTab, setLabTab] = useState<"add" | "mine">("add");
  if (["1", "2", "3", "4"].includes(ADD_LAB)) {
    const id = me?.acceptsRequests ? "@" + me.handle : null;
    const input = (
      <input
        id={inputId}
        className={ADD_LAB === "4" ? undefined : "fr-field fr-field--input"}
        data-fr-friend-id
        value={value}
        aria-label={ADD_LAB === "4" ? t("friends.dialog.targetLabel") : undefined}
        placeholder={ADD_LAB === "4" ? t("friends.dialog.targetLabel") : t("friends.dialog.targetPlaceholder")}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? inputId + "-error" : undefined}
        onChange={(event) => { setValue(event.currentTarget.value); setError(null); }}
      />
    );
    const send = (
      <button type="submit" className={"app-btn app-btn--primary" + (ADD_LAB === "4" ? " app-btn--compact" : "")} disabled={adding || value.trim() === ""} aria-busy={adding}>
        <ActionLabel busy={adding} busyLabel={t("friends.dialog.adding")}>{t("friends.dialog.codeSubmit")}</ActionLabel>
      </button>
    );
    const problem = error ? <p id={inputId + "-error"} className="fr-error" role="alert">{error}</p> : null;
    const label = <label className="fr-label" htmlFor={inputId}>{t("friends.dialog.targetLabel")}</label>;
    const form = (
      <form className="fr-dialog__block" onSubmit={(event) => void submit(event)}>
        {label}
        <div className="fr-linkrow">{input}{send}</div>
        {problem}
      </form>
    );
    const requests = sent && sent.length > 0 ? <SentRequests sent={sent} onCancel={onCancelSent} /> : null;
    const foot = (
      <p className="frx-foot">
        <span>{t("friends.dialog.inviteInstead")}</span>
        <button type="button" className="fr-linkbtn fr-linkbtn--accent" onClick={onInvite}><GiftIcon />{t("friends.dialog.inviteInsteadAction")}</button>
      </p>
    );
    const title = <h2 id="fr-add-title">{t("friends.dialog.title")}</h2>;
    const body = ADD_LAB === "1" ? (
      <>
        {id ? (
          <div className="frx-card">
            <Avatar name={self.displayName} src={self.avatarUrl} size={32} />
            <span className="frx-card__text"><small>{t("friends.dialog.myId")}</small><b className="frx-id" title={id}>{id}</b></span>
            <LabCopy text={id} label={t("friends.dialog.copyMyId")} className="app-btn app-btn--secondary app-btn--compact" />
          </div>
        ) : null}
        {form}{requests}{foot}
      </>
    ) : ADD_LAB === "2" ? (
      <>
        <div className="frx-pair">
          <form onSubmit={(event) => void submit(event)}>{label}{input}{send}{problem}</form>
          {requests ? <div className="frx-wide">{requests}</div> : null}
          {id ? (
            <>
              <span className="fr-label frx-second">{t("friends.dialog.myId")}</span>
              <span className="frx-static"><b className="frx-id" title={id}>{id}</b></span>
              <LabCopy text={id} label={t("friends.dialog.copyMyId")} className="app-btn app-btn--secondary" />
            </>
          ) : null}
        </div>
        {foot}
      </>
    ) : ADD_LAB === "3" ? (
      <>
        <div className="frx-tabs">
          <PageTabs
            tabs={[{ id: "add" as const, label: ko ? "친구 추가하기" : "Add a friend" }, { id: "mine" as const, label: ko ? "내 아이디 알려주기" : "Share your ID" }]}
            activeTab={labTab}
            onChange={setLabTab}
            ariaLabel={t("friends.dialog.title")}
            idPrefix="fr-add"
          />
        </div>
        <div className="frx-panels">
          <div className={labTab === "add" ? undefined : "is-hidden"} aria-hidden={labTab !== "add"}>{form}{requests}</div>
          <div className={labTab === "mine" ? undefined : "is-hidden"} aria-hidden={labTab !== "mine"}>
            {id ? <LabField label={t("friends.dialog.myId")} text={id} copyLabel={t("friends.dialog.copyMyId")} /> : null}
            {inviteUrl
              ? <LabField label={t("friends.dialog.linkLabel")} text={inviteUrl} copyLabel={t("friends.dialog.linkLabel")} />
              : foot}
          </div>
        </div>
      </>
    ) : (
      <>
        <form className="fr-dialog__block" onSubmit={(event) => void submit(event)}>
          <div className="frx-field">{input}{send}</div>
          {problem}
        </form>
        {requests}{foot}
      </>
    );
    return (
      <div className="auth-modal__overlay" {...overlayDismiss}>
        <section ref={panelRef} className="auth-modal modal-shell fr-dialog" data-modal-variant="compact" role="dialog" aria-modal="true" aria-labelledby="fr-add-title" data-modal-initial-selector="[data-fr-friend-id]" data-lab={ADD_LAB}>
          <div className="fr-dialog__head">
            {ADD_LAB === "4" ? (
              <div className="frx-title">
                {title}
                {id ? <div className="frx-line"><span>{t("friends.dialog.myId")}</span><LabCopy text={id} label={t("friends.dialog.copyMyId")} className="frx-idbtn" shown={id} /></div> : null}
              </div>
            ) : title}
            <button type="button" className="fr-iconbtn" aria-label={t("friends.dialog.close")} onClick={onClose}><CloseIcon /></button>
          </div>
          {body}
        </section>
      </div>
    );
  }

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
              aria-describedby={inputId + (error ? "-error" : "-hint")}
              onChange={(event) => { setValue(event.currentTarget.value); setError(null); }}
            />
            <button type="submit" className="app-btn app-btn--primary" disabled={adding || value.trim() === ""} aria-busy={adding}>
              <ActionLabel busy={adding} busyLabel={t("friends.dialog.adding")}>{t("friends.dialog.codeSubmit")}</ActionLabel>
            </button>
          </div>
          {error
            ? <p id={inputId + "-error"} className="fr-error" role="alert">{error}</p>
            : <p id={inputId + "-hint"} className="fr-hint">{t("friends.dialog.targetHint")}</p>}
        </form>
        {sent && sent.length > 0 ? <SentRequests sent={sent} onCancel={onCancelSent} /> : null}
        <div className="fr-dialog__foot">
          {me?.acceptsRequests ? <MyId handle={me.handle} /> : null}
          <p className="fr-dialog__footrow">
            <span>{flow === "c" ? copy("c.addSwitch") : t("friends.dialog.inviteInstead")}</span>
            <button type="button" className="fr-linkbtn fr-linkbtn--accent" onClick={onInvite}>
              {flow === "c" ? <LinkIcon /> : <GiftIcon />}{flow === "c" ? copy("c.emptyPrimary") : t("friends.dialog.inviteInsteadAction")}
            </button>
          </p>
        </div>
      </section>
    </div>
  );
}

/**
 * The person's own ID, to hand to a friend instead of asking for theirs. Left
 * out while they take no requests by ID, when it would find no one.
 */
function MyId({ handle }: { readonly handle: string }) {
  const { t } = useLocalization();
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const copyId = () => {
    if (!navigator.clipboard) return setCopyState("failed");
    navigator.clipboard.writeText("@" + handle).then(() => setCopyState("copied"), () => setCopyState("failed"));
  };
  return (
    <div className="fr-dialog__footrow">
      <span className="fr-myid">{t("friends.dialog.myId")}<b title={"@" + handle}>@{handle}</b></span>
      <button type="button" className="fr-linkbtn fr-linkbtn--accent" aria-label={t("friends.dialog.copyMyId")} onClick={copyId}>
        <CopyIcon />{copyState === "copied" ? t("friends.dialog.copied") : t("friends.dialog.copy")}
      </button>
      {copyState === "failed" ? <span className="fr-error" role="alert">{t("profile.embeds.copyError")}</span> : null}
    </div>
  );
}

function LabCopy({ text, label, className, shown }: { readonly text: string; readonly label: string; readonly className: string; readonly shown?: string }) {
  const { t } = useLocalization();
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={className + " frx-copy"}
      aria-label={copied ? t("friends.dialog.copied") : label}
      title={shown ? label : undefined}
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 2000); }, () => undefined);
      }}
    >
      {shown ? <b className="frx-id">{shown}</b> : null}
      {copied ? <CheckIcon /> : <CopyIcon />}{copied ? t("friends.dialog.copied") : shown ? null : t("friends.dialog.copy")}
    </button>
  );
}

function LabField({ label, text, copyLabel }: { readonly label: string; readonly text: string; readonly copyLabel: string }) {
  return (
    <div className="fr-dialog__block">
      <span className="fr-label">{label}</span>
      <div className="fr-linkrow">
        <span className="frx-static" style={{ flex: 1 }}><b className="frx-id" title={text}>{text}</b></span>
        <LabCopy text={text} label={copyLabel} className="app-btn app-btn--secondary" />
      </div>
    </div>
  );
}

/** Requests the person sent and can still cancel, under the add field. */
function SentRequests({ sent, onCancel }: { readonly sent: readonly FriendRequest[]; readonly onCancel: (id: string) => Promise<boolean> }) {
  const { t } = useLocalization();
  const [busy, setBusy] = useState<string | null>(null);
  return (
    <div className="fr-dialog__block fr-sent">
      <span className="fr-label">{t("friends.dialog.sent")}</span>
      <ul className="fr-sentlist">
        {sent.map((request) => {
          const label = pendingRowLabel(request);
          return (
            <li key={request.id}>
              <span>{label}</span>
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

