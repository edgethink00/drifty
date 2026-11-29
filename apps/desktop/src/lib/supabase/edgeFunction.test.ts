import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FunctionsFetchError, FunctionsHttpError } from "@supabase/supabase-js";

const mocks = vi.hoisted(() => ({
  isTauri: vi.fn(() => true),
  invoke: vi.fn(),
  getSession: vi.fn(async () => ({ data: { session: { access_token: "session-token" } } })),
  sdkInvoke: vi.fn(async () => ({ data: { via: "sdk" }, error: null })),
}));

vi.mock("@tauri-apps/api/core", () => ({ isTauri: mocks.isTauri, invoke: mocks.invoke }));
vi.mock("./client", () => ({
  supabase: { auth: { getSession: mocks.getSession }, functions: { invoke: mocks.sdkInvoke } },
}));

import { supabase } from "./client";
import { invokeEdgeFunction } from "./edgeFunction";

describe("invokeEdgeFunction", () => {
  beforeEach(() => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://project.supabase.co/");
    vi.stubEnv("VITE_SUPABASE_ANON_KEY", "anon-key");
    mocks.isTauri.mockReturnValue(true);
    mocks.invoke.mockReset();
    mocks.sdkInvoke.mockClear();
  });
  afterEach(() => vi.unstubAllEnvs());

  it("sends the desktop app's calls through native HTTP, so no CORS preflight is billed", async () => {
    mocks.invoke.mockResolvedValue({ status: 200, body: "{\"quote\":1}", contentType: "application/json; charset=utf-8" });
    const result = await invokeEdgeFunction(supabase, "create-polar-checkout", { body: { action: "quote" }, timeout: 30_000 });
    expect(result).toEqual({ data: { quote: 1 }, error: null });
    expect(mocks.sdkInvoke).not.toHaveBeenCalled();
    expect(mocks.invoke).toHaveBeenCalledWith("cloud_sync_http_post", { request: {
      url: "https://project.supabase.co/functions/v1/create-polar-checkout",
      bearerToken: "session-token", apikey: "anon-key", bodyJson: { action: "quote" }, timeoutMs: 30_000,
    } });
  });

  it("returns HTTP failures in the SDK's shape, keeping the JSON body and Retry-After", async () => {
    mocks.invoke.mockResolvedValue({ status: 429, body: "{\"error\":\"quota\",\"errorType\":\"quota\"}", contentType: "application/json", retryAfter: "30" });
    const { data, error } = await invokeEdgeFunction(supabase, "classify-activity", { body: {} });
    expect(data).toBeNull();
    expect(error).toBeInstanceOf(FunctionsHttpError);
    const context = (error as FunctionsHttpError).context as Response;
    expect(context.status).toBe(429);
    expect(context.headers.get("Retry-After")).toBe("30");
    expect(await context.json()).toEqual({ error: "quota", errorType: "quota" });
  });

  it("returns transport failures and aborts as fetch errors without throwing", async () => {
    mocks.invoke.mockRejectedValueOnce("connection refused");
    expect((await invokeEdgeFunction(supabase, "friend-invite", { body: {} })).error).toBeInstanceOf(FunctionsFetchError);

    mocks.invoke.mockReturnValueOnce(new Promise(() => {}));
    const controller = new AbortController();
    const pending = invokeEdgeFunction(supabase, "friend-invite", { body: {}, signal: controller.signal });
    controller.abort();
    expect((await pending).error).toBeInstanceOf(FunctionsFetchError);
  });

  it("uses a caller's own session token when one is given", async () => {
    mocks.getSession.mockClear();
    mocks.invoke.mockResolvedValue({ status: 200, body: "plain", contentType: "text/plain" });
    const result = await invokeEdgeFunction(supabase, "classify-activity", { body: {}, accessToken: "owner-token" });
    expect(result.data).toBe("plain");
    expect(mocks.invoke.mock.calls[0][1].request.bearerToken).toBe("owner-token");
    expect(mocks.getSession).not.toHaveBeenCalled();
  });

  it("keeps the SDK path outside the desktop app and for other clients", async () => {
    mocks.isTauri.mockReturnValue(false);
    await invokeEdgeFunction(supabase, "friend-invite", { body: { action: "read" }, timeout: 20_000, accessToken: "t" });
    expect(mocks.sdkInvoke).toHaveBeenCalledWith("friend-invite", { body: { action: "read" }, timeout: 20_000, headers: { Authorization: "Bearer t" } });

    mocks.isTauri.mockReturnValue(true);
    const other = { functions: { invoke: vi.fn(async () => ({ data: null, error: null })) } };
    await invokeEdgeFunction(other, "friend-invite", { body: {} });
    expect(other.functions.invoke).toHaveBeenCalledWith("friend-invite", { body: {} });
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
});

