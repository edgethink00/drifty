import type { ComponentType } from "react";
import type { AchievementsTabModel } from "../useAchievementsTab";
import type { AchievementItem } from "../useAchievements";
import type { AppStepArrival } from "../appMilestones";

/**
 * A layout's tab. AchievementsPanel already renders the tabpanel section
 * (`.achievements[data-layout=<id>]`) and runs the shared behaviour; the tab
 * draws inside it from the model.
 */
export type AchievementLayoutTabProps = {
  readonly model: AchievementsTabModel;
};

/**
 * A layout's new-achievement card body. AchievementUnlockDialog owns the shell
 * (`.achievement-unlock[data-layout=<id>]`, overlay, Escape, close button);
 * the card draws everything after the close button, its actions included.
 */
export type AchievementLayoutCardProps = {
  /** New achievements, most notable first. */
  readonly ordered: readonly AchievementItem[];
  /** ordered[0], the one the card leads with; absent when only apps' steps arrived. */
  readonly lead: AchievementItem | undefined;
  /** ordered without the lead. */
  readonly others: readonly AchievementItem[];
  /** Apps' new steps of focus shown on the same card, after the achievements. */
  readonly apps: readonly AppStepArrival[];
  /** The first look back found these together (and there are several). */
  readonly showFirstLook: boolean;
  /** Give the card's title heading this id: the dialog is labelled by it. */
  readonly titleId: string;
  /** Every achievement, earned or not, so the card can point at the next step up. */
  readonly allItems?: readonly AchievementItem[];
  /** The logical day today, so the day an achievement was earned can read as "Yesterday". */
  readonly today?: string;
  /** Open the day an achievement was earned; absent where the card cannot leave for it. */
  readonly onOpenDay?: (day: string) => void;
  /** The leading achievement's image was copied, saved or posted. */
  readonly onShared?: () => void;
  /** Turn the card into the share dialog for this achievement. */
  readonly onShare?: (item: AchievementItem) => void;
  readonly onClose: () => void;
  readonly onView: () => void;
};

export type AchievementLayout = {
  readonly Tab: ComponentType<AchievementLayoutTabProps>;
  readonly Card: ComponentType<AchievementLayoutCardProps>;
  /** The share dialog the card turns into; the same dialog as sharing a day. */
  readonly Share: ComponentType<{ readonly items: readonly AchievementItem[]; readonly initial?: number; readonly onClose: () => void; readonly onShared?: () => void }>;
  /** The shared modal-shell size; compact unless the card needs more room. */
  readonly dialogVariant?: "compact" | "standard" | "workspace" | "expressive";
};
