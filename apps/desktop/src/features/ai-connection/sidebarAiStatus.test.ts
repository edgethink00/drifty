import { describe, expect, it } from "vitest";
import { sidebarAiStatusVisible } from "./sidebarAiStatus";

describe("sidebarAiStatusVisible", () => {
  it("stays quiet while the connection works", () => {
    for (const tone of ["ok", "neutral"] as const) {
      expect(sidebarAiStatusVisible({ tone }, { railCollapsed: false, cardKind: null })).toBe(false);
      expect(sidebarAiStatusVisible({ tone }, { railCollapsed: true, cardKind: null })).toBe(false);
    }
  });

  it("shows errors, warnings and setup when no AI card says it", () => {
    expect(sidebarAiStatusVisible({ tone: "error" }, { railCollapsed: false, cardKind: null })).toBe(true);
    expect(sidebarAiStatusVisible({ tone: "warning" }, { railCollapsed: false, cardKind: "tracker" })).toBe(true);
    expect(sidebarAiStatusVisible({ tone: "error" }, { railCollapsed: false, cardKind: "phone-app" })).toBe(true);
    expect(sidebarAiStatusVisible({ tone: "error" }, { railCollapsed: false, cardKind: "billing" })).toBe(true);
  });

  it("steps aside for an AI card in the open sidebar but keeps the rail chip", () => {
    for (const cardKind of ["ai", "upgrade", "trial", "trial-ended", "download", "preparing"]) {
      expect(sidebarAiStatusVisible({ tone: "error" }, { railCollapsed: false, cardKind })).toBe(false);
      expect(sidebarAiStatusVisible({ tone: "error" }, { railCollapsed: true, cardKind })).toBe(true);
    }
  });
});
