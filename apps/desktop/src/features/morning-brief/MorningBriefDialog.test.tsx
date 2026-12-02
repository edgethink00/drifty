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
    available: true, provider: "codex", defaultOn: false, noticePending: false, state: full, today: "2026-12-02", brief: full.days.find((day) => day.day === "2026-12-02") ?? null,
    running: false, error: null, autoOpen: null,
    enable: vi.fn(), later: vi.fn(), turnOff: vi.fn(), retry: vi.fn(), dismissNotice: vi.fn(), markOpened: vi.fn(), setFeedback: vi.fn(), reportCopy: vi.fn(), reportWhy: vi.fn(),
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

  it("lists today's work beside the chosen task's evidence and records feedback", () => {
    const today = previewBriefDay("2026-12-02", "2026-12-01");
    const brief = controller({ consent: "on", days: [today] });
    render(<MorningBriefDialog controller={brief} onClose={vi.fn()} />);
    expect(screen.getAllByText("Write the reminder copy and test it on a real calendar").length).toBeGreaterThan(0);
    expect(screen.getByText("Left: the reminder copy and a test on a real calendar")).toBeTruthy();
    expect(brief.reportWhy).toHaveBeenCalledWith(1);
    fireEvent.click(screen.getAllByRole("listitem")[1].querySelector("button") as HTMLButtonElement);
    expect(brief.reportWhy).toHaveBeenCalledWith(2);
    fireEvent.click(screen.getByRole("button", { name: "Useful" }));
    expect(brief.setFeedback).toHaveBeenCalledWith("2026-12-02", 2, "useful");
    fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
    expect(brief.turnOff).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Turned off/)).toBeTruthy();
  });

  it("says when the list could not be made and offers a retry", () => {
    const brief = controller({ consent: "on" }, { error: "timeout" });
    render(<MorningBriefDialog controller={brief} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(brief.retry).toHaveBeenCalledTimes(1);
  });
});


describe("morning brief dialog on by default", () => {
  it("shows the list with a one-time note on what it read, and can be turned off there", () => {
    const today = previewBriefDay("2026-12-02", "2026-12-01", "ko");
    const brief = controller({ days: [today] }, { defaultOn: true, noticePending: true, provider: "claude" });
    render(<LocalizationTestProvider language="ko"><MorningBriefDialog controller={brief} onClose={vi.fn()} /></LocalizationTestProvider>);
    expect(screen.queryByRole("button", { name: "켜기" })).toBeNull();
    expect(screen.getAllByText("알림 문구 쓰고 실제 캘린더에서 시험하기").length).toBeGreaterThan(0);
    expect(screen.getByRole("note").textContent).toContain("최근 3일의 Claude Code 대화로, 이 컴퓨터에서 내 Claude Code가 만들었어요");
    fireEvent.click(screen.getByRole("button", { name: "알겠어요" }));
    expect(brief.dismissNotice).toHaveBeenCalledTimes(1);
  });

  it("counts closing the list as reading the note", () => {
    const onClose = vi.fn();
    const brief = controller({ days: [previewBriefDay("2026-12-02", "2026-12-01")] }, { defaultOn: true, noticePending: true });
    render(<MorningBriefDialog controller={brief} onClose={onClose} />);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(brief.dismissNotice).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("turns off from the note", () => {
    const brief = controller({ days: [previewBriefDay("2026-12-02", "2026-12-01")] }, { defaultOn: true, noticePending: true });
    render(<MorningBriefDialog controller={brief} onClose={vi.fn()} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Turn off" })[0]);
    expect(brief.turnOff).toHaveBeenCalledTimes(1);
  });
});

