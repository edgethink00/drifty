import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Toggle } from "../../components/Toggle";
import { localeForDisplayLanguage } from "../../lib/formatting";
import { useLocalization } from "../localization/LocalizationContext";
import { RequestScopeField } from "../friends/FriendsAddFlowParts";
import type { FriendRequestScope, FriendsAddFlow } from "../friends/friendsAddFlow";
import { CheckIcon, CopyIcon } from "../friends/friendsIcons";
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

/** The preview counts its own changes, the way the server allows three in 30 days. */
const PREVIEW_CHANGES_ALLOWED = 3;
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Settings › Account › Friends: the person's ID, edited in place and copied
 * with one press, and whether others may send requests by ID or email.
 */
export function FriendIdSettings({ isEnabled, isSignedIn, previewScenario, addFlow = "a", client }: FriendIdSettingsProps) {
  const { t, effectiveLanguage } = useLocalization();
  const preview = previewScenario !== null;
  const [load, setLoad] = useState<Load>(() => (preview
    ? { status: "ready", me: previewFriendsBoard(previewScenario, new Date().toISOString().slice(0, 10), effectiveLanguage).me }
    : { status: "loading", me: null }));
  const [scope, setScope] = useState<FriendRequestScope>("everyone");
  const [allowBusy, setAllowBusy] = useState(false);
  const idInput = useId();
  const previewChanges = useRef<number[]>([]);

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
    let result: SetFriendHandleResult;
    if (preview) {
      const changes = previewChanges.current;
      if (handle.startsWith("drifty") || handle === "admin") result = { kind: "done", status: "reserved", handle: null };
      else if (PREVIEW_TAKEN_HANDLES.includes(handle)) result = { kind: "done", status: "taken", handle: null };
      else if (changes.length >= PREVIEW_CHANGES_ALLOWED) result = { kind: "done", status: "limited", handle: null, availableAt: new Date((changes[0] ?? Date.now()) + THIRTY_DAYS_MS).toISOString() };
      else {
        changes.push(Date.now());
        result = { kind: "done", status: "ok", handle };
      }
    } else {
      result = await setFriendHandle(handle, client);
    }
    if (result.kind === "done" && result.status === "ok" && result.handle) {
      const saved = result.handle;
      setLoad((current) => ({ status: "ready", me: { handle: saved, acceptsRequests: current.me?.acceptsRequests ?? true } }));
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

  return (
    <div className="settings-block fr-settings">
      <h3 className="settings-block__title-with-badge">{t("friends.settings.title")}<span className="status-badge status-badge--beta">{t("common.beta")}</span></h3>
      <div className="settings-row fr-settings__row">
        <label className="lbl" htmlFor={idInput}>{t("friends.settings.id")}</label>
        <div className="ctrl">
          {load.status === "loading" ? <span className="desc">{t("friends.settings.loading")}</span>
            : me ? <FriendIdField inputId={idInput} handle={me.handle} onSave={changeHandle} /> : <span className="desc">{t("friends.dialog.idUnavailable")}</span>}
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
                <div className="lbl">{t("friends.dialog.allowRequests")}</div>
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

/**
 * The ID is the field: type over it and press Enter or Save, Escape puts it
 * back. Unchanged, the field offers copy instead. The rules show only when an
 * ID cannot be used.
 */
function FriendIdField({ inputId, handle, onSave }: {
  readonly inputId: string;
  readonly handle: string;
  readonly onSave: (input: string) => Promise<SetFriendHandleResult>;
}) {
  const { t, effectiveLanguage } = useLocalization();
  const [draft, setDraft] = useState(handle);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ readonly text: string; readonly error: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const typed = draft.trim().replace(/^[@\uFF20]+/u, "").toLowerCase();
  const dirty = typed !== handle;

  // Follow a new saved ID while rendering: an effect could run after the first
  // keystroke and put the old ID back over it.
  const [shownHandle, setShownHandle] = useState(handle);
  if (shownHandle !== handle) {
    setShownHandle(handle);
    setDraft(handle);
  }
  useEffect(() => {
    if (!copied && !(message && !message.error)) return;
    const timer = window.setTimeout(() => { setCopied(false); setMessage((current) => (current?.error ? current : null)); }, 2000);
    return () => window.clearTimeout(timer);
  }, [copied, message]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (saving || !dirty) return;
    const normalized = normalizeFriendHandle(draft);
    if (!normalized) return setMessage({ text: t("friends.dialog.invalid"), error: true });
    setSaving(true);
    const result = await onSave(draft);
    setSaving(false);
    if (result.kind === "failed") return setMessage({ text: t("friends.dialog.idFailed"), error: true });
    switch (result.status) {
      case "ok":
        setMessage({ text: t("friends.settings.saved"), error: false });
        inputRef.current?.blur();
        return;
      case "taken":
        return setMessage({ text: t("friends.dialog.idTaken", { handle: normalized }), error: true });
      case "reserved":
        return setMessage({ text: t("friends.dialog.idReserved"), error: true });
      case "invalid":
        return setMessage({ text: t("friends.dialog.invalid"), error: true });
      case "limited": {
        if (!result.availableAt) return setMessage({ text: t("friends.settings.limitedNoDate"), error: true });
        // The date stays on one line ("1월 10일"), so a wrap falls between the two sentences.
        const date = new Intl.DateTimeFormat(localeForDisplayLanguage(effectiveLanguage), { month: "long", day: "numeric" })
          .format(new Date(result.availableAt))
          .replace(/ /gu, "\u00A0");
        return setMessage({ text: t("friends.settings.limited", { date }), error: true });
      }
    }
  };

  return (
    <form className="fr-idfield" onSubmit={(event) => void save(event)}>
      <span className={"fr-idfield__box" + (message?.error ? " is-error" : "")}>
        <span className="fr-idfield__at" aria-hidden="true">@</span>
        <input
          id={inputId}
          ref={inputRef}
          value={draft}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={21}
          aria-invalid={message?.error ? true : undefined}
          aria-describedby={message ? inputId + "-message" : undefined}
          onChange={(event) => { setDraft(event.currentTarget.value); setMessage(null); }}
          onKeyDown={(event) => {
            if (event.key !== "Escape" || !dirty) return;
            event.preventDefault();
            event.stopPropagation();
            setDraft(handle);
            setMessage(null);
          }}
        />
        {dirty ? (
          <button type="submit" className="fr-idfield__save" disabled={saving || typed === ""} aria-busy={saving}>{t("friends.dialog.saveId")}</button>
        ) : (
          <button
            type="button"
            className="fr-idfield__copy"
            aria-label={copied ? t("friends.dialog.copied") : t("friends.dialog.copy")}
            title={copied ? t("friends.dialog.copied") : t("friends.dialog.copy")}
            onClick={() => {
              if (!navigator.clipboard) return;
              void navigator.clipboard.writeText("@" + handle).then(() => setCopied(true), () => undefined);
            }}
          >
            {copied ? <CheckIcon /> : <CopyIcon />}
          </button>
        )}
      </span>
      {message ? (
        <span id={inputId + "-message"} className={message.error ? "fr-idfield__msg is-error" : "fr-idfield__msg"} role={message.error ? "alert" : "status"}>{message.text}</span>
      ) : null}
    </form>
  );
}
