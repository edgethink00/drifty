// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ captureSentryException: vi.fn(() => true) }));
vi.mock("../lib/observability/sentryClient", () => mocks);

import { ScreenErrorBoundary } from "./ScreenErrorBoundary";

let failure: Error | null = null;
let draws = 0;

function Page({ name }: { readonly name: string }) {
  draws += 1;
  if (failure) throw failure;
  return <p>{name} page</p>;
}

function App({ tab, onGoToday }: { readonly tab: string; readonly onGoToday?: () => void }) {
  return (
    <>
      <nav>Sidebar</nav>
      <ScreenErrorBoundary screen={tab} resetKey={tab} onGoToday={onGoToday}><Page name={tab} /></ScreenErrorBoundary>
    </>
  );
}

const retry = () => fireEvent.click(screen.getByRole("button", { name: "Retry" }));

beforeEach(() => {
  failure = null;
  draws = 0;
  mocks.captureSentryException.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ScreenErrorBoundary", () => {
  it("replaces only the failed screen and reports the error once", () => {
    failure = new TypeError("bad row");
    render(<App tab="projects" />);

    expect(screen.getByText("Sidebar")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("This screen couldn’t be shown");
    expect(screen.queryByText(/bad row/)).toBeNull();
    expect(mocks.captureSentryException).toHaveBeenCalledTimes(1);
    expect(mocks.captureSentryException).toHaveBeenCalledWith(failure, expect.objectContaining({
      tags: { surface: "app", phase: "react_render", screen: "projects" },
    }));
  });

  it("does not draw a failed screen again by itself", () => {
    vi.useFakeTimers();
    try {
      failure = new Error("always");
      const view = render(<App tab="projects" />);
      const drawn = draws;
      vi.advanceTimersByTime(600_000);
      // The app around it keeps rendering every second while it records.
      for (let i = 0; i < 20; i += 1) view.rerender(<App tab="projects" />);
      expect(draws).toBe(drawn);
    } finally {
      vi.useRealTimers();
    }
  });

  it("recovers with Retry once the cause is gone", () => {
    failure = new Error("once");
    render(<App tab="projects" />);
    failure = null;
    retry();
    expect(screen.getByText("projects page")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says so when Retry fails again, without reporting the same failure twice", () => {
    failure = new Error("always");
    render(<App tab="projects" />);
    retry();
    retry();
    expect(screen.getByRole("alert")).toHaveTextContent("The same problem happened again.");
    expect(mocks.captureSentryException).toHaveBeenCalledTimes(1);
  });

  it("recovers by going to another screen and back", () => {
    failure = new Error("once");
    const view = render(<App tab="projects" />);
    failure = null;
    view.rerender(<App tab="history" />);
    expect(screen.getByText("history page")).toBeInTheDocument();
    view.rerender(<App tab="projects" />);
    expect(screen.getByText("projects page")).toBeInTheDocument();
  });

  it("reports a failure that comes back after the screen worked, and starts from the first message", () => {
    failure = new Error("same");
    const view = render(<App tab="projects" />);
    failure = null;
    retry();
    failure = new Error("same");
    view.rerender(<App tab="projects" />);
    expect(mocks.captureSentryException).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("alert")).not.toHaveTextContent("The same problem happened again.");
  });

  it("offers a way back to today only when given one", () => {
    failure = new Error("old day");
    const onGoToday = vi.fn();
    const view = render(<App tab="dashboard" />);
    expect(screen.queryByRole("button", { name: "Go to today" })).toBeNull();
    view.rerender(<App tab="dashboard" onGoToday={onGoToday} />);
    fireEvent.click(screen.getByRole("button", { name: "Go to today" }));
    expect(onGoToday).toHaveBeenCalledTimes(1);
  });
});
