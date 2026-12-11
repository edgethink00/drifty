import type { ChangeEvent } from "react";
import { ModalPresence } from "../../components/ModalPresence";
import type { LeaderboardRow } from "../leaderboard/leaderboardService";
import { EditProfileModal, ProfileModal, type ProfileDraft } from "./ProfileModals";
import type { PublicProfile } from "./profileService";

export type ProfileDialogsProps = {
  avatarUrl: string;
  displayName: string;
  isProfileEditorOpen: boolean;
  leaderboardRows?: readonly LeaderboardRow[];
  profileDraft: ProfileDraft;
  profileError: string | null;
  profileLoading: boolean;
  profileMessage: string | null;
  profileSaving: boolean;
  publicId: string | null;
  selectedLeaderboardRow: LeaderboardRow | null;
  selectedProfileError: string | null;
  selectedProfileLoading: boolean;
  selectedPublicProfile: PublicProfile | null;
  onCloseEditor: () => void;
  onCloseSelectedProfile: () => void;
  onDraftChange: (updater: Partial<ProfileDraft>) => void;
  onPhotoSelected: (event: ChangeEvent<HTMLInputElement>) => void;
  onRemovePhoto: () => void;
  onSaveProfile: () => void;
};

export function ProfileDialogs({
  avatarUrl,
  displayName,
  isProfileEditorOpen,
  leaderboardRows,
  profileDraft,
  profileError,
  profileLoading,
  profileMessage,
  profileSaving,
  publicId,
  selectedLeaderboardRow,
  selectedProfileError,
  selectedProfileLoading,
  selectedPublicProfile,
  onCloseEditor,
  onCloseSelectedProfile,
  onDraftChange,
  onPhotoSelected,
  onRemovePhoto,
  onSaveProfile,
}: ProfileDialogsProps) {
  return (
    <>
      <ModalPresence>
        {selectedLeaderboardRow ? (
        <ProfileModal
          row={selectedLeaderboardRow}
          profile={selectedPublicProfile}
          isLoading={selectedProfileLoading}
          error={selectedProfileError}
          leaderboardRows={leaderboardRows}
          isOwn={Boolean(publicId) && selectedLeaderboardRow.public_id === publicId}
          onClose={onCloseSelectedProfile}
        />
        ) : null}
      </ModalPresence>

      <ModalPresence>
        {isProfileEditorOpen ? (
        <EditProfileModal
          displayName={displayName}
          avatarUrl={avatarUrl}
          publicId={publicId}
          profileDraft={profileDraft}
          profileLoading={profileLoading}
          profileSaving={profileSaving}
          profileMessage={profileMessage}
          profileError={profileError}
          onClose={onCloseEditor}
          onPhotoSelected={onPhotoSelected}
          onRemovePhoto={onRemovePhoto}
          onChange={onDraftChange}
          onSave={onSaveProfile}
        />
        ) : null}
      </ModalPresence>
    </>
  );
}
