// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocalizationTestProvider } from "../localization/LocalizationContext";
import type { AiConnectionIssueKind } from "./aiConnectionHealth";
import { AI_NOTICE_AUTO_FOLD_MS, AiConnectionNotice } from "./AiConnectionNotice";

function Notice({ issue, hidden = false, onOpenSettings = vi.fn() }: {
  readonly issue: AiConnectionIssueKind | null;
  readonly hidden?: boolean;
  readonly onOpenSettings?: () => void;
}) {
  return <LocalizationTestProvider language="en"><AiConnectionNotice issue={issue} hidden={hidden} onOpenSettings={onOpenSettings} /></LocalizationTestProvider>;
}

describe("AiConnectionNotice", () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("names the failure with its next step and opens AI settings, without a close button", () => {
    const onOpenSettings = vi.fn();
    render(<Notice issue="network" onOpenSettings={onOpenSettings} />);
    const notice = screen.getByRole("alert", { name: "AI classification paused" });
    expect(notice.closest(".floating-notice-stack")).toBeTruthy();
    expect(notice.dataset.noticeLane).toBe("persistent");
    expect(notice.textContent).toContain("Drifty could not reach your AI provider. Check your internet connection.");
    expect(within(notice).queryByRole("button", { name: /close|dismiss/i })).toBeNull();
    fireEvent.click(within(notice).getByRole("button", { name: "Review connection" }));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });

  it("asks for a new key when the provider rejects it", () => {
    render(<Notice issue="authentication" />);
    const notice = screen.getByRole("alert", { name: "AI classification stopped" });
    expect(within(notice).getByRole("button", { name: "Update key" })).toBeTruthy();
  });

  it("folds to its head and back, keeping its buttons out of reach while folded", () => {
    render(<Notice issue="credits" />);
    const notice = screen.getByRole("alert", { name: "AI classification stopped" });
    const fold = within(notice).getByRole("button", { name: "Collapse notice" });
    fireEvent.click(fold);
    expect(notice.classList.contains("is-folded")).toBe(true);
    expect(fold.getAttribute("aria-expanded")).toBe("false");
    expect((notice.querySelector(".notice-card__body") as HTMLElement).inert).toBe(true);
    fireEvent.click(within(notice).getByRole("button", { name: "Expand notice" }));
    expect(notice.classList.contains("is-folded")).toBe(false);
  });

  it("folds itself once read, and stays as the person leaves it after that", () => {
    vi.useFakeTimers();
    render(<Notice issue="network" />);
    const notice = screen.getByRole("alert", { name: "AI classification paused" });
    act(() => vi.advanceTimersByTime(AI_NOTICE_AUTO_FOLD_MS - 1));
    expect(notice.classList.contains("is-folded")).toBe(false);
    act(() => vi.advanceTimersByTime(1));
    expect(notice.classList.contains("is-folded")).toBe(true);
    fireEvent.click(within(notice).getByRole("button", { name: "Expand notice" }));
    act(() => vi.advanceTimersByTime(AI_NOTICE_AUTO_FOLD_MS * 3));
    expect(notice.classList.contains("is-folded")).toBe(false);
  });

  it("steps aside while Settings > AI connection is open and comes back after", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const { rerender } = render(<Notice issue="network" />);
    rerender(<Notice issue="network" hidden />);
    expect(screen.queryByRole("alert")).toBeNull();
    rerender(<Notice issue="network" />);
    expect(screen.getByRole("alert", { name: "AI classification paused" })).toBeTruthy();
  });

  it("leaves when the failure resolves and says classification resumed", () => {
    vi.useFakeTimers();
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const { rerender } = render(<Notice issue="network" />);
    rerender(<Notice issue={null} />);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("status", { name: "AI classification resumed" })).toBeTruthy();
    act(() => vi.advanceTimersByTime(5_000));
    expect(screen.queryByRole("status", { name: "AI classification resumed" })).toBeNull();
  });

  it("stays silent when nothing was announced", () => {
    const { rerender } = render(<Notice issue={null} />);
    rerender(<Notice issue={null} />);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
