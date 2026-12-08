import { Fragment, useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ActionLabel } from "../../components/ActionLabel";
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
import type { FriendGap, FriendStanding, FriendWeekDay } from "./friendsModel";
import { defaultComparisonFriendId, describeFriendGap, friendWeekDays, isFriendWeekStale, rankFriends } from "./friendsModel";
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

export type FriendsPageProps = {
  readonly controller: FriendsController;
  readonly self: { readonly displayName: string; readonly avatarUrl: string | null; readonly days: readonly FriendWeekDay[] };
  readonly windowEndDay: string;
  readonly usualWeekSeconds: number | null;
  readonly communityModel: CommunityFocusPercentileModel | null;
  readonly invite: FriendsInviteLink;
  readonly onSignIn: () => void;
};

type T = ReturnType<typeof useLocalization>["t"];

export function FriendsPage(props: FriendsPageProps) {
  const { t, effectiveLanguage } = useLocalization();
  const locale = localeForDisplayLanguage(effectiveLanguage);
  const { controller, windowEndDay } = props;
  const days = friendWeekDays(windowEndDay);
  const range = formatLocalizedDateRangeLabel(days[0] ?? windowEndDay, windowEndDay, effectiveLanguage);
  const self = useMemo(() => ({
    id: "self",
    displayName: props.self.displayName,
    avatarUrl: props.self.avatarUrl,
    days: props.self.days,
    isSelf: true,
    updatedAt: null,
  }), [props.self]);
  const standings = useMemo(
    () => rankFriends(self, controller.friends, windowEndDay, locale),
    [controller.friends, locale, self, windowEndDay],
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<FriendStanding | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const friendIds = standings.filter((entry) => !entry.isSelf).map((entry) => entry.id);
  const comparisonId = selectedId && friendIds.includes(selectedId) ? selectedId : defaultComparisonFriendId(standings);
  const comparison = standings.find((entry) => entry.id === comparisonId && !entry.isSelf) ?? null;
  const selfStanding = standings.find((entry) => entry.isSelf) ?? null;
  const ready = controller.status === "ready";
  const hasFriends = friendIds.length > 0;

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  return (
    <div className="page friends-page">
      <header className="pg-head fr-head">
        <div className="fr-head__lead">
          <h1>{t("friends.title")}</h1>
          <p>{t("friends.meta", { range })}</p>
        </div>
        {ready && hasFriends ? (
          <button type="button" className="app-btn app-btn--primary app-btn--header-action fr-add" onClick={() => setAddOpen(true)}>
            <UserPlusIcon />
            {t("friends.add")}
          </button>
        ) : null}
      </header>

      {notice ? <p className="fr-notice" role="status">{notice}</p> : null}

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

      <StatusBody status={controller.status} onRetry={controller.reload} onSignIn={props.onSignIn} />

      {ready ? (
        <div className={"fr-body" + (hasFriends ? "" : " fr-body--empty")}>
          <section className="fr-card fr-list" aria-labelledby="fr-list-title">
            <div className="fr-cardhead">
              <h2 id="fr-list-title" className="fr-label">{t("friends.listTitle")}</h2>
              {hasFriends ? <span className="fr-label">{t("friends.listDiff")}</span> : null}
            </div>
            <ol className="fr-rows">
              {standings.map((entry) => (
                <FriendRow
                  key={entry.id}
                  entry={entry}
                  scaleSeconds={maxDaySeconds(standings)}
                  selected={!entry.isSelf && entry.id === comparison?.id}
                  onSelect={() => setSelectedId(entry.id)}
                  onRemove={() => setRemoveTarget(entry)}
                />
              ))}
            </ol>
            <StandardLine
              selfSeconds={selfStanding?.totalSeconds ?? 0}
              usualWeekSeconds={props.usualWeekSeconds}
              communityModel={props.communityModel}
            />
            <p className="fr-privacy"><EyeIcon />{t("friends.privacy")}</p>
          </section>
          {hasFriends && selfStanding ? (
            comparison ? <ComparisonCard self={selfStanding} friend={comparison} /> : <p className="fr-card fr-soft">{t("friends.compare.pick")}</p>
          ) : (
            <EmptyCard durationDays={props.invite.durationDays} onAdd={() => setAddOpen(true)} />
          )}
        </div>
      ) : null}

      <ModalPresence>
        {addOpen ? (
          <AddFriendDialog
            invite={props.invite}
            onAdd={controller.addByCode}
            onAdded={(name, friendId) => {
              setAddOpen(false);
              setNotice(t("friends.dialog.added", { name }));
              if (friendId) setSelectedId(friendId);
            }}
            onClose={() => setAddOpen(false)}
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

function FriendRow({ entry, scaleSeconds, selected, onSelect, onRemove }: {
  readonly entry: FriendStanding;
  readonly scaleSeconds: number;
  readonly selected: boolean;
  readonly onSelect: () => void;
  readonly onRemove: () => void;
}) {
  const { t, effectiveLanguage } = useLocalization();
  const locale = localeForDisplayLanguage(effectiveLanguage);
  const name = entry.isSelf ? t("friends.youName", { name: entry.displayName }) : entry.displayName;
  const stale = isFriendWeekStale(entry.updatedAt);
  const cells = (
    <>
      <span className="fr-row__rank">{entry.rank}</span>
      <span className="fr-row__who">
        <Avatar name={entry.displayName} src={entry.avatarUrl} self={entry.isSelf} />
        <span className="fr-row__name">
          <strong>{name}</strong>
          {stale && entry.updatedAt ? <small>{t("friends.updated", { date: new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(new Date(entry.updatedAt)) })}</small> : null}
        </span>
      </span>
      <span className="fr-mini" aria-hidden="true">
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
      {entry.isSelf ? <span className="fr-row__menu-slot" /> : <RowMenu name={entry.displayName} onRemove={onRemove} />}
    </li>
  );
}

function formatSignedDuration(seconds: number, language: Parameters<typeof formatLocalizedDuration>[1]): string {
  if (Math.abs(seconds) < 60) return "±0";
  return (seconds > 0 ? "+" : "−") + formatLocalizedDuration(Math.abs(seconds), language);
}

function RowMenu({ name, onRemove }: { readonly name: string; readonly onRemove: () => void }) {
  const { t } = useLocalization();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useDismissOnOutsidePress(open, () => setOpen(false), [root]);
  return (
    <div className="fr-row__menu" ref={root}>
      <button type="button" className="fr-iconbtn" aria-label={t("friends.rowMenu", { name })} title={t("friends.rowMenu", { name })} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((value) => !value)}><DotsIcon /></button>
      {open ? (
        <div className="fr-menu" role="menu">
          <button type="button" role="menuitem" className="is-danger" onClick={() => { setOpen(false); onRemove(); }}>{t("friends.remove")}</button>
        </div>
      ) : null}
    </div>
  );
}

function StandardLine({ selfSeconds, usualWeekSeconds, communityModel }: { readonly selfSeconds: number; readonly usualWeekSeconds: number | null; readonly communityModel: CommunityFocusPercentileModel | null }) {
  const { t, effectiveLanguage } = useLocalization();
  const parts: string[] = [];
  if (usualWeekSeconds !== null && usualWeekSeconds > 0) {
    const difference = selfSeconds - usualWeekSeconds;
    parts.push(Math.abs(difference) < 60
      ? t("friends.standard.usual", { duration: formatLocalizedDuration(usualWeekSeconds, effectiveLanguage) })
      : t(difference > 0 ? "friends.standard.more" : "friends.standard.less", { duration: formatLocalizedDuration(Math.abs(difference), effectiveLanguage) }));
  }
  const estimate = selfSeconds > 0 ? estimateCommunityFocusPercentile(selfSeconds, communityModel) : null;
  if (estimate) parts.push(t("friends.standard.top", { percent: formatTopPercent(estimate.topPercent) }));
  if (parts.length === 0) return null;
  return <p className="fr-standard">{parts.map((part, index) => <Fragment key={index}>{index > 0 ? <span aria-hidden="true"> · </span> : null}<span>{part}</span></Fragment>)}</p>;
}

function formatTopPercent(value: number): string {
  if (value >= 10) return String(Math.round(value));
  return value.toFixed(1).replace(/\.0$/u, "");
}

function gapText(t: T, gap: FriendGap, name: string, language: Parameters<typeof formatLocalizedDuration>[1]): string {
  if (gap.kind === "tied") return t("friends.compare.tied", { name });
  const duration = formatLocalizedDuration(gap.seconds, language);
  return t(gap.kind === "friendAhead" ? "friends.compare.friendAhead" : "friends.compare.selfAhead", { name, duration });
}

function ComparisonCard({ self, friend }: { readonly self: FriendStanding; readonly friend: FriendStanding }) {
  const { t, effectiveLanguage } = useLocalization();
  const locale = localeForDisplayLanguage(effectiveLanguage);
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short" });
  const gap = describeFriendGap(self.totalSeconds, friend.totalSeconds);
  const scale = Math.max(3600, ...self.days.map((day) => day.focusSeconds), ...friend.days.map((day) => day.focusSeconds));
  const titleId = useId();
  const today = self.days[self.days.length - 1]?.day;
  return (
    <section className="fr-card fr-compare" aria-labelledby={titleId}>
      <div className="fr-cardhead"><h2 id={titleId} className="fr-label">{t("friends.compare.title", { name: friend.displayName })}</h2></div>
      <div className="fr-vs">
        <div className="fr-vs__side">
          <Avatar name={self.displayName} src={self.avatarUrl} size={36} self />
          <span><small>{t("friends.you")}</small><b>{formatLocalizedDuration(self.totalSeconds, effectiveLanguage)}</b><em>{t("friends.compare.activeDays", { count: self.activeDays })}</em></span>
        </div>
        <div className="fr-vs__side is-friend">
          <span><small>{friend.displayName}</small><b>{formatLocalizedDuration(friend.totalSeconds, effectiveLanguage)}</b><em>{t("friends.compare.activeDays", { count: friend.activeDays })}</em></span>
          <Avatar name={friend.displayName} src={friend.avatarUrl} size={36} />
        </div>
      </div>
      <p className="fr-vs__gap" data-kind={gap.kind}>{gapText(t, gap, friend.displayName, effectiveLanguage)}</p>
      <div className="fr-pairs" role="img" aria-label={t("friends.compare.chartAria", { name: friend.displayName })}>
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

function EmptyCard({ durationDays, onAdd }: { readonly durationDays: number; readonly onAdd: () => void }) {
  const { t } = useLocalization();
  return (
    <section className="fr-card fr-empty">
      <span className="fr-empty__icon" aria-hidden="true"><UserPlusIcon /></span>
      <strong>{t("friends.empty.title")}</strong>
      <p>{t("friends.empty.body", { days: durationDays })}</p>
      <button type="button" className="app-btn app-btn--primary" onClick={onAdd}>{t("friends.add")}</button>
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

function AddFriendDialog({ invite, onAdd, onAdded, onClose }: {
  readonly invite: FriendsInviteLink;
  readonly onAdd: FriendsController["addByCode"];
  readonly onAdded: (name: string, friendId: string | null) => void;
  readonly onClose: () => void;
}) {
  const { t } = useLocalization();
  const panelRef = useRef<HTMLElement>(null);
  const [code, setCode] = useState("");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");
  const [creating, setCreating] = useState<"idle" | "creating" | "failed">("idle");
  const inputId = useId();
  useModalDismiss(onClose, { disabled: adding });
  const overlayDismiss = useOverlayDismiss(onClose, { disabled: adding });
  useAnchoredDialog(panelRef);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (adding) return;
    setAdding(true);
    setError(null);
    const result = await onAdd(code);
    setAdding(false);
    if (result.kind === "invalid") return setError(t("friends.dialog.invalid"));
    if (result.kind === "failed") return setError(t("friends.dialog.failed"));
    switch (result.status) {
      case "added":
        onAdded(result.displayName ?? code, result.friendId);
        return;
      case "already_friends":
        return setError(t("friends.dialog.already", { name: result.displayName ?? "" }));
      case "own_code":
        return setError(t("friends.dialog.ownCode"));
      case "not_found":
        return setError(t("friends.dialog.notFound"));
    }
  };

  const copyLink = () => {
    if (!invite.url || !navigator.clipboard) return setCopy("failed");
    navigator.clipboard.writeText(invite.url).then(() => setCopy("copied"), () => setCopy("failed"));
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
        data-modal-initial-selector={invite.url ? "[data-fr-copy]" : "#" + CSS.escape(inputId)}
      >
        <div className="fr-dialog__head">
          <h2 id="fr-add-title">{t("friends.dialog.title")}</h2>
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
          <li><LinkIcon /><span><Bold text={t("friends.dialog.pointLink")} /></span></li>
          {invite.state !== "unavailable" ? <li><GiftIcon /><span><Bold text={t("friends.dialog.pointGift", { days: invite.durationDays })} /></span></li> : null}
          <li><EyeIcon /><span><Bold text={t("friends.dialog.pointPrivacy")} /></span></li>
        </ul>
        <form className="fr-dialog__block" onSubmit={(event) => void submit(event)}>
          <label className="fr-label" htmlFor={inputId}>{t("friends.dialog.codeLabel")}</label>
          <div className="fr-linkrow">
            <input
              id={inputId}
              className="fr-field fr-field--input"
              value={code}
              placeholder={t("friends.dialog.codePlaceholder")}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? inputId + "-error" : undefined}
              onChange={(event) => { setCode(event.currentTarget.value); setError(null); }}
            />
            <button type="submit" className="app-btn app-btn--secondary" disabled={adding || code.trim() === ""} aria-busy={adding}>
              <ActionLabel busy={adding} busyLabel={t("friends.dialog.adding")}>{t("friends.dialog.codeSubmit")}</ActionLabel>
            </button>
          </div>
          {error ? <p id={inputId + "-error"} className="fr-error" role="alert">{error}</p> : null}
        </form>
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
function EyeIcon() { return <svg {...iconProps} width="14" height="14"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></svg>; }
function DotsIcon() { return <svg {...iconProps} width="16" height="16"><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></svg>; }
function CopyIcon() { return <svg {...iconProps} width="14" height="14"><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>; }
function CloseIcon() { return <svg {...iconProps} width="16" height="16"><path d="M6 6l12 12M18 6 6 18" /></svg>; }
function LinkIcon() { return <svg {...iconProps} width="16" height="16"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" /><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" /></svg>; }
function GiftIcon() { return <svg {...iconProps} width="16" height="16"><rect x="3" y="8" width="18" height="4" rx="1" /><path d="M12 8v13M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" /><path d="M7.5 8a2.5 2.5 0 0 1 0-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5" /></svg>; }

