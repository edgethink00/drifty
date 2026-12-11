import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ActionLabel } from "../../components/ActionLabel";
import { localeForDisplayLanguage } from "../../lib/formatting";
import { useLocalization } from "../localization/LocalizationContext";
import type { FriendRequestScope, FriendRequestSource, FriendsAddFlow } from "./friendsAddFlow";
import { FRIEND_REQUEST_SCOPES } from "./friendsAddFlow";
import type { FriendsFlowCopy } from "./friendsAddFlowCopy";
import { useFriendsFlowCopy } from "./friendsAddFlowCopy";
import { AlertIcon, CheckIcon, CloseIcon, LinkIcon, UsersIcon } from "./friendsIcons";
import { normalizeFriendHandle } from "./friendsModel";
import type { FriendsController, PendingFriendLink } from "./useFriendsController";

/**
 * The parts of the five review add flows that sit inside the page rather than
 * a dialog: C's friend-link card, B's request scope and mutual-friend line, C's
 * "create an ID" field and the request source line.
 */

export function sourceLine(copy: FriendsFlowCopy, flow: FriendsAddFlow, source: FriendRequestSource | null | undefined): string | null {
  if (flow === "a" || !source) return null;
  return copy(("source." + source) as "source.handle");
}

/** C: the app was opened by someone's friend link; one press makes the two friends. */
export function PendingLinkCard({ link, onAccept, onDismiss }: {
  readonly link: PendingFriendLink;
  readonly onAccept: () => Promise<boolean>;
  readonly onDismiss: () => void;
}) {
  const copy = useFriendsFlowCopy();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const owner = link.owner;
  if (link.status !== "ready" || !owner) {
    const title = link.status === "own" ? copy("c.link.ownTitle")
      : link.status === "already_friends" && owner ? copy("c.link.already", { name: owner.displayName })
        : link.status === "unsupported" ? copy("c.link.unsupported") : copy("c.link.invalidTitle");
    const body = link.status === "own" ? copy("c.link.ownBody") : link.status === "invalid" ? copy("c.link.invalidBody") : null;
    return (
      <section className="fr-card fr-suggest fr-linkcard is-quiet" role="status">
        <span className="fr-linkcard__icon" aria-hidden="true"><LinkIcon /></span>
        <div className="fr-suggest__text">
          <strong>{title}</strong>
          {body ? <p>{body}</p> : null}
        </div>
        <button type="button" className="fr-iconbtn fr-linkcard__close" aria-label={copy("c.link.dismiss")} onClick={onDismiss}><CloseIcon /></button>
      </section>
    );
  }
  return (
    <section className="fr-card fr-suggest fr-linkcard" aria-label={copy("c.link.title", { name: owner.displayName })}>
      <span className="fr-avatar fr-linkcard__avatar" aria-hidden="true">{Array.from(owner.displayName.trim())[0]?.toUpperCase() ?? "?"}</span>
      <div className="fr-suggest__text">
        <strong>{copy("c.link.title", { name: owner.displayName })}</strong>
        {owner.handle ? <span className="fr-handle">@{owner.handle}</span> : null}
        <p>{copy("c.link.body", { name: owner.displayName })}</p>
        {failed ? <p className="fr-error" role="alert">{copy("c.link.invalidBody")}</p> : null}
        <div className="fr-suggest__actions">
          <button
            type="button"
            className="app-btn app-btn--primary"
            disabled={busy}
            aria-busy={busy}
            onClick={() => {
              setBusy(true);
              setFailed(false);
              void onAccept().then((ok) => {
                setBusy(false);
                if (!ok) setFailed(true);
              });
            }}
          >
            {copy("c.link.accept")}
          </button>
          <button type="button" className="app-btn app-btn--secondary" disabled={busy} onClick={onDismiss}>{copy("c.link.dismiss")}</button>
        </div>
      </div>
    </section>
  );
}

/** B: who may send a request to the person's ID. */
export function RequestScopeField({ scope, onChange }: { readonly scope: FriendRequestScope; readonly onChange: FriendsController["setRequestScope"] }) {
  const copy = useFriendsFlowCopy();
  const name = useId();
  const [busy, setBusy] = useState(false);
  return (
    <fieldset className="fr-scope" disabled={busy}>
      <legend className="fr-label">{copy("b.scopeLabel")}</legend>
      <div className="fr-scope__options">
        {FRIEND_REQUEST_SCOPES.map((option) => (
          <label key={option} className={"fr-scope__option" + (scope === option ? " is-on" : "")}>
            <input
              type="radio"
              name={name}
              value={option}
              checked={scope === option}
              onChange={() => {
                setBusy(true);
                void onChange(option).finally(() => setBusy(false));
              }}
            />
            <span>{copy(("b.scope." + option) as "b.scope.everyone")}</span>
          </label>
        ))}
      </div>
      <small className="fr-hint">{copy("b.scopeHint")}</small>
    </fieldset>
  );
}

/** B: mutual friends on an incoming request, or a warning when there are none. */
export function MutualLine({ names }: { readonly names: readonly string[] }) {
  const copy = useFriendsFlowCopy();
  if (names.length === 0) {
    return <p className="fr-warnline" role="note"><AlertIcon />{copy("b.noMutual")}</p>;
  }
  return <p className="fr-mutual"><UsersIcon />{copy("b.mutual", { count: names.length, names: names.slice(0, 2).join(", ") })}</p>;
}

/** B and C: the 30-day rule under the person's own ID. */
export function HandleChangeNote({ availableAt }: { readonly availableAt: string | null }) {
  const { effectiveLanguage } = useLocalization();
  const copy = useFriendsFlowCopy();
  if (!availableAt) return <p className="fr-hint">{copy("change.limit")}</p>;
  const date = new Intl.DateTimeFormat(localeForDisplayLanguage(effectiveLanguage), { month: "long", day: "numeric" }).format(new Date(availableAt));
  return <p className="fr-hint">{copy("change.next", { date })}</p>;
}

/** C: no ID until the person makes one; making it turns on requests by ID. */
export function CreateIdField({ onCreate }: { readonly onCreate: FriendsController["changeHandle"] }) {
  const { t } = useLocalization();
  const copy = useFriendsFlowCopy();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  if (!open) {
    return (
      <div className="fr-noid">
        <span className="fr-noid__text"><strong>{copy("c.noId")}</strong><small>{copy("c.noIdHint")}</small></span>
        <button type="button" className="app-btn app-btn--secondary" onClick={() => setOpen(true)}>{copy("c.createId")}</button>
      </div>
    );
  }

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const typed = normalizeFriendHandle(draft);
    if (!typed) return setError(t("friends.dialog.invalid"));
    setSaving(true);
    const result = await onCreate(draft);
    setSaving(false);
    if (result.kind === "failed") return setError(t("friends.dialog.idFailed"));
    if (result.status === "taken") return setError(t("friends.dialog.idTaken", { handle: typed }));
    if (result.status === "reserved") return setError(t("friends.dialog.idReserved"));
    if (result.status === "invalid") return setError(t("friends.dialog.invalid"));
  };

  return (
    <form className="fr-dialog__block" onSubmit={(event) => void save(event)}>
      <label className="sr-only" htmlFor={inputId}>{t("friends.dialog.newIdLabel")}</label>
      <div className="fr-linkrow">
        <span className="fr-field fr-field--input fr-handle-field">
          <span aria-hidden="true">@</span>
          <input
            id={inputId}
            ref={inputRef}
            value={draft}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-invalid={error ? true : undefined}
            aria-describedby={inputId + "-hint"}
            onChange={(event) => { setDraft(event.currentTarget.value); setError(null); }}
          />
        </span>
        <button type="submit" className="app-btn app-btn--primary" disabled={saving || draft.trim() === ""} aria-busy={saving}>
          <ActionLabel busy={saving} busyLabel={t("friends.dialog.adding")}>{copy("c.createId")}</ActionLabel>
        </button>
        <button type="button" className="app-btn app-btn--secondary" disabled={saving} onClick={() => { setOpen(false); setError(null); }}>{t("friends.dialog.cancelEdit")}</button>
      </div>
      <p id={inputId + "-hint"} className={error ? "fr-error" : "fr-hint"} role={error ? "alert" : undefined}>{error ?? copy("c.createRules")}</p>
    </form>
  );
}

/** B: an ID check that answers while the person types. */
export function useHandleAvailability(draft: string, check: FriendsController["checkHandle"]): { readonly state: "idle" | "checking" | "ok" | "taken" | "reserved" | "invalid"; readonly handle: string | null } {
  const [state, setState] = useState<{ readonly state: "idle" | "checking" | "ok" | "taken" | "reserved" | "invalid"; readonly handle: string | null }>({ state: "idle", handle: null });
  useEffect(() => {
    if (draft.trim() === "") {
      setState({ state: "idle", handle: null });
      return;
    }
    const typed = normalizeFriendHandle(draft);
    if (!typed) {
      setState({ state: "invalid", handle: null });
      return;
    }
    setState({ state: "checking", handle: typed });
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void check(draft).then((result) => {
        if (cancelled) return;
        if (result.kind === "failed") return setState({ state: "idle", handle: typed });
        setState({ state: result.status === "ok" ? "ok" : result.status, handle: typed });
      });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [check, draft]);
  return state;
}

export function AvailabilityLine({ availability }: { readonly availability: ReturnType<typeof useHandleAvailability> }) {
  const { t } = useLocalization();
  const copy = useFriendsFlowCopy();
  switch (availability.state) {
    case "ok":
      return <p className="fr-hint fr-available"><CheckIcon />{copy("b.available", { handle: availability.handle ?? "" })}</p>;
    case "checking":
      return <p className="fr-hint">{copy("b.checking")}</p>;
    case "taken":
      return <p className="fr-error" role="alert">{t("friends.dialog.idTaken", { handle: availability.handle ?? "" })}</p>;
    case "reserved":
      return <p className="fr-error" role="alert">{t("friends.dialog.idReserved")}</p>;
    case "invalid":
      return <p className="fr-error" role="alert">{t("friends.dialog.invalid")}</p>;
    default:
      return <p className="fr-hint">{t("friends.dialog.idRules")}</p>;
  }
}
