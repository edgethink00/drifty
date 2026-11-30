import { describe, expect, it } from "vitest";
import { sidebarAiStatusVisible } from "./sidebarAiStatus";

const AI_CARDS = ["ai", "upgrade", "trial", "trial-ended", "download", "preparing"];
const setup = { tone: "error", issueKind: null } as const;
const failure = { tone: "error", issueKind: "network" } as const;

describe("sidebarAiStatusVisible", () => {
  it("stays quiet while the connection works", () => {
    for (const tone of ["ok", "neutral"] as const) {
      for (const railCollapsed of [false, true]) {
        expect(sidebarAiStatusVisible({ tone, issueKind: null }, { railCollapsed, cardKind: null })).toBe(false);
      }
    }
  });

  it("lets setup and plan states follow the AI card, open or folded", () => {
    for (const cardKind of AI_CARDS) {
      expect(sidebarAiStatusVisible(setup, { railCollapsed: false, cardKind })).toBe(false);
      expect(sidebarAiStatusVisible(setup, { railCollapsed: true, cardKind })).toBe(false);
      expect(sidebarAiStatusVisible({ tone: "warning", issueKind: null }, { railCollapsed: true, cardKind })).toBe(false);
    }
  });

  it("keeps a quiet setup row and chip once the card is dismissed or another card shows", () => {
    for (const cardKind of [null, "tracker", "phone-app", "billing"]) {
      expect(sidebarAiStatusVisible(setup, { railCollapsed: false, cardKind })).toBe(true);
      expect(sidebarAiStatusVisible(setup, { railCollapsed: true, cardKind })).toBe(true);
    }
  });

  it("always keeps a real failure's rail chip and shows its row unless a recovery card says it", () => {
    for (const cardKind of AI_CARDS) {
      expect(sidebarAiStatusVisible(failure, { railCollapsed: true, cardKind })).toBe(true);
      expect(sidebarAiStatusVisible(failure, { railCollapsed: false, cardKind })).toBe(false);
    }
    expect(sidebarAiStatusVisible(failure, { railCollapsed: false, cardKind: null })).toBe(true);
    expect(sidebarAiStatusVisible({ tone: "warning", issueKind: "rate_limited" }, { railCollapsed: false, cardKind: "tracker" })).toBe(true);
  });
});
