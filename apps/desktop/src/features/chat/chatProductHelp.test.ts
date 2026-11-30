// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { INTERVENTION_LEDGER_STORAGE_KEY } from "../companion/interventionLedger";
import { answerChatProductIntent, chatProductIntent } from "./chatProductHelp";

const now = new Date("2026-11-30T06:00:00Z");
const inactiveSession = { mode: "session", phase: null, enabledNow: false, quietHours: false, trackingPaused: false } as const;

afterEach(() => localStorage.clear());

describe("local Chat product help", () => {
  it.each([
    ["내 활동 기록을 내보낼 수 있어?", "export_records"],
    ["기록을 어떻게 내보내?", "export_records"],
    ["펫이 인스타 릴스 탭을 닫아?", "automatic_close"],
    ["내 설정으로 지금 릴스가 닫혀?", "automatic_close_status"],
    ["왜 방금 릴스가 안 닫혔어?", "reels_close_reason"],
    ["최근 자동 닫기 실패 이유", "automatic_close_reason"],
    ["어제 릴스 얼마나 봤어?", undefined],
    ["지난달 기록을 요약해서 내보내줘", undefined],
  ])("recognizes only the product request in %s", (question, intent) => {
    expect(chatProductIntent(question, "ko")).toBe(intent);
  });

  it("opens the existing export dialog before choosing a period or format", () => {
    const result = answerChatProductIntent("export_records", "ko", undefined, now);
    expect(result.guide).toBe("export_records");
    expect(result.answer).toContain("CSV 또는 JSON");
  });

  it("answers from the effective mode and keeps quiet hours and session pauses distinct", () => {
    expect(answerChatProductIntent("automatic_close_status", "ko", inactiveSession, now).answer).toContain("지금은 집중 세션이 없어");
    expect(answerChatProductIntent("automatic_close_status", "en", { ...inactiveSession, quietHours: true }, now).answer).toContain("Quiet hours");
    expect(answerChatProductIntent("automatic_close_status", "en", { ...inactiveSession, trackingPaused: true }, now).answer).toContain("Tracking is paused");
    expect(answerChatProductIntent("automatic_close_status", "en", { ...inactiveSession, mode: "off" }, now).answer).toContain("**off**");
  });

  it("uses only a recent generic failure and never attributes it to a named tab", () => {
    const entry = { id: "qa", recordedAt: "2026-11-30T05:59:00Z", kind: "extreme_nudge_result", result: "not_applied", reason: "pet_target_changed" };
    localStorage.setItem(INTERVENTION_LEDGER_STORAGE_KEY, JSON.stringify([entry]));
    expect(answerChatProductIntent("automatic_close_reason", "ko", inactiveSession, now).answer).toContain("닫으려던 탭이나 앱이 바뀌어");
    expect(answerChatProductIntent("reels_close_reason", "ko", inactiveSession, now).answer).toContain("그때 닫히지 않은 이유는 확인할 수 없어요");
    expect(answerChatProductIntent("automatic_close_reason", "ko", inactiveSession, new Date("2026-11-30T06:10:00Z")).answer).toContain("그때 닫히지 않은 이유는 확인할 수 없어요");
    localStorage.setItem(INTERVENTION_LEDGER_STORAGE_KEY, JSON.stringify([entry, { ...entry, id: "later", result: "applied" }]));
    expect(answerChatProductIntent("automatic_close_reason", "ko", inactiveSession, now).answer).toContain("그때 닫히지 않은 이유는 확인할 수 없어요");
  });
});
