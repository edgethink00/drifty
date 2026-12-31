import { shouldUsePreviewData } from "../../lib/api/previewData";
import { Avatar } from "./FriendsShared";
import "./friendNoticeLab.css";

/**
 * Review of the "now friends" notice, browser preview only:
 * `&noticeLook=1|2|3` picks the look, `&noticeLine=0` drops the countdown line
 * and `&noticeName=Minji` opens the page with the notice held on screen.
 */
export type FriendNoticeLook = "1" | "2" | "3";

export function readFriendNoticeLab(): { readonly look: FriendNoticeLook | null; readonly line: boolean; readonly name: string | null } | null {
  if (typeof window === "undefined" || !shouldUsePreviewData()) return null;
  const params = new URLSearchParams(window.location.search);
  const value = params.get("noticeLook");
  const look = value === "1" || value === "2" || value === "3" ? value : null;
  return {
    look,
    // The notice as it ships always keeps its line.
    line: look === null || params.get("noticeLine") !== "0",
    name: params.get("noticeName"),
  };
}

export function FriendAddedFaces({ look, friend, self }: {
  readonly look: FriendNoticeLook;
  readonly friend: { readonly name: string; readonly avatarUrl: string | null };
  readonly self: { readonly displayName: string; readonly avatarUrl: string | null };
}) {
  if (look === "2") {
    return (
      <span className="fr-added__pair">
        <Avatar name={self.displayName} src={self.avatarUrl} size={26} self />
        <Avatar name={friend.name} src={friend.avatarUrl} size={26} />
      </span>
    );
  }
  return (
    <span className="fr-added__face">
      <Avatar name={friend.name} src={friend.avatarUrl} size={look === "3" ? 36 : 28} />
      <span className="fr-added__tick" aria-hidden="true">
        <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m3 6.2 2 2 4-4.4" /></svg>
      </span>
    </span>
  );
}
