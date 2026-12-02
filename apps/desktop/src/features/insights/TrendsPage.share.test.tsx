// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ActivitySegment } from "@drifty/domain";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocalizationTestProvider } from "../localization/LocalizationContext";
import { EMPTY_ALARM_FOLLOW_THROUGH } from "./alarmFollowThrough";
import { TrendsPage } from "./TrendsPage";

vi.mock("./TrendsPageBody", () => ({ TrendsPageBody: () => null }));
vi.mock("../share/useShareCardPreparation", () => ({ useShareCardPreparation: () => () => undefined }));
vi.mock("../share/useShareCardCommunityModels", () => ({
  useShareCardCommunityModels: () => ({ models: { daily: null, weekly: null }, loading: false }),
}));

const focusSegment: ActivitySegment = {
  id: "focus-1",
  startedAt: "2026-08-17T09:00:00+09:00",
  endedAt: "2026-08-17T10:00:00+09:00",
  durationSeconds: 3_600,
  appName: "Visual Studio Code",
  bundleId: "com.microsoft.VSCode",
  platform: "macos",
  source: "nsworkspace",
  classification: { category: "workspace", productivity: "focus", source: "manual", confidence: 1 },
};

const noop = () => undefined;
const sectionLists = { apps: [], transitions: [] } as unknown as ComponentProps<typeof TrendsPage>["focusSourceLists"];

function renderInsights(overrides: Partial<ComponentProps<typeof TrendsPage>> = {}) {
  return render(
    <LocalizationTestProvider language="en">
      <TrendsPage
        calendarEndDay="2026-08-17"
        calendarStartOfDayMinutes={0}
        loadCalendarHistory={() => Promise.resolve({ segments: [] }) as never}
        activeInsightCategoryTotals={[{ category: "workspace", totalSeconds: 3_600, segments: 1, ratio: 1 }]}
        activeInsightProductivityTotals={[{ productivity: "focus", totalSeconds: 3_600, segments: 1, ratio: 1 }]}
        appIcons={{}}
        attentionRhythm={[]}
        alarmFollowThrough={EMPTY_ALARM_FOLLOW_THROUGH}
        canShiftInsightForward={false}
        driftSourceLists={sectionLists}
        focusSourceLists={sectionLists}
        insightClassificationOptions={{}}
        insightDateLabel="Aug 11 – Aug 17"
        insightSegments={[focusSegment]}
        isTodaySelected
        trendsRange="Week"
        weeklyBreakdown={[]}
        weeklyProjectSegments={[]}
        weeklyChartMode="category"
        onNextInsightRange={noop}
        onPreviousInsightRange={noop}
        onTodayInsightRange={noop}
        onTrendsRangeChange={noop}
        onWeeklyChartModeChange={noop}
        shareTheme="light"
        {...overrides}
      />
    </LocalizationTestProvider>,
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-08-17T15:00:00+09:00"));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Insights share", () => {
  it("shares the recorded week from the page header", () => {
    renderInsights();

    const head = document.querySelector<HTMLElement>(".insights-page__head");
    expect(head).toBeTruthy();
    fireEvent.click(within(head!).getByRole("button", { name: "Share this week" }));

    const dialog = screen.getByRole("dialog", { name: "Share your week" });
    const preview = within(dialog).getByRole("img", { name: /Share card preview/ }) as HTMLImageElement;
    const svg = decodeURIComponent(preview.src.split(",", 2)[1] ?? "");
    expect(svg).toContain("Focus time");
    expect(svg).toContain("this week");
  });

  it("names an earlier window without calling it this week", () => {
    renderInsights({ isTodaySelected: false, calendarEndDay: "2026-08-10" });
    expect(screen.queryByRole("button", { name: "Share this week" })).toBeNull();
    expect(screen.getByRole("button", { name: "Share" })).toBeTruthy();
  });

  it.each([
    { name: "a month", overrides: { trendsRange: "Month" as const } },
    { name: "90 days", overrides: { trendsRange: "90Day" as const } },
    { name: "a week without activity", overrides: { insightSegments: [], activeInsightCategoryTotals: [], activeInsightProductivityTotals: [] } },
    { name: "a loading body", overrides: { bodyReady: false } },
  ])("offers no share for $name", ({ overrides }) => {
    renderInsights(overrides);
    expect(screen.queryByRole("button", { name: /^Share/ })).toBeNull();
  });
});
