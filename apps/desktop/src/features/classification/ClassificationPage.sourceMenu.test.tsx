// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ActivitySegment } from "@drifty/domain";
import { trackerClient } from "../../lib/api/trackerClient";
import { LocalizationTestProvider } from "../localization/LocalizationContext";
import { ClassificationPage, type ClassificationSourceActions } from "./ClassificationPage";
import { buildClassificationSourceDeleteScope } from "./classificationSourceActions";
import {
  buildClassificationActivityRows,
  buildClassificationCategoryBreakdowns,
  buildClassificationSourceSummaries,
  classifySegmentSourceKey,
  classifySourceKey,
} from "./classificationViewData";

function record(id: string, minute: number, overrides: Partial<ActivitySegment>): ActivitySegment {
  const started = new Date(Date.UTC(2026, 11, 11, 9, minute));
  return {
    id,
    startedAt: started.toISOString(),
    endedAt: new Date(started.getTime() + 300_000).toISOString(),
    durationSeconds: 300,
    appName: "Safari",
    platform: "macos",
    source: "nsworkspace",
    ...overrides,
  } as ActivitySegment;
}

const SEGMENTS = [
  record("site-1", 0, { browserName: "Safari", siteDomain: "example.org", siteTitle: "Example" }),
  record("site-2", 10, { browserName: "Safari", siteDomain: "example.org", siteTitle: "Example" }),
  record("app-1", 20, { appName: "Notes", bundleId: "com.example.notes", windowTitle: "Plans" }),
];
const SITE_KEY = "site:example.org";

function renderPage(sourceActions?: ClassificationSourceActions) {
  const sources = buildClassificationSourceSummaries(SEGMENTS, {});
  const totalSeconds = SEGMENTS.reduce((sum, item) => sum + item.durationSeconds, 0);
  const breakdowns = buildClassificationCategoryBreakdowns(SEGMENTS, {}, totalSeconds);
  const site = sources.find((item) => classifySourceKey(item) === SITE_KEY) ?? null;
  const rows = buildClassificationActivityRows(SEGMENTS.filter((item) => classifySegmentSourceKey(item) === SITE_KEY));
  const noop = vi.fn();
  render(
    <LocalizationTestProvider language="en">
      <ClassificationPage
        appIcons={{}}
        canShiftClassificationForward={false}
        classificationActivityPeakSeconds={600}
        classificationActivityRows={rows}
        classificationCategoryBreakdowns={breakdowns}
        classificationDateLabel="Fri, Dec 11"
        classificationOptions={{}}
        classificationPanelStyle={{ "--classification-selected-tone": "#8ec07c" }}
        classificationFocusRatePercent={50}
        classificationRange="Day"
        classificationSessionCount={SEGMENTS.length}
        classificationSourceSummaries={sources}
        classificationTopAppIconSrc={null}
        classificationTopAppLabel="example.org"
        classificationTopAppName="Safari"
        classificationTotalSeconds={totalSeconds}
        effectiveClassifyCategoryId={breakdowns[0]?.category ?? null}
        effectiveClassifySourceId={SITE_KEY}
        expandedClassificationActivityRows={new Set()}
        isCurrentClassificationRange
        devModeEnabled={false}
        classificationCorrectionDraft={null}
        classificationCorrectionNotice={null}
        classificationCorrectionSaving={false}
        selectedClassificationBreakdown={{ ...breakdowns[0]!, category: "entertainment" }}
        selectedClassificationSourceSummary={site}
        selectedClassificationTone="#8ec07c"
        onActivityRowToggle={noop}
        onCategorySelect={noop}
        onCancelClassificationCorrection={noop}
        onClassificationCorrectionCategoryChange={noop}
        onClassificationCorrectionProductivityChange={noop}
        onNextClassificationRange={noop}
        onPreviousClassificationRange={noop}
        onRangeChange={noop}
        onSaveClassificationCorrection={noop}
        onSourceSelect={noop}
        onStartClassificationDetailCorrection={noop}
        onStartClassificationSurfaceCorrection={noop}
        onTodayClassificationRange={noop}
        sourceActions={sourceActions}
      />
    </LocalizationTestProvider>,
  );
}

function actions(overrides: Partial<ClassificationSourceActions> = {}): ClassificationSourceActions {
  return {
    ruleInput: () => null,
    deleteScope: (sourceKey) => buildClassificationSourceDeleteScope(SEGMENTS.filter((item) => classifySegmentSourceKey(item) === sourceKey)),
    reclassify: vi.fn(async () => undefined),
    remove: vi.fn(async () => ({ deleted: 2 })),
    ...overrides,
  };
}

function sourceRow(name: string): HTMLElement {
  return screen.getAllByRole("button").find((button) => button.classList.contains("classification-panel-view__source-row") && button.textContent?.includes(name))!;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("classification source row menu", () => {
  it("opens on right-click with one classification list and delete", () => {
    renderPage(actions());
    fireEvent.contextMenu(sourceRow("example.org"), { clientX: 320, clientY: 240 });
    const menu = screen.getByRole("menu", { name: "example.org options" });
    expect(within(menu).getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "Classify as",
      "Delete records…",
    ]);
  });

  it("moves the whole source to the chosen category and says so", async () => {
    const sourceActions = actions();
    renderPage(sourceActions);
    fireEvent.contextMenu(sourceRow("example.org"), { clientX: 320, clientY: 240 });
    fireEvent.click(screen.getByRole("menuitem", { name: "Classify as" }));
    const current = screen.getByRole("menuitemradio", { name: "Entertainment" });
    expect(current).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Learning" }));
    expect(sourceActions.reclassify).toHaveBeenCalledWith(SITE_KEY, { kind: "category", category: "learning" });
    expect(await screen.findByText("Moved example.org to Learning")).toBeTruthy();
  });

  it("sets the productivity from the same list, below the categories", async () => {
    const sourceActions = actions();
    renderPage(sourceActions);
    fireEvent.click(screen.getByRole("button", { name: "Options for example.org" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Classify as" }));
    const productivity = screen.getByRole("group", { name: "Productivity" });
    expect(within(productivity).getAllByRole("menuitemradio").map((item) => item.textContent)).toEqual(["Focus", "Neutral", "Drift"]);
    fireEvent.click(within(productivity).getByRole("menuitemradio", { name: "Focus" }));
    expect(sourceActions.reclassify).toHaveBeenCalledWith(SITE_KEY, { kind: "productivity", productivity: "focus" });
    expect(await screen.findByText("example.org now counts as Focus")).toBeTruthy();
  });

  it("deletes the records on screen by default, and further only when asked", async () => {
    vi.spyOn(trackerClient, "getExcludedAppHistoryCount").mockResolvedValue({ count: 9 });
    const sourceActions = actions();
    renderPage(sourceActions);
    fireEvent.click(screen.getByRole("button", { name: "Options for example.org" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete records…" }));
    const dialog = screen.getByRole("dialog", { name: "Delete example.org records?" });
    expect(within(dialog).getByText("Fri, Dec 11 · 2 records · 10m")).toBeTruthy();
    const allTime = await within(dialog).findByRole("checkbox", { name: /Also delete every example\.org record \(9 in all\)/ });
    fireEvent.click(allTime);
    expect(within(dialog).getByRole("button", { name: "Delete 9 records" })).toBeTruthy();
    fireEvent.click(allTime);
    fireEvent.click(within(dialog).getByRole("checkbox", { name: /Don't record example\.org from now on/ }));
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Delete 2 records" }));
    });
    expect(sourceActions.remove).toHaveBeenCalledWith(SITE_KEY, { allTime: false, exclude: true });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByText("Deleted 2 example.org records")).toBeTruthy();
  });

  it("leaves synced records to the device that recorded them", () => {
    renderPage(actions({
      deleteScope: () => buildClassificationSourceDeleteScope([record("remote", 0, { browserName: "Safari", siteDomain: "example.org", deviceId: "other-mac" })]),
    }));
    fireEvent.contextMenu(sourceRow("example.org"), { clientX: 320, clientY: 240 });
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete records…" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/1 record synced from another device stays/)).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Delete" })).toHaveProperty("disabled", true);
  });

  it("opens no menu without source actions", () => {
    renderPage();
    fireEvent.contextMenu(sourceRow("example.org"), { clientX: 320, clientY: 240 });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.queryByRole("button", { name: "Options for example.org" })).toBeNull();
  });
});
