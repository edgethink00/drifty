import { useId, useState } from "react";
import { useLocalization } from "../localization/LocalizationContext";
import type { FriendRequestScope, FriendsAddFlow } from "./friendsAddFlow";
import { FRIEND_REQUEST_SCOPES } from "./friendsAddFlow";
import type { FriendsFlowCopy } from "./friendsAddFlowCopy";
import { useFriendsFlowCopy } from "./friendsAddFlowCopy";
import { AlertIcon, CloseIcon, LinkIcon, UsersIcon } from "./friendsIcons";
import type { FriendRequestSource } from "./friendsService";
import type { PendingFriendLink } from "./useFriendsController";

/**
 * The parts of the review flows that sit outside a dialog: C's friend-link
 * card, B's request scope and mutual-friend line, and the request source line.
 */

export function sourceLine(t: ReturnType<typeof useLocalization>["t"], copy: FriendsFlowCopy, flow: FriendsAddFlow, source: FriendRequestSource | null | undefined): string | null {
  if (source === "email") return t("friends.request.viaEmail");
  if (flow === "a" || !source) return null;
  return source === "handle" ? copy("source.handle") : null;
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
export function RequestScopeField({ scope, onChange }: { readonly scope: FriendRequestScope; readonly onChange: (scope: FriendRequestScope) => Promise<boolean> }) {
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
