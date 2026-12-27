// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocalizationTestProvider } from "../localization/LocalizationContext";
import { previewBriefDay } from "./briefFixture";
import { MorningBriefDialog } from "./MorningBriefDialog";
import { dayGrid, dayStops } from "./MorningBriefIntro";
import type { BriefRecord, BriefState } from "./briefTypes";
import type { MorningBriefController } from "./useMorningBrief";

afterEach(() => cleanup());

function controller(state: Partial<BriefState>, overrides: Partial<MorningBriefController> = {}): MorningBriefController {
  const full: BriefState = { consent: null, introShownOn: null, days: [], attempts: null, ...state };
  return {
    allowed: true, available: true, provider: "codex", defaultOn: false, state: full, today: "2026-12-02", brief: full.days.find((day) => day.day === "2026-12-02") ?? null,
    running: false, error: null, autoOpen: null, firstOpenPending: false, introducing: false, showBrief: vi.fn(), closed: vi.fn(),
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
    expect(screen.getByRole("dialog").textContent).toContain("내 Codex로 만들어요");
    expect(screen.getByRole("dialog").textContent).toContain("어제 기록과 최근 대화 일부를 내 Codex 계정으로 보내 만들어요. 브리핑 내용은 Drifty 서버로 보내지 않아요.");
    fireEvent.click(screen.getByRole("button", { name: "켜기" }));
    expect(brief.enable).toHaveBeenCalledTimes(1);
  });

  it("skips to the choice, never past it, and is put off from there", () => {
    const brief = controller({});
    const onClose = vi.fn();
    render(<LocalizationTestProvider language="ko"><MorningBriefDialog controller={brief} onClose={onClose} /></LocalizationTestProvider>);
    fireEvent.click(screen.getByRole("button", { name: "건너뛰기" }));
    expect(screen.getByRole("dialog").textContent).toContain("내 Codex로 만들어요");
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    expect(brief.later).toHaveBeenCalledTimes(1);
    expect(brief.setEnabled).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])("can be turned off from its last page (already on: %s)", (defaultOn) => {
    const brief = controller({}, { defaultOn, introducing: defaultOn });
    const onClose = vi.fn();
    render(<LocalizationTestProvider language="ko"><MorningBriefDialog controller={brief} onClose={onClose} /></LocalizationTestProvider>);
    expect(screen.queryByRole("button", { name: "사용 안 함" })).toBeNull();
    toChoice("다음");
    fireEvent.click(screen.getByRole("button", { name: "사용 안 함" }));
    expect(brief.setEnabled).toHaveBeenCalledWith(false);
    expect(brief.enable).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("draws the person's own yesterday, reading only this computer's records", () => {
    const at = (time: string) => new Date("2026-12-01T" + time + ":00").toISOString();
    const record: BriefRecord = {
      sourceDay: "2026-12-01", seconds: 8 * 3600, dayStartMinutes: 240, uses: [],
      dayRuns: [{ from: 540, to: 780, category: "workspace" }, { from: 840, to: 1080, category: "workspace" }],
      stretches: [{ app: "Figma", site: "", from: at("09:00"), to: at("13:00"), seconds: 4 * 3600 }],
    } as unknown as BriefRecord;
    const brief = controller({}, { recordFor: () => record });
    render(<MorningBriefDialog controller={brief} onClose={vi.fn()} />);
    expect(brief.readRecord).toHaveBeenCalledWith("2026-12-02");
    expect(screen.getByText("Figma")).toBeTruthy();
    expect(brief.make).not.toHaveBeenCalled();
    expect(brief.enable).not.toHaveBeenCalled();
  });

  it("says Drifty Cloud gets yesterday's records only", () => {
    render(<LocalizationTestProvider language="ko"><MorningBriefDialog controller={controller({}, { provider: "cloud" })} onClose={vi.fn()} /></LocalizationTestProvider>);
    toChoice("다음");
    expect(screen.getByRole("dialog").textContent).toContain("어제 기록만 보내고, 대화는 읽지 않아요. 브리핑을 열 때 크레딧으로 만들어요.");
    expect(screen.getByRole("button", { name: "켜기" })).toBeTruthy();
  });

  it("introduces a briefing that is already on once, leading to the briefing", () => {
    const brief = controller({}, { defaultOn: true, introducing: true });
    const onClose = vi.fn();
    render(<MorningBriefDialog controller={brief} onClose={onClose} />);
    expect(screen.getByRole("button", { name: "Skip" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Turn on" })).toBeNull();
    toChoice("Next");
    fireEvent.click(screen.getByRole("button", { name: "Show my briefing" }));
    expect(brief.showBrief).toHaveBeenCalledTimes(1);
    expect(brief.enable).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("asks for a signed-in CLI instead of offering to turn on without one", () => {
    render(<MorningBriefDialog controller={controller({}, { available: false, provider: null })} onClose={vi.fn()} />);
    toChoice("Next");
    expect(screen.getByRole("dialog").textContent).toContain("This needs Codex or Claude Code on this computer, or Drifty Cloud with a trial or Pro.");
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


describe("what the introduction carries into today", () => {
  const record = (stretches: BriefRecord["stretches"]): BriefRecord => ({ sourceDay: "2026-12-01", dayStartMinutes: 240, seconds: 0, uses: [], stretches, dayRuns: [{ from: 590, to: 670, category: "workspace" }] });
  const use = (app: string, from: string, to: string) => ({ app, site: "", seconds: 1800, from: `2026-12-01T${from}:00`, to: `2026-12-01T${to}:00` });

  it("names each place once, by where it last stopped, the latest first", () => {
    const stops = dayStops(record([use("Notes", "09:00", "10:00"), use("Figma", "11:00", "12:00"), use("Notes", "13:00", "14:30")]), 3);
    expect(stops.map((stop) => [stop.use.app, stop.minute])).toEqual([["Notes", 870], ["Figma", 720]]);
    expect(dayStops(record([]), 3)).toEqual([]);
  });

  it("names work by its title, leaving out what has none", () => {
    const stops = dayStops(record([{ ...use("Notes", "09:00", "10:00"), title: "Launch notes" }, use("Safari", "11:00", "12:00"), { ...use("Notes", "13:00", "14:00"), title: "Pricing" }]), 3);
    expect(stops.map((stop) => stop.use.title)).toEqual(["Pricing", "Launch notes"]);
  });

  it("cuts the day at every hour", () => {
    expect(dayGrid(record([]))).toEqual({ first: 9, hours: 3, tiles: [
      { hour: 0, from: 50, to: 60, category: "workspace" }, { hour: 1, from: 0, to: 60, category: "workspace" }, { hour: 2, from: 0, to: 10, category: "workspace" },
    ] });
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
    render(<MorningBriefDialog controller={controller({ days: [previewBriefDay("2026-12-02", "2026-12-01")] }, { defaultOn: true, firstOpenPending: true })} onClose={onClose} />);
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
