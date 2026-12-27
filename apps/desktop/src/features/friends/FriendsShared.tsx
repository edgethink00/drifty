import { useRef, useState } from "react";
import { useDismissOnOutsidePress } from "../../lib/useDismissOnOutsidePress";
import { useLocalization } from "../localization/LocalizationContext";
import { DotsIcon, EyeIcon, EyeOffIcon, SmileIcon, UserRemoveIcon } from "./friendsIcons";
import type { FriendReaction, FriendReactionCount } from "./friendsModel";
import { FRIEND_REACTION_EMOJI, FRIEND_REACTIONS } from "./friendsModel";
import type { FriendRequest } from "./friendsService";

/**
 * Pieces the Friends page and its list share: avatars, the friend menu and the
 * five emoji.
 */

export function Avatar({ name, src, size = 28, self = false }: { readonly name: string; readonly src: string | null; readonly size?: number; readonly self?: boolean }) {
  const style = { width: size, height: size, fontSize: Math.round(size * 0.42) };
  if (src) return <img className="fr-avatar" src={src} alt="" style={style} />;
  return <span className={"fr-avatar" + (self ? " is-self" : "")} style={style} aria-hidden="true">{Array.from(name.trim())[0]?.toUpperCase() ?? "?"}</span>;
}

/** A sent request reads as what was typed: the ID or the email. */
export function pendingRowLabel(request: FriendRequest): string {
  if (request.source === "email") return request.displayName;
  return request.handle && request.source === "handle" ? "@" + request.handle : request.displayName;
}

export function RowMenu({ name, idLabel, hidden, onHide, onRemove }: {
  readonly name: string;
  readonly idLabel: string | null;
  readonly hidden: boolean;
  readonly onHide: () => void;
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
          <button type="button" role="menuitem" className="is-danger" onClick={pick(onRemove)}><UserRemoveIcon />{t("friends.remove")}</button>
        </div>
      ) : null}
    </div>
  );
}

type ReactionLabel = (reaction: FriendReaction) => string;
function useReactionLabel(): ReactionLabel {
  const { t } = useLocalization();
  return (reaction) => t(("friends.reaction." + reaction) as "friends.reaction.clap");
}

function ReactionPicker({ mine, onPick }: { readonly mine: FriendReaction | null; readonly onPick: (reaction: FriendReaction | null) => void }) {
  const { t } = useLocalization();
  const label = useReactionLabel();
  return (
    <span className="fr-react__picker" role="group" aria-label={t("friends.react.pick")}>
      {FRIEND_REACTIONS.map((reaction) => (
        <button key={reaction} type="button" aria-pressed={mine === reaction} aria-label={label(reaction)} title={label(reaction)} onClick={() => onPick(mine === reaction ? null : reaction)}>
          {FRIEND_REACTION_EMOJI[reaction]}
        </button>
      ))}
    </span>
  );
}

/** Up to three emoji and how many people sent them, with nothing around them. */
function CheerFaces({ counts }: { readonly counts: readonly FriendReactionCount[] }) {
  return (
    <>
      <span className="fr-cheer__faces" aria-hidden="true">{counts.slice(0, 3).map((entry) => <span key={entry.reaction}>{FRIEND_REACTION_EMOJI[entry.reaction]}</span>)}</span>
      <b>{counts.reduce((sum, entry) => sum + entry.count, 0)}</b>
    </>
  );
}

/**
 * Emoji on a person's focus. A press joins the first one shown or takes one's
 * own back; hovering or tabbing in opens the five. Without onCheer, only counts.
 */
export function Cheer({ counts, mine, onCheer }: { readonly counts: readonly FriendReactionCount[]; readonly mine: FriendReaction | null; readonly onCheer: ((reaction: FriendReaction | null) => void) | null }) {
  const { t } = useLocalization();
  const label = useReactionLabel();
  if (!onCheer) {
    if (counts.length === 0) return null;
    return <span className="fr-cheer" title={counts.map((entry) => label(entry.reaction) + " " + entry.count).join(" · ")}><CheerFaces counts={counts} /></span>;
  }
  const next = counts[0]?.reaction ?? "clap";
  return (
    <span className="fr-react">
      <ReactionPicker mine={mine} onPick={onCheer} />
      <button
        type="button"
        className={"fr-cheer" + (mine ? " is-on" : "")}
        aria-pressed={mine !== null}
        aria-label={mine ? t("friends.react.remove", { reaction: label(mine) }) : t("friends.react.send", { reaction: label(next) })}
        onClick={() => onCheer(mine ? null : next)}
      >
        {counts.length > 0 ? <CheerFaces counts={counts} /> : <SmileIcon />}
      </button>
    </span>
  );
}
