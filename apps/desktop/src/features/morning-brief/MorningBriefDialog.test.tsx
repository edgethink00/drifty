// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocalizationTestProvider } from "../localization/LocalizationContext";
import { previewBriefDay } from "./briefFixture";
import { MorningBriefDialog } from "./MorningBriefDialog";
import type { BriefState } from "./briefTypes";
import type { MorningBriefController } from "./useMorningBrief";

afterEach(() => cleanup());

function controller(state: Partial<BriefState>, overrides: Partial<MorningBriefController> = {}): MorningBriefController {
  const full: BriefState = { consent: null, introShownOn: null, days: [], attempts: null, ...state };
  return {
    available: true, provider: "codex", defaultOn: false, state: full, today: "2026-12-02", brief: full.days.find((day) => day.day === "2026-12-02") ?? null,
    running: false, error: null, autoOpen: null, firstOpenPending: false,
    earliestDay: "2026-11-19", runningDay: null, briefFor: (day) => full.days.find((entry) => entry.day === day) ?? null, errorFor: () => null, make: vi.fn(), reportPastDay: vi.fn(),
    enable: vi.fn(), later: vi.fn(), switchedOn: true, setEnabled: vi.fn(), retry: vi.fn(), markOpened: vi.fn(), setFeedback: vi.fn(), reportCopy: vi.fn(), reportWhy: vi.fn(),
    ...overrides,
  };
}

describe("morning brief dialog", () => {
  it("introduces what it reads and where it runs before it is turned on", () => {
    const brief = controller({});
    const onClose = vi.fn();
    render(<LocalizationTestProvider language="ko"><MorningBriefDialog controller={brief} onClose={onClose} /></LocalizationTestProvider>);
    expect(screen.getByText(/최근 3일의 Codex·Claude Code 대화/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "켜기" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "다음" }));
    expect(screen.getByText("이 컴퓨터에서 내 Codex로 만들어요")).toBeTruthy();
    expect(screen.getByText("Drifty 서버로는 아무것도 보내지 않아요")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "켜기" }));
    expect(brief.enable).toHaveBeenCalledTimes(1);
  });

  it("can be put off from the first step", () => {
    const brief = controller({});
    const onClose = vi.fn();
    render(<LocalizationTestProvider language="ko"><MorningBriefDialog controller={brief} onClose={onClose} /></LocalizationTestProvider>);
    fireEvent.click(screen.getByRole("button", { name: "나중에" }));
    expect(brief.later).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("asks for a signed-in CLI instead of offering to turn on without one", () => {
    render(<MorningBriefDialog controller={controller({}, { available: false, provider: null })} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("This needs Codex or Claude Code signed in on this computer.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Turn on" })).toBeNull();
  });

  it("shows yesterday beside today's work, opens a row in place for its evidence and records feedback", () => {
    const today = { ...previewBriefDay("2026-12-02", "2026-12-01"), done: [{ title: "Shipped the planner's watering reminders", threads: [], activity: [] }] };
    const brief = controller({ consent: "on", days: [today] });
    render(<MorningBriefDialog controller={brief} onClose={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "Yesterday and today" })).toBeTruthy();
    expect(screen.getByText("Shipped the planner's watering reminders")).toBeTruthy();
    const rows = screen.getAllByRole("button", { expanded: false });
    expect(rows[0].textContent).toContain("Write the reminder copy and test it on a real calendar");
    expect(brief.reportWhy).not.toHaveBeenCalled();
    fireEvent.click(rows[1]);
    expect(brief.reportWhy).toHaveBeenCalledWith(2);
    expect(screen.getByText("Which of A, B or C should we keep?")).toBeTruthy();
    // Folded rows keep their buttons out of reach, so the one open row offers the only feedback.
    fireEvent.click(screen.getByRole("button", { name: "Useful" }));
    expect(brief.setFeedback).toHaveBeenCalledWith("2026-12-02", 2, "useful");
    fireEvent.click(screen.getByRole("button", { name: "Copy standup" }));
    expect(brief.reportCopy).toHaveBeenCalledTimes(1);
    // Nothing to copy a prompt from, and turning the list off lives in Settings › Notifications only.
    expect(screen.queryByRole("button", { name: "Copy prompt" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Turn off" })).toBeNull();
  });

  it("keeps its header while the standup is being made", () => {
    render(<MorningBriefDialog controller={controller({ consent: "on" }, { running: true })} onClose={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "Yesterday and today" })).toBeTruthy();
    expect(screen.getByRole("status")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Copy standup" })).toBeNull();
  });

  it("says why the list could not be made and offers a retry", () => {
    const brief = controller({ consent: "on" }, { error: "authentication", errorFor: (day) => (day === "2026-12-02" ? "authentication" : null) });
    render(<MorningBriefDialog controller={brief} onClose={vi.fn()} />);
    expect(screen.getByText("Codex is signed out")).toBeTruthy();
    expect(screen.getByText("Sign in to Codex again in Terminal, then try again.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(brief.retry).toHaveBeenCalledTimes(1);
  });
});


describe("morning brief days", () => {
  const made = (day: string, sourceDay: string) => ({ ...previewBriefDay(day, sourceDay, "ko"), done: [{ title: sourceDay + "에 끝낸 일", threads: [], activity: [] }] });

  it("steps back to a day without a standup, which can be made from that morning", () => {
    const brief = controller({ consent: "on", days: [made("2026-12-02", "2026-12-01"), made("2026-11-30", "2026-11-29")] });
    render(<LocalizationTestProvider language="ko"><MorningBriefDialog controller={brief} onClose={vi.fn()} /></LocalizationTestProvider>);
    expect(screen.getByText("2026-12-01에 끝낸 일")).toBeTruthy();
    expect(screen.getByRole("button", { name: "다음 날" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "이전 날" }));
    expect(screen.getByText("아직 만들지 않았어요")).toBeTruthy();
    expect(brief.reportPastDay).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "만들기" }));
    expect(brief.make).toHaveBeenCalledWith("2026-12-01");
    // The arrow keys step too, and a day with a standup shows it.
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(screen.getByText("2026-11-29에 끝낸 일")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "오늘" }));
    expect(screen.getByText("2026-12-01에 끝낸 일")).toBeTruthy();
  });

  it("names the last recorded day when the day before had too little recorded", () => {
    const brief = controller({ consent: "on", days: [made("2026-12-02", "2026-11-28")] });
    render(<LocalizationTestProvider language="ko"><MorningBriefDialog controller={brief} onClose={vi.fn()} /></LocalizationTestProvider>);
    expect(screen.getByText(/^마지막 기록 · 11월 28일/)).toBeTruthy();
    expect(screen.getByText("11월 28일 한 일")).toBeTruthy();
  });
});

describe("morning brief dialog on by default", () => {
  it("opens straight to the list, with no note or switch of its own", () => {
    const today = previewBriefDay("2026-12-02", "2026-12-01", "ko");
    const brief = controller({ days: [today] }, { defaultOn: true, firstOpenPending: true, provider: "claude" });
    render(<LocalizationTestProvider language="ko"><MorningBriefDialog controller={brief} onClose={vi.fn()} /></LocalizationTestProvider>);
    expect(screen.getAllByText("알림 문구 쓰고 실제 캘린더에서 시험하기").length).toBeGreaterThan(0);
    expect(screen.queryByRole("note")).toBeNull();
    expect(screen.queryByRole("button", { name: "알겠어요" })).toBeNull();
    expect(screen.queryByRole("button", { name: "켜기" })).toBeNull();
    expect(screen.queryByRole("button", { name: "끄기" })).toBeNull();
  });

  it("closes on Escape", () => {
    const onClose = vi.fn();
    render(<MorningBriefDialog controller={controller({ days: [previewBriefDay("2026-12-02", "2026-12-01")] }, { defaultOn: true, firstOpenPending: true })} onClose={onClose} />);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
