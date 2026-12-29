import { useMemo } from "react";
import type { LeaderboardCelebration } from "../companion/companionLeaderboardMilestones";
import { useLocalization } from "../localization/LocalizationContext";
import { ShareCardModal } from "../share/ShareCardModal";
import type { ShareCardLiveRank, UnifiedShareStoryId } from "../share/shareCardUnifiedSvg";
import type { ShareCardTheme } from "../share/shareCardSvg";
import { buildLeaderboardShareCard } from "./leaderboardShareCard";

/** Only the placement: the finished week's daily totals are not loaded here. */
const RESULT_STORIES: readonly UnifiedShareStoryId[] = ["WR4"];

export type WeeklyResult = Pick<LeaderboardCelebration, "rank" | "participantCount" | "windowEndDay">;

/** The share card for a finished week, opened from the Companion's first-place card. */
export function WeeklyResultShareCard({ result, theme, onClose }: {
  readonly result: WeeklyResult;
  readonly theme: ShareCardTheme;
  readonly onClose: () => void;
}) {
  const { effectiveLanguage } = useLocalization();
  const card = useMemo(() => buildLeaderboardShareCard({
    language: effectiveLanguage,
    period: "weekly",
    windowEndDay: result.windowEndDay,
    dailyProductivity: [],
  }), [effectiveLanguage, result.windowEndDay]);
  const rank = useMemo<ShareCardLiveRank | null>(() => card.kind === "week" ? {
    rank: result.rank,
    participantCount: result.participantCount,
    topPercent: Math.round((result.rank / result.participantCount) * 1_000) / 10,
    windowStartDay: card.data.startDay,
    windowEndDay: card.data.endDay,
    isFinal: true,
  } : null, [card, result.participantCount, result.rank]);
  return <ShareCardModal card={card} defaultTheme={theme} storyIds={RESULT_STORIES} finalWeeklyRank={rank} onClose={onClose} />;
}
