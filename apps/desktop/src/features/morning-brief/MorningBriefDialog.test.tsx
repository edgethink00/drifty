// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocalizationTestProvider } from "../localization/LocalizationContext";
import { previewBriefDay } from "./briefFixture";
import { MorningBriefDialog } from "./MorningBriefDialog";
import type { BriefRecord, BriefState } from "./briefTypes";
import type { MorningBriefController } from "./useMorningBrief";

afterEach(() => cleanup());

function controller(state: Partial<BriefState>, overrides: Partial<MorningBriefController> = {}): MorningBriefController {
  const full: BriefState = { consent: null, introShownOn: null, days: [], attempts: null, ...state };
  return {
    allowed: true, available: true, provider: "codex", state: full, today: "2026-12-02", brief: full.days.find((day) => day.day === "2026-12-02") ?? null,
    running: false, error: null, autoOpen: null,
    earliestDay: "2026-11-19", runningDay: null, reviewDay: null,
    briefFor: (day: string) => full.days.find((entry) => entry.day === day) ?? null, recordFor: () => null, readRecord: vi.fn(), progressFor: () => null, errorFor: () => null, make: vi.fn(), reportPastDay: vi.fn(),
    enable: vi.fn(), later: vi.fn(), switchedOn: true, setEnabled: vi.fn(), retry: vi.fn(), markOpened: vi.fn(), setFeedback: vi.fn(), reportCopy: vi.fn(), reportWhy: vi.fn(),
    ...overrides,
  };
}

/** The introduction's three pages, to the one that says what makes it and holds the choice. */
function toChoice(next: string) {
  for (let page = 0; page < 2; page += 1) fireEvent.click(screen.getByRole("button", { name: next }));
}

describe("morning brief dialog", () => {
  it("introduces what it reads and where it runs before it is turned on", () => {
    const brief = controller({});
    const onClose = vi.fn();
    render(<LocalizationTestProvider language="ko"><MorningBriefDialog controller={brief} onClose={onClose} /></LocalizationTestProvider>);
    // Nothing can be turned on before the page that says what is sent, and to whom.
    expect(screen.queryByRole("button", { name: "켜기" })).toBeNull();
    toChoice("다음");
    expect(screen.getByRole("dialog").textContent).toContain("지금은 연결된 내 Codex를 써요.");
    expect(screen.getByRole("dialog").textContent).toContain("어제 기록과 최근 대화 일부를 이 계정으로 보내고, 브리핑 내용은 drifty 서버로 보내지 않아요.");
    fireEvent.click(screen.getByRole("button", { name: "켜기" }));
    expect(brief.enable).toHaveBeenCalledTimes(1);
  });

  it("skips to the choice, never past it, and is put off from there", () => {
    const brief = controller({});
    const onClose = vi.fn();
    render(<LocalizationTestProvider language="ko"><MorningBriefDialog controller={brief} onClose={onClose} /></LocalizationTestProvider>);
    fireEvent.click(screen.getByRole("button", { name: "건너뛰기" }));
    expect(screen.getByRole("dialog").textContent).toContain("지금은 연결된 내 Codex를 써요.");
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    expect(brief.later).toHaveBeenCalledTimes(1);
    expect(brief.setEnabled).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("can be turned off from its last page", () => {
    const brief = controller({});
    const onClose = vi.fn();
    render(<LocalizationTestProvider language="ko"><MorningBriefDialog controller={brief} onClose={onClose} /></LocalizationTestProvider>);
    expect(screen.queryByRole("button", { name: "사용 안 함" })).toBeNull();
    toChoice("다음");
    fireEvent.click(screen.getByRole("button", { name: "사용 안 함" }));
    expect(brief.setEnabled).toHaveBeenCalledWith(false);
    expect(brief.enable).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows the same work as yesterday's summary and today's list, from an example", () => {
    const brief = controller({});
    render(<LocalizationTestProvider language="ko"><MorningBriefDialog controller={brief} onClose={vi.fn()} /></LocalizationTestProvider>);
    expect(screen.getByRole("heading", { name: "어제 한 일을 요약해요" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "다음" }));
    expect(screen.getByRole("heading", { name: "오늘 할 일을 정리해요" })).toBeTruthy();
    expect(brief.readRecord).not.toHaveBeenCalled();
    expect(brief.make).not.toHaveBeenCalled();
    expect(brief.enable).not.toHaveBeenCalled();
  });

  it.each([["codex", "Codex"], ["claude", "Claude Code"]] as const)("names both CLIs, and the one this computer uses (%s)", (provider, name) => {
    render(<LocalizationTestProvider language="ko"><MorningBriefDialog controller={controller({}, { provider })} onClose={vi.fn()} /></LocalizationTestProvider>);
    toChoice("다음");
    expect(screen.getByRole("heading", { name: /^Codex나 Claude.Code로 만들어요$/ })).toBeTruthy();
    expect(screen.getByRole("dialog").textContent).toContain(`지금은 연결된 내 ${name}를 써요.`);
  });

  it("says Drifty Cloud gets yesterday's records only", () => {
    render(<LocalizationTestProvider language="ko"><MorningBriefDialog controller={controller({}, { provider: "cloud" })} onClose={vi.fn()} /></LocalizationTestProvider>);
    toChoice("다음");
    expect(screen.getByRole("dialog").textContent).toContain("어제 기록만 보내고, 대화는 읽지 않아요. 브리핑을 열 때 크레딧으로 만들어요.");
    expect(screen.getByRole("button", { name: "켜기" })).toBeTruthy();
  });

  it("asks for a signed-in CLI instead of offering to turn on without one", () => {
    render(<MorningBriefDialog controller={controller({}, { available: false, provider: null })} onClose={vi.fn()} />);
    toChoice("Next");
    expect(screen.getByRole("dialog").textContent).toContain("This needs Codex or Claude Code, signed in on this computer.");
    expect(screen.queryByRole("button", { name: "Turn on" })).toBeNull();
  });

  it("shows yesterday beside today's work, opens a row in place for its evidence and records feedback", () => {
    const today = { ...previewBriefDay("2026-12-02", "2026-12-01"), done: [{ title: "Shipped the planner's watering reminders", threads: [], activity: [], screens: [{ app: "Xcode", site: "", title: "Planner", minutes: 50, lastAt: "2026-12-01T16:20:00" }] }] };
    const brief = controller({ consent: "on", days: [today] });
    render(<MorningBriefDialog controller={brief} onClose={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "Briefing for Wednesday, December 2" })).toBeTruthy();
    expect(screen.getByText("Shipped the planner's watering reminders")).toBeTruthy();
    // The rows of today's list (the title's date is a button too, for the month).
    const rows = screen.getAllByRole("button", { expanded: false }).filter((button) => button.classList.contains("mb-drawer__row"));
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
    expect(screen.getByRole("heading", { name: "Briefing for Wednesday, December 2" })).toBeTruthy();
    expect(screen.getByRole("status")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Copy standup" })).toBeNull();
  });

  it("steps back a morning, offers to make one that has no list, and comes back to today", () => {
    const brief = controller({ consent: "on", days: [previewBriefDay("2026-12-02", "2026-12-01")] });
    render(<MorningBriefDialog controller={brief} onClose={vi.fn()} />);
    expect((screen.getByRole("button", { name: "Show next day" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Show previous day" }));
    expect(screen.getByRole("heading", { name: /Tuesday, December 1/ })).toBeTruthy();
    expect(screen.getByText("Not made yet")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Make it" }));
    expect(brief.make).toHaveBeenCalledWith("2026-12-01");
    expect(brief.reportPastDay).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Today" }));
    expect(screen.getByRole("heading", { name: "Briefing for Wednesday, December 2" })).toBeTruthy();
  });

  it("says why the list could not be made and offers a retry", () => {
    const brief = controller({ consent: "on" }, { error: "authentication", errorFor: (day: string) => (day === "2026-12-02" ? "authentication" : null) });
    render(<MorningBriefDialog controller={brief} onClose={vi.fn()} />);
    expect(screen.getByText("Codex is signed out")).toBeTruthy();
    expect(screen.getByText("Sign in to Codex again in Terminal, then try again.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(brief.retry).toHaveBeenCalledTimes(1);
  });
});


describe("morning brief dialog once it is on", () => {
  it("opens straight to the list, with no note or switch of its own", () => {
    const today = previewBriefDay("2026-12-02", "2026-12-01", "ko");
    const brief = controller({ consent: "on", days: [today] }, { provider: "claude" });
    render(<LocalizationTestProvider language="ko"><MorningBriefDialog controller={brief} onClose={vi.fn()} /></LocalizationTestProvider>);
    expect(screen.getAllByText("알림 문구 쓰고 실제 캘린더에서 시험하기").length).toBeGreaterThan(0);
    expect(screen.queryByRole("note")).toBeNull();
    expect(screen.queryByRole("button", { name: "알겠어요" })).toBeNull();
    expect(screen.queryByRole("button", { name: "켜기" })).toBeNull();
    expect(screen.queryByRole("button", { name: "끄기" })).toBeNull();
  });

  it("makes today's standup again from the line at the end of the page, keeping it while that runs or fails", () => {
    const day = previewBriefDay("2026-12-02", "2026-12-01");
    const idle = controller({ consent: "on", days: [day] });
    const { unmount } = render(<MorningBriefDialog controller={idle} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Make again" }));
    expect(idle.retry).toHaveBeenCalledTimes(1);
    unmount();
    const running = render(<MorningBriefDialog controller={controller({ consent: "on", days: [day] }, { running: true })} onClose={vi.fn()} />);
    expect((screen.getByRole("button", { name: "Making again…" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Write the reminder copy and test it on a real calendar")).toBeTruthy();
    running.unmount();
    render(<MorningBriefDialog controller={controller({ consent: "on", days: [day] }, { error: "timeout" })} onClose={vi.fn()} />);
    expect(screen.getByText(/^Could not make it again · /)).toBeTruthy();
    expect(screen.getByText("Write the reminder copy and test it on a real calendar")).toBeTruthy();
  });

  it("closes on Escape", () => {
    const onClose = vi.fn();
    render(<MorningBriefDialog controller={controller({ consent: "on", days: [previewBriefDay("2026-12-02", "2026-12-01")] })} onClose={onClose} />);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("morning brief dialog before a list is made", () => {
  const record: BriefRecord = {
    sourceDay: "2026-12-01", dayStartMinutes: 240, dayRuns: [{ from: 600, to: 690, category: "workspace" }], seconds: 5400,
    uses: [{ app: "Keynote", site: "", seconds: 5400 }],
    stretches: [{ app: "Keynote", site: "", seconds: 5400, from: "2026-12-01T10:00:00", to: "2026-12-01T11:30:00" }],
  };

  it("reads the morning's record when it opens and says what making it reads", () => {
    const brief = controller({ consent: "on" }, { recordFor: (day: string) => (day === "2026-12-02" ? record : null) });
    render(<MorningBriefDialog controller={brief} onClose={vi.fn()} />);
    expect(brief.readRecord).toHaveBeenCalledWith("2026-12-02");
    expect(screen.getByText("Not made yet")).toBeTruthy();
    expect(screen.getByText(/recorded on December 1/)).toBeTruthy();
    expect(screen.getByText("Recent Codex conversations")).toBeTruthy();
    expect(screen.getByText("Keynote")).toBeTruthy();
  });

  it("reads the mornings before it once its own record is there, no further back than lists are kept", () => {
    const brief = controller({ consent: "on" }, { earliestDay: "2026-11-30", recordFor: () => record });
    render(<MorningBriefDialog controller={brief} onClose={vi.fn()} />);
    expect(vi.mocked(brief.readRecord).mock.calls.map(([day]) => day)).toEqual(["2026-12-02", "2026-12-01", "2026-11-30"]);
    cleanup();
    const unread = controller({ consent: "on" });
    render(<MorningBriefDialog controller={unread} onClose={vi.fn()} />);
    expect(vi.mocked(unread.readRecord).mock.calls.map(([day]) => day)).toEqual(["2026-12-02"]);
  });

  it("keeps the page steady while the next morning's record is read, then shows it is still reading", () => {
    vi.useFakeTimers();
    try {
      const brief = controller({ consent: "on" }, { recordFor: (day: string) => (day === "2026-12-02" ? record : null) });
      const { container } = render(<MorningBriefDialog controller={brief} onClose={vi.fn()} />);
      expect(screen.getByRole("dialog").dataset.stepped).toBeUndefined();
      fireEvent.click(screen.getByRole("button", { name: "Show previous day" }));
      expect(screen.getByRole("heading", { name: /Tuesday, December 1/ })).toBeTruthy();
      expect(screen.getByRole("dialog").dataset.stepped).toBe("true");
      expect(container.querySelector(".sb-ghost-ribbon")).toBeNull();
      expect(screen.getByText("Keynote")).toBeTruthy();
      act(() => { vi.advanceTimersByTime(300); });
      expect(container.querySelector(".sb-ghost-ribbon")).toBeTruthy();
      expect(screen.queryByText("Keynote")).toBeNull();
      // The line keeps its room, so the title and button stay where they were.
      expect(container.querySelector(".sb-wait .sb-reads")).toBeTruthy();
      // Stepping on while still reading does not bring the old record back.
      fireEvent.click(screen.getByRole("button", { name: "Show previous day" }));
      expect(container.querySelector(".sb-ghost-ribbon")).toBeTruthy();
      expect(screen.queryByText("Keynote")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("marks each step while the list is made", () => {
    const brief = controller({ consent: "on" }, {
      running: true, runningDay: "2026-12-02", recordFor: () => record,
      progressFor: () => ({ stage: "writing", record, threads: 4 }),
    });
    render(<MorningBriefDialog controller={brief} onClose={vi.fn()} />);
    expect(screen.getByText("Read December 1's record")).toBeTruthy();
    expect(screen.getByText("4 conversations")).toBeTruthy();
    expect(screen.getByText("Sort it out with your Codex").closest("li")?.getAttribute("data-status")).toBe("now");
  });
});
