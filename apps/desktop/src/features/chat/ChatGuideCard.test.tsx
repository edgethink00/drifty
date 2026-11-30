// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocalizationTestProvider } from "../localization/LocalizationContext";
import { ChatGuideCard, type ChatAutomaticClose } from "./ChatGuideCard";

afterEach(() => cleanup());

const base: ChatAutomaticClose = { mode: "session", phase: null, enabledNow: false, quietHours: false, trackingPaused: false, onModeChange: vi.fn() };

describe("ChatGuideCard", () => {
  it.each([
    [{}, "Not active now: no focus session is running"],
    [{ phase: "focus", enabledNow: true }, "Active now"],
    [{ phase: "break" }, "Not active during the session break"],
    [{ mode: "always", enabledNow: true }, "Active now"],
    // A quiet hour or a paused tracker explains an inactive close before the session does.
    [{ quietHours: true }, "Not active during quiet hours"],
    [{ quietHours: true, trackingPaused: true }, "Not active while recording is paused"],
  ] as const)("says why Automatic close is or is not acting (%o)", (patch, status) => {
    render(<LocalizationTestProvider language="en"><ChatGuideCard guide="automatic_close" lang="en" automaticClose={{ ...base, ...patch }} onOpenGuide={vi.fn()} /></LocalizationTestProvider>);
    expect(screen.getByText(status)).toBeTruthy();
  });

  it("shows only the mode when Automatic close is off", () => {
    render(<LocalizationTestProvider language="en"><ChatGuideCard guide="automatic_close" lang="en" automaticClose={{ ...base, mode: "off" }} onOpenGuide={vi.fn()} /></LocalizationTestProvider>);
    expect(screen.queryByText(/active/i)).toBeNull();
    expect(screen.getByRole("button", { name: "View in Settings" })).toBeTruthy();
  });
});
