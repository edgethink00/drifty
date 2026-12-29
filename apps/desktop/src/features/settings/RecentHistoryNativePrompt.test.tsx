// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocalizationTestProvider } from "../localization/LocalizationContext";
import { loadDisplayLanguage } from "../localization/translate";
import { RecentHistoryNativePrompt } from "./RecentHistoryNativePrompt";
import { formatRecentHistoryPeriod, recentHistoryWindow } from "./recentHistoryWindow";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

const at = Date.parse("2026-12-26T12:17:14.900Z");
function props() {
  return { id: "selection", window: recentHistoryWindow(10, at), scope: "local" as "local" | "synced" | "unavailable",
    onConfirm: vi.fn().mockResolvedValue("deleted"), onRefresh: vi.fn().mockResolvedValue(undefined), onClose: vi.fn() };
}
const alerts = () => invoke.mock.calls.filter(([name]) => name === "recent_history_alert").map(([, args]) => args);
beforeEach(() => { invoke.mockReset().mockResolvedValue(false); });
afterEach(cleanup);

describe("recent history system alert", () => {
  it("names the choice and exact time, and deletes nothing when cancelled", async () => {
    const model = props();
    render(<LocalizationTestProvider language="ko"><RecentHistoryNativePrompt {...model} /></LocalizationTestProvider>);
    await waitFor(() => expect(model.onClose).toHaveBeenCalledTimes(1));
    expect(alerts()).toEqual([{ id: "selection", title: "최근 10분 기록을 삭제할까요?", body: `${formatRecentHistoryPeriod(model.window, "ko")}의 기록이\n영구 삭제됩니다.`,
      confirm: "삭제", dismiss: "취소", destructive: true }]);
    expect(model.onConfirm).not.toHaveBeenCalled();
  });

  it("keeps each end of a Korean range past midnight on its own line", async () => {
    // Local time, so the case holds in any time zone.
    const model = { ...props(), window: recentHistoryWindow(60, new Date(2026, 11, 27, 0, 49).getTime()) };
    render(<LocalizationTestProvider language="ko"><RecentHistoryNativePrompt {...model} /></LocalizationTestProvider>);
    await waitFor(() => expect(model.onClose).toHaveBeenCalledTimes(1));
    expect(alerts()[0].body).toBe("12월 26일 오후 11:49 ~\n12월 27일 오전 12:49의 기록이\n영구 삭제됩니다.");
  });

  it("deletes once, refreshes and closes without another alert", async () => {
    const model = props();
    invoke.mockResolvedValue(true);
    render(<RecentHistoryNativePrompt {...model} window={recentHistoryWindow(60, at)} scope="synced" />);
    await waitFor(() => expect(model.onClose).toHaveBeenCalledTimes(1));
    expect(alerts()).toHaveLength(1);
    expect(alerts()[0].title).toBe("Delete the last hour?");
    expect(alerts()[0].body).toContain("your other devices after they sync");
    expect(model.onConfirm).toHaveBeenCalledTimes(1);
    expect(model.onRefresh).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["unsupported", "Nothing was deleted", "Exact deletion is unavailable"],
    ["deviceUnsupported", "Nothing was deleted", "Update Drifty on your other computers"],
    [new Error("response lost"), "Deletion could not be confirmed", "Check your history"],
  ] as const)("explains %s without offering to delete again", async (outcome, title, body) => {
    const model = props();
    invoke.mockResolvedValueOnce(true);
    if (typeof outcome === "string") model.onConfirm.mockResolvedValueOnce(outcome);
    else model.onConfirm.mockRejectedValueOnce(outcome);
    render(<RecentHistoryNativePrompt {...model} scope="synced" />);
    await waitFor(() => expect(model.onClose).toHaveBeenCalledTimes(1));
    expect(alerts()).toHaveLength(2);
    expect(alerts()[1]).toMatchObject({ title, body: expect.stringContaining(body), confirm: null, dismiss: "Close" });
    expect(model.onRefresh).not.toHaveBeenCalled();
  });

  it("only explains when the sync setup cannot delete exactly", async () => {
    const model = { ...props(), scope: "unavailable" as const };
    render(<RecentHistoryNativePrompt {...model} />);
    await waitFor(() => expect(model.onClose).toHaveBeenCalledTimes(1));
    expect(alerts()).toEqual([expect.objectContaining({ title: "Nothing was deleted", confirm: null })]);
    expect(model.onConfirm).not.toHaveBeenCalled();
  });

  it("does not delete when the account scope changed while the alert was open", async () => {
    const model = props();
    let answer = (_: boolean) => {};
    invoke.mockImplementationOnce(() => new Promise<boolean>((resolve) => { answer = resolve; }));
    const { rerender } = render(<RecentHistoryNativePrompt {...model} />);
    rerender(<RecentHistoryNativePrompt {...model} scope="unavailable" />);
    answer(true);
    await waitFor(() => expect(model.onClose).toHaveBeenCalledTimes(1));
    expect(model.onConfirm).not.toHaveBeenCalled();
  });

  it("retries only the refresh after a completed deletion", async () => {
    const model = props();
    invoke.mockResolvedValue(true);
    model.onRefresh.mockRejectedValueOnce(new Error("refresh unavailable"));
    render(<RecentHistoryNativePrompt {...model} />);
    await waitFor(() => expect(model.onClose).toHaveBeenCalledTimes(1));
    expect(model.onConfirm).toHaveBeenCalledTimes(1);
    expect(model.onRefresh).toHaveBeenCalledTimes(2);
    expect(alerts()[1]).toMatchObject({ confirm: "Refresh view", destructive: false });
  });

  it("asks inside the app when the system alert cannot be shown", async () => {
    const model = props();
    invoke.mockRejectedValueOnce("recent_history_unavailable");
    render(<RecentHistoryNativePrompt {...model} />);
    expect(await screen.findByRole("dialog", { name: "Delete Recent History" })).toBeTruthy();
    expect(invoke).toHaveBeenCalledWith("app_reveal_main_window");
    expect(model.onConfirm).not.toHaveBeenCalled();
    expect(model.onClose).not.toHaveBeenCalled();
  });

  it.each(["ja", "pt-BR", "zh-Hans", "fr", "de"] as const)("is translated in %s", async (language) => {
    await loadDisplayLanguage(language);
    const model = props();
    render(<LocalizationTestProvider language={language}><RecentHistoryNativePrompt {...model} scope="synced" /></LocalizationTestProvider>);
    await waitFor(() => expect(model.onClose).toHaveBeenCalled());
    const [alert] = alerts();
    expect(alert.title).not.toBe("Delete the last 10 minutes?");
    expect(alert.body).not.toMatch(/\{\{|Activity from|other devices/);
    expect(alert.confirm).not.toBe("Delete");
  });

  it("shows minutes, adds dates past midnight and offsets when a clock hour repeats", () => {
    const period = (end: string, zone: string) => formatRecentHistoryPeriod(recentHistoryWindow(60, Date.parse(end)), "en", zone).replace(/\s/g, " ");
    expect(period("2026-12-26T12:17:14Z", "Asia/Seoul")).toBe("8:17 – 9:17 PM");
    expect(period("2026-12-26T15:05:00Z", "Asia/Seoul")).toMatch(/Dec 26.*11:05.*Dec 27.*12:05/);
    expect(period("2026-11-01T06:30:00Z", "America/New_York")).toMatch(/1:30.*GMT-4.*1:30.*GMT-5/);
  });
});
