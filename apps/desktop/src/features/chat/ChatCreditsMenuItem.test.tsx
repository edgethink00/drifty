// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LocalizationTestProvider } from "../localization/LocalizationContext";
import { ChatCreditsMenuItem } from "./ChatCreditsMenuItem";
import { resetChatCreditsRowForTests } from "./ChatCreditsRow";

afterEach(() => {
  cleanup();
  resetChatCreditsRowForTests();
  window.localStorage.clear();
});

function status(remaining: number, granted: number, available = true) {
  return vi.fn(async () => ({ status: 200, data: {
    available, plan: available ? "active" : "locked", defaultModel: "sonnet",
    credits: { remaining, granted, renewsAt: "2026-11-15T09:00:00.000Z" }, models: [],
  } }));
}

function renderItem(invoke: ReturnType<typeof status>, { expectCredits = true, onOpen = vi.fn() } = {}) {
  render(
    <LocalizationTestProvider language="ko">
      <div role="menu"><ChatCreditsMenuItem accountKey="user-1" expectCredits={expectCredits} onOpen={onOpen} invoke={invoke} /></div>
    </LocalizationTestProvider>,
  );
  return onOpen;
}

describe("Drifty Cloud credits in the account menu", () => {
  it("shows the share left and opens Settings › Account", async () => {
    const onOpen = renderItem(status(742, 1000));
    await waitFor(() => expect(screen.getByText("74% 남음")).toBeTruthy());
    fireEvent.click(screen.getByRole("menuitem", { name: /Drifty Cloud 크레딧/ }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("never rounds a partly used grant to 100% or 0%", async () => {
    renderItem(status(999, 1000));
    await waitFor(() => expect(screen.getByText("99% 남음")).toBeTruthy());
    cleanup();
    resetChatCreditsRowForTests();
    window.localStorage.clear();
    renderItem(status(2, 1000));
    await waitFor(() => expect(screen.getByText("1% 남음")).toBeTruthy());
  });

  it("stays out of the menu when the plan has no Cloud chat", async () => {
    const invoke = status(0, 0, false);
    renderItem(invoke, { expectCredits: false });
    await waitFor(() => expect(invoke).toHaveBeenCalled());
    expect(screen.queryByRole("menuitem")).toBeNull();
    expect(screen.queryByRole("separator")).toBeNull();
  });
});
