// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_LOCAL_AI_SETUP, type LocalAiSetupState } from "../settings/localAiSetup";
import { MANAGED_LOCAL_AI_FALLBACK_CATALOG } from "../settings/managedLocalAiCatalog";

const { invokeMock, state } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  state: { catalog: [] as unknown[] },
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));
vi.mock("../../lib/analytics/posthogClient", () => ({ capturePostHogEvent: vi.fn() }));

import { LocalAiOfferDialog } from "./LocalAiOfferDialog";

const notInstalled = { state: "not_installed", selectedModelId: null, installedModels: [], baseUrl: null, model: null, message: "", artifactDir: null, progress: null };

/** An 8 GB computer: the light model fits, the rest are tight or too large. */
function catalogFor(fits: readonly string[]) {
  return MANAGED_LOCAL_AI_FALLBACK_CATALOG.map((model, index) => ({
    ...model, recommended: index === 0 && fits[0] === "good", fit: fits[index],
  }));
}

function renderDialog() {
  const handlers = { onDismiss: vi.fn(), onSeeAllModels: vi.fn() };
  let setup: LocalAiSetupState = DEFAULT_LOCAL_AI_SETUP;
  function Harness() {
    const [current, setCurrent] = useState<LocalAiSetupState>({ ...DEFAULT_LOCAL_AI_SETUP, provider: "managed_local", driftyRoute: "cloud" });
    setup = current;
    return <LocalAiOfferDialog open unclassifiedSeconds={2700} onLocalAiSetupChange={setCurrent} {...handlers} />;
  }
  render(<Harness />);
  return { ...handlers, setup: () => setup };
}

describe("LocalAiOfferDialog", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    invokeMock.mockImplementation((command: string) => {
      if (command === "managed_ai_catalog") return Promise.resolve(state.catalog);
      if (command === "managed_ai_status") return Promise.resolve(notInstalled);
      if (command === "managed_ai_install") return new Promise(() => undefined);
      return Promise.resolve(null);
    });
  });
  afterEach(() => cleanup());

  it("offers the model that fits this computer and starts it on Local AI in one step", async () => {
    state.catalog = catalogFor(["good", "tight", "insufficient", "insufficient"]);
    const view = renderDialog();

    expect(await screen.findByText("Qwen 3.5 2B")).toBeTruthy();
    expect(screen.getByText("Fits this computer")).toBeTruthy();
    expect(screen.getByText(/Download ~1\.4 GB/)).toBeTruthy();
    expect(screen.getByText(/today's 45m/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Start download" }));

    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("managed_ai_install", { modelId: "drifty-qwen3-5-2b-economy" }));
    expect(view.setup()).toMatchObject({ provider: "managed_local", driftyRoute: "local", managedLocalModelId: "drifty-qwen3-5-2b-economy" });
    expect(view.onDismiss).toHaveBeenCalledTimes(1);
  });

  it("points to AI settings when no local model can run here", async () => {
    state.catalog = catalogFor(["insufficient", "insufficient", "insufficient", "insufficient"]);
    const view = renderDialog();

    expect(await screen.findByText(/doesn't have enough memory/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Start download" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open AI settings" }));
    expect(view.onSeeAllModels).toHaveBeenCalledTimes(1);
    expect(invokeMock).not.toHaveBeenCalledWith("managed_ai_install", expect.anything());
  });
});
