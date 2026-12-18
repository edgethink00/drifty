import { useEffect, useRef, useState, type CSSProperties, type Dispatch, type MouseEvent, type RefObject, type SetStateAction } from "react";
import { customCategoryIds, orderCategories, orderById, type ActivityCategory, type CustomProductivityLevel, type FlowBlock, type ProductivityLabel, type ProductivityLevel } from "@drifty/domain";
import { CATEGORY_COLORS, PRODUCTIVITY_COLORS } from "../../lib/activityLabels";
import { formatLocalizedCompactDurationFromSeconds } from "../../lib/formatting";
import { buildLegendActivityBreakdown, moveFlowHoverCardToPointer, type FlowLegendHoverState } from "./FlowChartHoverCards";
import type { FlowColorMode } from "./FlowChartTypes";
import type { ProjectLegendEntry } from "./projectFlowView";
import { useLocalization } from "../localization/LocalizationContext";
import { localizedCategoryLabel, localizedProductivityLabel } from "../localization/activityTranslations";
import { CategoryEditorPencil } from "../categories/CategoryEditorPencil";
import { useCategoryCustomizations, useCategoryOrder, useProductivityOrder, useProjectOrder, useProductivityLevels } from "../settings/categoryCustomizationStore";
import { productivityKeyFor } from "../productivity-levels/productivityLevelView";
import { useLegendHoverReview } from "./legendHoverReview";
import { LegendHoverReviewBar } from "./LegendHoverReviewBar";

type FlowCategoryGroup = {
  readonly productivity: ProductivityLabel;
  readonly categories: readonly ActivityCategory[];
};

type FlowChartLegendBaseProps = {
  readonly colorMode: FlowColorMode;
  readonly hoveredLegendCardRef: RefObject<HTMLDivElement | null>;
  readonly setHoveredLegend: Dispatch<SetStateAction<FlowLegendInteraction | null>>;
  readonly projectLegend?: readonly ProjectLegendEntry[];
  readonly ariaLabel?: string;
  /** Opens the category editor on whatever the legend is showing. */
  readonly onEdit?: () => void;
  /** Names the hatched iPhone cells while the chart shows any. */
  readonly hasPhoneTime?: boolean;
  /** Seconds per category for the period; defaults to summing `blocks`. */
  readonly categorySeconds?: Partial<Record<ActivityCategory, number>>;
};

type FlowChartLegendProps = FlowChartLegendBaseProps & (
  | {
      readonly blocks: readonly FlowBlock[];
      readonly getAppBreakdown?: never;
      readonly hasUnclassified?: never;
    }
  | {
      readonly blocks?: never;
      readonly getAppBreakdown: (request: FlowLegendBreakdownRequest) => FlowLegendHoverState["appBreakdown"];
      readonly hasUnclassified: boolean;
    }
);

export type FlowLegendBreakdownRequest =
  | { readonly kind: "category"; readonly category: ActivityCategory }
  | { readonly kind: "category-group"; readonly categories: readonly ActivityCategory[] }
  // A built-in productivity leaves out the time an added level shows.
  | { readonly kind: "productivity"; readonly productivity: ProductivityLabel }
  | { readonly kind: "level"; readonly level: CustomProductivityLevel };

export type FlowLegendInteraction = {
  readonly mode: FlowColorMode;
  readonly request: FlowLegendBreakdownRequest | { readonly kind: "project"; readonly projectId: string | null };
  readonly card?: FlowLegendHoverState;
  /** REVIEW (two-step variant): the hovered category's siblings, dimmed less. */
  readonly near?: readonly ActivityCategory[];
};

/** How long a legend hover outlives the pointer, so crossing to the next chip does not flash the chart. */
const LEGEND_LEAVE_GRACE_MS = 120;

type LegendBlock = Pick<FlowBlock, "category" | "productivity" | "projectId">;

type FlowLegendToneStyle = CSSProperties & Record<"--flow-legend-tone", string>;

const FLOW_CATEGORY_GROUPS = [
  { productivity: "focus", categories: ["workspace", "learning"] },
  { productivity: "neutral", categories: ["communication", "music", "utility"] },
  { productivity: "drift", categories: ["entertainment", "social_media", "shopping", "game"] },
] as const satisfies readonly FlowCategoryGroup[];

function blockMatchesRequest(request: FlowLegendInteraction["request"], levels: readonly ProductivityLevel[]): (block: LegendBlock) => boolean {
  switch (request.kind) {
    case "category": return (block) => block.category === request.category;
    case "category-group": return (block) => request.categories.includes(block.category);
    case "productivity": return (block) => productivityKeyFor(block.category, block.productivity, levels) === request.productivity;
    case "level": return (block) => productivityKeyFor(block.category, block.productivity, levels) === request.level;
    case "project": return (block) => (block.projectId ?? null) === request.projectId;
  }
}

export function legendBlockMatcher(hover: FlowLegendInteraction | null, mode: FlowColorMode, levels: readonly ProductivityLevel[]): ((block: LegendBlock) => boolean | "near") | undefined {
  if (hover?.mode !== mode) return undefined;
  const matches = blockMatchesRequest(hover.request, levels);
  const near = hover.near;
  return near ? (block) => matches(block) || (near.includes(block.category) ? "near" : false) : matches;
}

export function FlowChartLegend({
  blocks = [],
  colorMode,
  hoveredLegendCardRef,
  setHoveredLegend,
  projectLegend,
  ariaLabel,
  getAppBreakdown,
  hasUnclassified,
  onEdit,
  hasPhoneTime = false,
  categorySeconds,
}: FlowChartLegendProps) {
  const { effectiveLanguage, t } = useLocalization();
  // REVIEW: the behaviour under comparison, the entry the legend marks as
  // hovered, and the short grace before a hover is dropped.
  const review = useLegendHoverReview();
  const [activeMark, setActiveMark] = useState<string | null>(null);
  const leaveTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(leaveTimer.current), []);
  const enterLegend = (next: FlowLegendInteraction, mark: string) => {
    window.clearTimeout(leaveTimer.current);
    setActiveMark(mark);
    setHoveredLegend(next);
  };
  const leaveLegend = () => {
    window.clearTimeout(leaveTimer.current);
    const clear = () => { setActiveMark(null); setHoveredLegend(null); };
    if (review.variant === "reset") clear();
    else leaveTimer.current = window.setTimeout(clear, LEGEND_LEAVE_GRACE_MS);
  };
  const markOn = (...marks: readonly string[]) => activeMark !== null && marks.includes(activeMark);
  // Each category sits where it counts: the productivity or added level it
  // is fixed to, else where Drifty usually puts it. An added category Drifty
  // judges per activity gets its own named chip. Added levels follow neutral.
  const customizations = useCategoryCustomizations();
  const levels = useProductivityLevels();
  const productivityOrder = useProductivityOrder();
  const projectOrder = useProjectOrder();
  const addedCategories = customCategoryIds(customizations).filter((category) => !customizations[category]?.deletedAt);
  const levelOf = new Map(levels.flatMap((level) => level.categories.map((category) => [category, level.id] as const)));
  const usualLane = new Map<ActivityCategory, string>(FLOW_CATEGORY_GROUPS.flatMap((group) => group.categories.map((category) => [category, group.productivity] as const)));
  const laneOf = (category: ActivityCategory): string | null => levelOf.get(category) ?? customizations[category]?.productivity ?? usualLane.get(category) ?? null;
  // The dots in each group follow the user's category order.
  const categoryOrder = useCategoryOrder();
  const legendCategories = orderCategories([...FLOW_CATEGORY_GROUPS.flatMap((group) => group.categories), ...addedCategories], categoryOrder);
  const lanes: readonly { readonly key: string; readonly label: string; readonly color: string; readonly level: ProductivityLevel | null }[] = orderById(FLOW_CATEGORY_GROUPS.flatMap((group) => [
    { key: group.productivity, label: localizedProductivityLabel(group.productivity, t), color: PRODUCTIVITY_COLORS[group.productivity], level: null },
    ...(group.productivity === "neutral" ? levels.map((level) => ({ key: level.id, label: level.name, color: level.color, level })) : []),
  ]), productivityOrder, (lane) => lane.key);
  const categoryGroups = lanes
    .map((lane) => ({ ...lane, categories: legendCategories.filter((category) => laneOf(category) === lane.key) }))
    // A level shows on the category view only while a category is fixed to it.
    .filter((lane) => lane.level === null || lane.categories.length > 0);
  const unpinnedAddedCategories = addedCategories.filter((category) => laneOf(category) === null);
  const editPencil = onEdit ? <CategoryEditorPencil className="pencil-plate--sm flow-chart-legend__edit" label={t("categoryEditor.edit")} onClick={onEdit} /> : null;
  const categoryGroupLabel = (categories: readonly ActivityCategory[]) => categories.map((category) => localizedCategoryLabel(category, t)).join(", ");
  const categoryText = (category: ActivityCategory) => localizedCategoryLabel(category, t);
  const resolvedAriaLabel = ariaLabel ?? t("dashboard.today.flowLegend");
  const phoneLegend = hasPhoneTime ? (
    <span className="flow-chart-legend__group flow-chart-legend__group--phone">
      <span className="flow-chart-legend__parent flow-chart-legend__parent--tone" title={t("dashboard.today.phoneTimeLegendDetail")}>
        <span className="flow-phone-swatch" aria-hidden="true" />
        <span className="flow-chart-legend__label">{t("dashboard.today.phoneTime")}</span>
      </span>
    </span>
  ) : null;
  if (colorMode === "project") {
    return (
      <div className="flow-chart-legend flow-chart-legend--project" data-legend-active={activeMark !== null || undefined} aria-label={t("dashboard.today.flowProjectLegend")}>
        {orderById(projectLegend ?? [], projectOrder, (entry) => entry.projectId ?? "").map((entry) => {
          const toneStyle: FlowLegendToneStyle = { "--flow-legend-tone": entry.color };
          return (
            <span className="flow-chart-legend__group flow-chart-legend__group--project" data-legend-on={markOn(`project:${entry.projectId ?? ""}`)} key={entry.projectId ?? "__none__"}>
              <span
                className="flow-chart-legend__parent flow-chart-legend__parent--tone"
                title={entry.name}
                onMouseEnter={() => enterLegend({ mode: colorMode, request: { kind: "project", projectId: entry.projectId } }, `project:${entry.projectId ?? ""}`)}
                onMouseLeave={leaveLegend}
              >
                <span className="flow-chart-legend__tone-dot" style={toneStyle} />
                {entry.name}
              </span>
            </span>
          );
        })}
        {phoneLegend}
        {editPencil}
        <LegendHoverReviewBar review={review} />
      </div>
    );
  }
  const showLegendHover = (
    event: MouseEvent<HTMLElement>,
    label: string,
    detailLabel: string,
    request: FlowLegendBreakdownRequest,
    swatch: string | undefined,
    mark: string,
    near?: readonly ActivityCategory[],
  ) => enterLegend({
    mode: colorMode,
    request,
    near,
    card: {
      label,
      detailLabel,
      swatch,
      appBreakdown: getAppBreakdown?.(request) ?? buildLegendActivityBreakdown(blocks, blockMatchesRequest(request, levels)),
      x: event.clientX,
      y: event.clientY,
    },
  }, mark);
  const unclassifiedToneStyle: FlowLegendToneStyle = { "--flow-legend-tone": CATEGORY_COLORS.unknown };
  // A group chip names the categories the period used, with their colours and
  // time, so the dots can be read with one hover per group (2026-11-09, V3).
  const secondsByCategory = categorySeconds ?? blocks.reduce<Partial<Record<ActivityCategory, number>>>((totals, block) => {
    totals[block.category] = (totals[block.category] ?? 0) + block.durationSeconds;
    return totals;
  }, {});
  const showGroupHover = (event: MouseEvent<HTMLElement>, label: string, color: string, categories: readonly ActivityCategory[], mark: string) => {
    const categoryBreakdown = categories
      .map((category) => ({ key: category, label: categoryText(category), color: CATEGORY_COLORS[category], totalSeconds: secondsByCategory[category] ?? 0 }))
      .filter((item) => item.totalSeconds > 0)
      .sort((left, right) => right.totalSeconds - left.totalSeconds);
    const groupSeconds = categoryBreakdown.reduce((sum, item) => sum + item.totalSeconds, 0);
    enterLegend({
      mode: colorMode,
      request: { kind: "category-group", categories },
      card: {
        label,
        detailLabel: groupSeconds > 0 ? formatLocalizedCompactDurationFromSeconds(groupSeconds, effectiveLanguage) : categoryGroupLabel(categories),
        swatch: color,
        appBreakdown: [],
        categoryBreakdown,
        x: event.clientX,
        y: event.clientY,
      },
    }, mark);
  };
  // REVIEW: one handler per category chip decides what the pointer means
  // there, so the space between and around the dots can be given a meaning.
  type LegendCategoryGroup = (typeof categoryGroups)[number];
  const nearestDot = (chip: HTMLElement, x: number): ActivityCategory | null => {
    let nearest: ActivityCategory | null = null;
    let distance = Infinity;
    for (const dot of chip.querySelectorAll<HTMLElement>("[data-legend-category]")) {
      const bounds = dot.getBoundingClientRect();
      const gap = Math.abs(bounds.left + bounds.width / 2 - x);
      if (gap < distance) { distance = gap; nearest = dot.dataset.legendCategory as ActivityCategory; }
    }
    return nearest;
  };
  const legendTargetAt = (event: MouseEvent<HTMLElement>, group: LegendCategoryGroup): ActivityCategory | "group" | null => {
    const target = event.target as HTMLElement;
    const dot = target.closest<HTMLElement>("[data-legend-category]")?.dataset.legendCategory as ActivityCategory | undefined;
    const onLabel = target.closest(".flow-chart-legend__parent") !== null;
    switch (review.variant) {
      // As merged so far: only a dot or the label counts; anywhere else lets go.
      case "reset": return dot ?? (onLabel ? "group" : null);
      // The last dot stays until the pointer reaches another dot, the label or leaves the chip.
      case "sticky": return dot ?? (onLabel ? "group" : group.categories.find((category) => activeMark === `category:${category}`) ?? "group");
      // The chip is the group; a dot narrows it and the space between widens it back.
      case "group": return dot ?? "group";
      // The dot side of the chip always means its nearest dot; the label side means the group.
      case "nearest":
      case "tiers": {
        if (dot) return dot;
        if (onLabel) return "group";
        const strip = event.currentTarget.querySelector(".flow-chart-legend__categories")?.getBoundingClientRect();
        const label = event.currentTarget.querySelector(".flow-chart-legend__parent")?.getBoundingClientRect();
        const away = (bounds: DOMRect | undefined) => bounds ? Math.max(bounds.left - event.clientX, event.clientX - bounds.right, 0) : Infinity;
        return away(strip) <= away(label) ? nearestDot(event.currentTarget, event.clientX) ?? "group" : "group";
      }
    }
  };
  const followCategoryChip = (event: MouseEvent<HTMLElement>, group: LegendCategoryGroup) => {
    const target = legendTargetAt(event, group);
    if (target === null) {
      if (activeMark !== null) leaveLegend();
      return;
    }
    const mark = target === "group" ? `lane:${group.key}` : `category:${target}`;
    if (mark === activeMark) {
      window.clearTimeout(leaveTimer.current);
      moveFlowHoverCardToPointer(hoveredLegendCardRef.current, event.clientX, event.clientY);
    } else if (target === "group") {
      showGroupHover(event, group.label, group.color, group.categories, mark);
    } else {
      showLegendHover(event, categoryText(target), categoryDetail(target, group.label), { kind: "category", category: target }, CATEGORY_COLORS[target], mark, review.variant === "tiers" ? group.categories : undefined);
    }
  };
  // A dot's card names its group and the period's time beside the category,
  // in the same shape as the group card.
  function categoryDetail(category: ActivityCategory, groupLabel: string) {
    const seconds = secondsByCategory[category] ?? 0;
    return seconds > 0 ? `${groupLabel} · ${formatLocalizedCompactDurationFromSeconds(seconds, effectiveLanguage)}` : groupLabel;
  }
  /* The Unclassified chip is the widest entry in the row, so keeping it on for
     days that have no unclassified time pushed the head into a second line at
     normal window sizes (the head is only meant to stack under the narrow
     container breakpoint). It also only explains something the user can
     actually see, so it rides along with the gray cells it describes. */
  const hasUnclassifiedBlocks = hasUnclassified ?? blocks.some((block) => block.category === "unknown");
  const unclassifiedLegend = hasUnclassifiedBlocks ? (
    <span className="flow-chart-legend__group flow-chart-legend__group--unclassified" data-legend-on={markOn("category:unknown")}>
      <span
        className="flow-chart-legend__parent flow-chart-legend__parent--tone"
        aria-label={categoryText("unknown")}
        onMouseEnter={(event) => showLegendHover(event, categoryText("unknown"), t("dashboard.today.flowUnclassifiedDetail"), { kind: "category", category: "unknown" }, CATEGORY_COLORS.unknown, "category:unknown")}
        onMouseMove={(event) => moveFlowHoverCardToPointer(hoveredLegendCardRef.current, event.clientX, event.clientY)}
        onMouseLeave={leaveLegend}
        title={t("dashboard.today.flowUnclassifiedBlocks")}
      >
        <span className="flow-chart-legend__tone-dot" style={unclassifiedToneStyle} />
        <span className="flow-chart-legend__label">{categoryText("unknown")}</span>
      </span>
    </span>
  ) : null;

  return (
    <div className="flow-chart-legend" data-legend-active={activeMark !== null || undefined} aria-label={resolvedAriaLabel}>
      {colorMode === "category" ? (
        categoryGroups.map((group) => (
          <span
            className="flow-chart-legend__group flow-chart-legend__group--categories"
            key={group.key}
            onMouseEnter={(event) => followCategoryChip(event, group)}
            onMouseMove={(event) => followCategoryChip(event, group)}
            onMouseLeave={leaveLegend}
          >
            <span
              className="flow-chart-legend__parent"
              data-legend-on={markOn(`lane:${group.key}`, ...group.categories.map((category) => `category:${category}`))}
              title={t("dashboard.today.flowCategoryGroup", { label: group.label })}
            >
              {group.label}
            </span>
            <span className="flow-chart-legend__categories" aria-label={t("dashboard.today.flowCategoryGroup", { label: group.label })}>
              {group.categories.map((category) => (
                <span
                  aria-label={categoryText(category)}
                  className={`flow-chart-legend__dot flow-chart-legend__dot--${category}`}
                  key={category}
                  data-legend-category={category}
                  data-legend-on={markOn(`lane:${group.key}`, `category:${category}`)}
                  data-legend-solo={markOn(`category:${category}`) || undefined}
                  title={categoryText(category)}
                />
              ))}
            </span>
          </span>
        ))
      ) : (
        lanes.map((lane) => {
          const toneStyle: FlowLegendToneStyle = { "--flow-legend-tone": lane.color };
          const request: FlowLegendBreakdownRequest = lane.level ? { kind: "level", level: lane.level.id } : { kind: "productivity", productivity: lane.key as ProductivityLabel };
          return (
            <span className="flow-chart-legend__group flow-chart-legend__group--productivity" data-legend-on={markOn(`lane:${lane.key}`)} key={lane.key}>
              <span
                className="flow-chart-legend__parent flow-chart-legend__parent--tone"
                onMouseEnter={(event) => showLegendHover(event, lane.label, t("dashboard.today.flowProductivityColor"), request, lane.color, `lane:${lane.key}`)}
                onMouseMove={(event) => moveFlowHoverCardToPointer(hoveredLegendCardRef.current, event.clientX, event.clientY)}
                onMouseLeave={leaveLegend}
                title={t("dashboard.today.flowBlocks", { label: lane.label })}
              >
                <span className="flow-chart-legend__tone-dot" style={toneStyle} />
                {lane.label}
              </span>
            </span>
          );
        })
      )}
      {colorMode === "category" ? unpinnedAddedCategories.map((category) => {
        const toneStyle: FlowLegendToneStyle = { "--flow-legend-tone": CATEGORY_COLORS[category] };
        return (
          <span className="flow-chart-legend__group flow-chart-legend__group--added" data-legend-on={markOn(`category:${category}`)} key={category}>
            <span
              className="flow-chart-legend__parent flow-chart-legend__parent--tone"
              onMouseEnter={(event) => showLegendHover(event, categoryText(category), t("dashboard.today.flowCategoryColor"), { kind: "category", category }, CATEGORY_COLORS[category], `category:${category}`)}
              onMouseMove={(event) => moveFlowHoverCardToPointer(hoveredLegendCardRef.current, event.clientX, event.clientY)}
              onMouseLeave={leaveLegend}
              title={categoryText(category)}
            >
              <span className="flow-chart-legend__tone-dot" style={toneStyle} />
              <span className="flow-chart-legend__label">{categoryText(category)}</span>
            </span>
          </span>
        );
      }) : null}
      {unclassifiedLegend}
      {phoneLegend}
      {editPencil}
      <LegendHoverReviewBar review={review} />
    </div>
  );
}
