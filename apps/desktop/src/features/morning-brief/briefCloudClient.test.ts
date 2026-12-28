import { describe, expect, it, vi } from "vitest";
import { BriefCloudError, briefCloudErrorCode, makeBriefWithCloud } from "./briefCloudClient";

const request = { briefId: "6f1c2a4e-1b2c-4d3e-8f9a-0b1c2d3e4f50", instructions: "Write the standup.", prompt: "Yesterday: Notes 90m" };

describe("Drifty Cloud briefing client", () => {
  it("sends only the run id, the instructions and the records, and returns the text", async () => {
    const invoke = vi.fn(async () => ({ data: { text: "{\"done\":[],\"next\":[]}", charged: 6, credits: { remaining: 994, granted: 1000, renewsAt: null } }, status: 200 }));
    await expect(makeBriefWithCloud(request, invoke)).resolves.toEqual({ text: "{\"done\":[],\"next\":[]}", charged: 6, remaining: 994 });
    expect(invoke).toHaveBeenCalledWith({ action: "make", ...request });
  });

  it("names each refusal the way the briefing shows it", () => {
    expect(briefCloudErrorCode({ code: "plan_required" }, 402)).toBe("plan");
    expect(briefCloudErrorCode({ code: "full_account_required" }, 403)).toBe("plan");
    expect(briefCloudErrorCode({ code: "sign_in_required" }, 401)).toBe("plan");
    expect(briefCloudErrorCode({ code: "credits_exhausted" }, 402)).toBe("credits");
    expect(briefCloudErrorCode({ code: "brief_daily_limit" }, 429)).toBe("rate_limited");
    expect(briefCloudErrorCode({ code: "model_unavailable" }, 502)).toBe("unavailable");
    // Not deployed yet, or no network: unavailable, never a plan problem.
    expect(briefCloudErrorCode(null, 404)).toBe("unavailable");
    expect(briefCloudErrorCode(null, 0)).toBe("unavailable");
  });

  it("throws the briefing's error code when it is refused or cannot be reached", async () => {
    await expect(makeBriefWithCloud(request, async () => ({ data: { code: "credits_exhausted" }, status: 402 }))).rejects.toEqual(new BriefCloudError("credits"));
    await expect(makeBriefWithCloud(request, async () => { throw new Error("offline"); })).rejects.toEqual(new BriefCloudError("unavailable"));
  });
});
