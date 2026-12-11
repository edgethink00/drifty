import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Toggle } from "../../components/Toggle";
import { useLocalization } from "../localization/LocalizationContext";
import { RequestScopeField } from "../friends/FriendsAddFlowParts";
import type { FriendRequestScope, FriendsAddFlow } from "../friends/friendsAddFlow";
import { normalizeFriendHandle } from "../friends/friendsModel";
import type { FriendsPreviewScenario } from "../friends/friendsPreview";
import { PREVIEW_TAKEN_HANDLES, previewFriendsBoard } from "../friends/friendsPreview";
import type { FriendHandle, FriendsClient, SetFriendHandleResult } from "../friends/friendsService";
import { ensureFriendHandle, setFriendHandle, setFriendRequestsAllowed } from "../friends/friendsService";
import "../friends/friends.css";

export type FriendIdSettingsProps = {
  readonly isEnabled: boolean;
  readonly isSignedIn: boolean;
  readonly previewScenario: FriendsPreviewScenario | null;
  /** Review flow; only the browser preview passes anything but "a". */
  readonly addFlow?: FriendsAddFlow;
  readonly client?: FriendsClient | null;
};

type Load = { readonly status: "loading" | "ready" | "failed"; readonly me: FriendHandle | null };

/**
 * Settings › Account › Friends: the person's own ID, to copy or change, and
 * whether others may send requests by ID or email. The ID starts as the sign-in
 * email before "@"; until it is changed the row says so, because friends see it.
 */
export function FriendIdSettings({ isEnabled, isSignedIn, previewScenario, addFlow = "a", client }: FriendIdSettingsProps) {
  const { t, effectiveLanguage } = useLocalization();
  const preview = previewScenario !== null;
  const [load, setLoad] = useState<Load>(() => (preview
    ? { status: "ready", me: previewFriendsBoard(previewScenario, new Date().toISOString().slice(0, 10), effectiveLanguage).me }
    : { status: "loading", me: null }));
  const [scope, setScope] = useState<FriendRequestScope>("everyone");
  const [allowBusy, setAllowBusy] = useState(false);

  useEffect(() => {
    if (preview || !isEnabled || !isSignedIn) return;
    let cancelled = false;
    void ensureFriendHandle(client).then((result) => {
      if (!cancelled) setLoad(result.ok ? { status: "ready", me: result.data } : { status: "failed", me: null });
    });
    return () => {
      cancelled = true;
    };
  }, [client, isEnabled, isSignedIn, preview]);

  const changeHandle = useCallback(async (input: string): Promise<SetFriendHandleResult> => {
    const handle = normalizeFriendHandle(input);
    if (!handle) return { kind: "done", status: "invalid", handle: null };
    const result: SetFriendHandleResult = preview
      ? handle.startsWith("drifty") || handle === "admin" ? { kind: "done", status: "reserved", handle: null }
        : PREVIEW_TAKEN_HANDLES.includes(handle) ? { kind: "done", status: "taken", handle: null } : { kind: "done", status: "ok", handle }
      : await setFriendHandle(handle, client);
    if (result.kind === "done" && result.status === "ok" && result.handle) {
      const saved = result.handle;
      setLoad((current) => ({ status: "ready", me: { handle: saved, acceptsRequests: current.me?.acceptsRequests ?? true, automatic: false } }));
    }
    return result;
  }, [client, preview]);

  const setAllowed = useCallback(async (allowed: boolean): Promise<boolean> => {
    const ok = preview ? true : await setFriendRequestsAllowed(allowed, client);
    if (ok) setLoad((current) => (current.me ? { ...current, me: { ...current.me, acceptsRequests: allowed } } : current));
    return ok;
  }, [client, preview]);

  if (!preview && (!isEnabled || !isSignedIn)) return null;
  const me = load.me;
  const allowId = "fr-settings-allow";

  return (
    <div className="settings-block fr-settings">
      <h3 className="settings-block__title-with-badge">{t("friends.settings.title")}<span className="status-badge status-badge--beta">{t("common.beta")}</span></h3>
      <div className="settings-row settings-row--stacked-action">
        <div>
          <div className="lbl">{t("friends.dialog.myId")}</div>
          <div className="desc">{me?.automatic ? t("friends.dialog.idAutomatic") : t("friends.settings.idDesc")}</div>
        </div>
        <div className="ctrl fr-settings__id">
          {load.status === "loading" ? <span className="desc">{t("friends.settings.loading")}</span>
            : me ? <MyIdField me={me} onChange={changeHandle} /> : <span className="desc">{t("friends.dialog.idUnavailable")}</span>}
        </div>
      </div>
      {me ? (
        <div className="settings-row">
          {addFlow === "b" ? (
            <div className="fr-settings__scope">
              <RequestScopeField scope={scope} onChange={async (next) => { setScope(next); return setAllowed(next !== "nobody"); }} />
            </div>
          ) : (
            <>
              <div>
                <div className="lbl" id={allowId}>{t("friends.dialog.allowRequests")}</div>
                <div className="desc">{t("friends.dialog.allowRequestsHint")}</div>
              </div>
              <div className="ctrl">
                <Toggle
                  checked={me.acceptsRequests}
                  disabled={allowBusy}
                  ariaLabel={t("friends.dialog.allowRequests")}
                  onChange={(next) => {
                    setAllowBusy(true);
                    void setAllowed(next).finally(() => setAllowBusy(false));
                  }}
                />
              </div>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

/** The person's own ID: copy it to share, or change it in place. */
function MyIdField({ me, onChange }: { readonly me: FriendHandle; readonly onChange: (input: string) => Promise<SetFriendHandleResult> }) {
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
      <form className="fr-settings__edit" onSubmit={(event) => void save(event)}>
        <label className="sr-only" htmlFor={inputId}>{t("friends.dialog.newIdLabel")}</label>
        <div className="fr-settings__line">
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
          <button type="submit" className="settings-btn primary" disabled={saving || draft.trim() === ""} aria-busy={saving}>{t("friends.dialog.saveId")}</button>
          <button type="button" className="settings-btn" disabled={saving} onClick={() => { setEditing(false); setMessage(null); }}>{t("friends.dialog.cancelEdit")}</button>
        </div>
        <p id={inputId + "-hint"} className={message?.error ? "fr-error" : "fr-hint"} role={message?.error ? "alert" : undefined}>{message?.text ?? t("friends.dialog.idRules")}</p>
      </form>
    );
  }

  return (
    <div className="fr-settings__edit">
      <div className="fr-settings__line">
        <span className="fr-settings__handle">@{me.handle}</span>
        <button
          type="button"
          className="settings-btn"
          onClick={() => {
            if (!navigator.clipboard) return;
            void navigator.clipboard.writeText("@" + me.handle).then(() => setCopied(true), () => undefined);
          }}
        >
          {copied ? t("friends.dialog.copied") : t("friends.dialog.copy")}
        </button>
        <button type="button" className="settings-btn" onClick={() => { setDraft(me.handle); setEditing(true); setMessage(null); }}>{t("friends.dialog.editId")}</button>
      </div>
      {message ? <p className="fr-hint" role="status">{message.text}</p> : null}
    </div>
  );
}
