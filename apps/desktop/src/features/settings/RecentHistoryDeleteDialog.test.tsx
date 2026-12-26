// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocalizationTestProvider } from "../localization/LocalizationContext";
import { loadDisplayLanguage } from "../localization/translate";
import { RecentHistoryDeleteDialog } from "./RecentHistoryDeleteDialog";
import { formatRecentHistoryWindow, recentHistoryWindow } from "./recentHistoryWindow";

const frozen = recentHistoryWindow(60, Date.parse("2026-11-01T06:30:00.104Z"));
function props() {
  return { window: frozen, scope: "local" as const, onConfirm: vi.fn().mockResolvedValue("deleted"),
    onRefresh: vi.fn().mockResolvedValue(undefined), onClose: vi.fn() };
}
afterEach(cleanup);

describe("recent history confirmation", () => {
  it("shows the frozen range before any mutation, and cancel is safe", () => {
    const model = props();
    render(<RecentHistoryDeleteDialog {...model} />);
    expect(screen.getByText(formatRecentHistoryWindow(frozen, "en"))).toBeTruthy();
    expect(screen.getByText("This can't be undone.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(model.onClose).toHaveBeenCalledTimes(1);
    expect(model.onConfirm).not.toHaveBeenCalled();
  });

  it("does not retry a potentially committed write; failed refresh only retries refresh", async () => {
    const model = props();
    model.onRefresh.mockRejectedValueOnce(new Error("refresh unavailable"));
    render(<RecentHistoryDeleteDialog {...model} />);
    const confirm = screen.getByRole("button", { name: /delete permanently/i });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /delete permanently/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /refresh/i }));
    await waitFor(() => expect(model.onClose).toHaveBeenCalledTimes(1));
    expect(model.onConfirm).toHaveBeenCalledTimes(1);
    expect(model.onRefresh).toHaveBeenCalledTimes(2);
  });

  it("reports an unconfirmed write without claiming success or starting a refresh", async () => {
    const model = props();
    model.onConfirm.mockRejectedValueOnce(new Error("response lost"));
    render(<RecentHistoryDeleteDialog {...model} />);
    fireEvent.click(screen.getByRole("button", { name: /delete permanently/i }));
    expect((await screen.findByRole("alert")).textContent).toContain("Deletion could not be confirmed");
    expect(model.onRefresh).not.toHaveBeenCalled();
    expect(model.onClose).not.toHaveBeenCalled();
  });

  it.each([
    ["unsupported", "Exact deletion is unavailable for this sync setup."],
    ["deviceUnsupported", "Nothing was deleted. Update Drifty on your other computers"],
  ] as const)("explains a %s refusal and offers only Close", async (outcome, message) => {
    const model = props();
    model.onConfirm.mockResolvedValueOnce(outcome);
    render(<RecentHistoryDeleteDialog {...model} scope="synced" />);
    fireEvent.click(screen.getByRole("button", { name: /delete permanently/i }));
    expect(await screen.findByText(message, { exact: false })).toBeTruthy();
    expect(screen.queryByText("This can't be undone.", { exact: false })).toBeNull();
    expect(screen.queryByRole("button", { name: /delete permanently/i })).toBeNull();
    expect(model.onRefresh).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole("button", { name: "Close" }).slice(-1)[0]);
    expect(model.onClose).toHaveBeenCalledTimes(1);
  });

  it("waits for other devices to sync and never deletes when scope is unavailable", () => {
    const model = props();
    const { rerender } = render(<RecentHistoryDeleteDialog {...model} scope="synced" />);
    expect(screen.getByText(/Other devices apply it after syncing/)).toBeTruthy();
    rerender(<RecentHistoryDeleteDialog {...model} scope="unavailable" />);
    expect(screen.queryByRole("button", { name: /delete permanently/i })).toBeNull();
    expect(model.onConfirm).not.toHaveBeenCalled();
  });

  it.each(["en", "ko", "es", "ja", "pt-BR", "zh-Hans", "fr", "de"] as const)("has compatible date and scope copy in %s", async (language) => {
    await loadDisplayLanguage(language);
    render(<LocalizationTestProvider language={language}><RecentHistoryDeleteDialog {...props()} scope="synced" /></LocalizationTestProvider>);
    expect(screen.getByText(formatRecentHistoryWindow(frozen, language))).toBeTruthy();
    expect(screen.queryByText(/Other devices apply it after syncing/) !== null).toBe(language === "en");
    expect(screen.queryByText("This can't be undone.", {exact:false}) !== null).toBe(language === "en");
  });
});
