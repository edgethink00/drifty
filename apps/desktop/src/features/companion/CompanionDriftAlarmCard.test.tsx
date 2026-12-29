// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildDriftAlarmEvent, type DriftAlarmEvent } from "./driftAlarmEvent";
import { CompanionDriftAlarmCard, toCompanionDriftAlarmMoment } from "./CompanionDriftAlarmCard";

afterEach(cleanup);

function alarm() {
  return buildDriftAlarmEvent({
    id: "compact-drift",
    contextLabel: "youtube.com",
    driftDurationSeconds: 300,
    preservedFocusStrikeSeconds: 900,
    generatedAt: new Date().toISOString(),
    focusTargets: [{
      targetId: "app:xcode",
      label: "Xcode",
      detail: "Coding session",
      appName: "Xcode",
      bundleId: "com.apple.dt.Xcode",
      siteDomain: null,
      siteTitle: null,
      iconSrc: null,
    }],
  });
}

describe("CompanionDriftAlarmCard", () => {
  it("maps the alarm into the compact Companion decision contract", () => {
    expect(toCompanionDriftAlarmMoment(alarm())).toEqual(expect.objectContaining({
      kind: "driftAlarm",
      mode: "drift",
      returnTargetId: "app:xcode",
      returnLabel: "Back to Xcode",
      breakLabel: "Take a break",
      correctionLabel: "Not a drift",
    }));
  });

  it("keeps all decision actions on the compact non-modal card", () => {
    const onAction = vi.fn();
    const onDismiss = vi.fn();
    const { container } = render(
      <CompanionDriftAlarmCard
        event={alarm()}
        onAction={onAction}
        onDismiss={onDismiss}
        onOpenDashboard={vi.fn()}
      />,
    );

    expect(screen.getByRole("alertdialog", { name: "Let's get you back in flow" })).toBeTruthy();
    expect(container.querySelector(".drift-alarm-backdrop")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back to Xcode" }));
    expect(onAction).toHaveBeenCalledWith({ type: "return_to_focus", targetId: "app:xcode" });

    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onDismiss).toHaveBeenCalledWith("explicit");
  });

  it("replaces the decision row with one learning acknowledgement", () => {
    const onAction = vi.fn();
    const onDismiss = vi.fn();
    const baseAlarm = alarm();
    render(
      <CompanionDriftAlarmCard
        event={{ ...baseAlarm, correctionStatus: "acknowledged" }}
        onAction={onAction}
        onDismiss={onDismiss}
        onOpenDashboard={vi.fn()}
      />,
    );

    expect(screen.getByRole("status").textContent).toContain("Learning signal added");
    expect(screen.getByRole("status").textContent).toContain("Similar decisions will now weigh this as not drift.");
    expect(document.querySelector(".drift-feedback__signal")).toBeNull();
    expect(document.querySelector(".drift-feedback__subtitle")?.textContent).toBe("Similar decisions will now weigh this as not drift.");
    expect(screen.queryByRole("button", { name: "Not a drift" })).toBeNull();
    expect(screen.getByRole("button", { name: "Dismiss" })).toBeTruthy();
  });

  it("keeps the copy-editor preview readable but removes its fake actions from keyboard input", () => {
    const { container } = render(
      <CompanionDriftAlarmCard
        event={alarm()}
        isPreview
        onAction={vi.fn()}
        onDismiss={vi.fn()}
        onOpenDashboard={vi.fn()}
      />,
    );

    expect(screen.getByRole("group", {
      name: "Let's get you back in flow 5 minutes on youtube.com",
    })).toBeTruthy();
    expect(container.querySelector(".pill")?.hasAttribute("inert")).toBe(true);
  });

  it("shows the drifting place's icon on a drift only, and the app's icon on the way back", () => {
    const icon = "data:image/png;base64,AAAA";
    const event = { ...alarm(), sourceIconSrc: icon };
    const { container, rerender } = render(
      <CompanionDriftAlarmCard event={event} onAction={vi.fn()} onDismiss={vi.fn()} onOpenDashboard={vi.fn()} />,
    );
    expect(container.querySelectorAll(".card__sub .card__icon")).toHaveLength(1);
    expect(container.querySelector<HTMLElement>(".pill")?.dataset.driftMode).toBe("drift");

    rerender(
      <CompanionDriftAlarmCard event={{ ...event, mode: "break_return", breakReturn: { breakDurationLabel: "5m", pausedFromLabel: "Xcode", nextFocusLabel: "Xcode" } } as DriftAlarmEvent} onAction={vi.fn()} onDismiss={vi.fn()} onOpenDashboard={vi.fn()} />,
    );
    expect(container.querySelector(".card__sub .card__icon")).toBeNull();
    expect(container.querySelector<HTMLElement>(".pill")?.dataset.driftMode).toBe("break_return");
  });
});
