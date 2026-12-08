import { useEffect, useMemo, useState } from "react";
import type { FriendInvite } from "../billing/billingService";
import { createFriendInvite } from "../billing/billingService";
import type { CommunityFocusPercentileModel } from "../companion/communityFocusPercentile";
import { loadCommunityFocusPercentileModels, peekCommunityFocusPercentileModels } from "../companion/communityFocusPercentileModelService";
import { useLocalization } from "../localization/LocalizationContext";
import { buildFriendInviteUrl } from "../settings/FriendInviteCard";
import { storeCreatedFriendInvite } from "../settings/friendInviteStore";
import type { DailyProductivityPoint } from "../share/dailyProductivity";
import type { FriendsInviteLink } from "./FriendsPage";
import { FriendsPage } from "./FriendsPage";
import { alignFriendWeek, usualWeekSeconds } from "./friendsModel";
import type { FriendsPreviewScenario } from "./friendsPreview";
import { useFriendsController } from "./useFriendsController";

/** An invented weekly community model, shaped like a small live board, so the preview line reads like the real one. */
const PREVIEW_COMMUNITY_MODEL: CommunityFocusPercentileModel = {
  version: 1,
  period: "weekly",
  source: "leaderboard",
  sampleSize: 40,
  participantCount: 40,
  logMeanMinutes: 5.4,
  logStandardDeviationMinutes: 1.3,
  generatedAt: "2026-12-08T09:00:00.000Z",
};
const PREVIEW_USUAL_WEEK_SECONDS = 11 * 3600 + 2 * 60;
const PREVIEW_INVITE_CODE = "DRIFTY-7K2PQ9XW3M";

export type FriendsSurfaceProps = {
  readonly isEnabled: boolean;
  readonly isSignedIn: boolean;
  readonly previewScenario: FriendsPreviewScenario | null;
  readonly windowEndDay: string;
  /** The local 30-day focus series the leaderboard already reads; null while it loads. */
  readonly dailyProductivity: readonly DailyProductivityPoint[] | null;
  readonly displayName: string;
  readonly avatarUrl: string | null;
  readonly friendInvite: FriendInvite | null;
  readonly friendInviteAccountKey: string | null;
  readonly onSignIn: () => void;
};

export function FriendsSurface(props: FriendsSurfaceProps) {
  const { effectiveLanguage } = useLocalization();
  const preview = props.previewScenario !== null;
  const selfDays = useMemo(
    () => (props.dailyProductivity
      ? alignFriendWeek(props.dailyProductivity.map((point) => ({ day: point.day, focusSeconds: point.focus })), props.windowEndDay)
      : null),
    [props.dailyProductivity, props.windowEndDay],
  );
  const controller = useFriendsController({
    enabled: props.isEnabled,
    isSignedIn: props.isSignedIn,
    previewScenario: props.previewScenario,
    windowEndDay: props.windowEndDay,
    language: effectiveLanguage,
    selfDays,
    selfDisplayName: props.displayName,
  });
  const [communityModel, setCommunityModel] = useState<CommunityFocusPercentileModel | null>(
    preview ? PREVIEW_COMMUNITY_MODEL : peekCommunityFocusPercentileModels()?.weekly ?? null,
  );
  useEffect(() => {
    if (preview) return;
    let cancelled = false;
    void loadCommunityFocusPercentileModels().then((models) => {
      if (!cancelled) setCommunityModel(models.weekly);
    }, () => undefined);
    return () => {
      cancelled = true;
    };
  }, [preview]);

  const invite = useMemo<FriendsInviteLink>(() => {
    if (preview) return { url: buildFriendInviteUrl(PREVIEW_INVITE_CODE, effectiveLanguage), durationDays: 30, state: "ready", onCreate: null };
    const current = props.friendInvite;
    const accountKey = props.friendInviteAccountKey;
    if (!current) return { url: null, durationDays: 30, state: "unavailable", onCreate: null };
    if (current.status === "uncreated" || !current.code) {
      return {
        url: null,
        durationDays: current.durationDays,
        state: current.status === "uncreated" && accountKey ? "uncreated" : "unavailable",
        onCreate: accountKey
          ? async () => {
            const result = await createFriendInvite();
            if (result.kind !== "ready" || result.invite.status === "uncreated") return false;
            storeCreatedFriendInvite(accountKey, result.invite);
            return true;
          }
          : null,
      };
    }
    // An exhausted or expired gift still names its owner, so the code keeps working for friendship.
    return { url: buildFriendInviteUrl(current.code, effectiveLanguage), durationDays: current.durationDays, state: "ready", onCreate: null };
  }, [effectiveLanguage, preview, props.friendInvite, props.friendInviteAccountKey]);

  const self = useMemo(() => ({
    displayName: controller.previewSelf?.displayName ?? props.displayName,
    avatarUrl: preview ? null : props.avatarUrl,
    days: controller.previewSelf?.days ?? selfDays ?? [],
  }), [controller.previewSelf, preview, props.avatarUrl, props.displayName, selfDays]);

  return (
    <FriendsPage
      controller={controller}
      self={self}
      windowEndDay={props.windowEndDay}
      usualWeekSeconds={preview
        ? (props.previewScenario === "suggest" ? null : PREVIEW_USUAL_WEEK_SECONDS)
        : usualWeekSeconds(props.dailyProductivity, props.windowEndDay)}
      communityModel={communityModel}
      invite={invite}
      onSignIn={props.onSignIn}
    />
  );
}

