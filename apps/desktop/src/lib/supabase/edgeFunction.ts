import { invoke, isTauri } from "@tauri-apps/api/core";
import { FunctionsFetchError, FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "./client";

type EdgeClientInvokeOptions = {
  body?: unknown;
  signal?: AbortSignal;
  timeout?: number;
  headers?: Record<string, string>;
};

type EdgeClient = {
  readonly functions: {
    invoke<T>(name: string, options?: EdgeClientInvokeOptions): Promise<{ data: T | null; error: unknown }>;
  };
};

export type EdgeFunctionInvokeOptions = {
  readonly body: unknown;
  readonly signal?: AbortSignal;
  readonly timeout?: number;
  /** Send this session's token instead of the client's current one. */
  readonly accessToken?: string;
};

type NativeResponse = {
  readonly status: number;
  readonly body: string;
  readonly contentType?: string;
  readonly retryAfter?: string;
};

const NATIVE_DEFAULT_TIMEOUT_MS = 120_000;

/**
 * Call an Edge Function the way `client.functions.invoke` does, with the same
 * `{ data, error }` result. In the desktop app the request goes through native
 * HTTP: a WebView fetch to the functions origin is cross-origin, so every call
 * was preceded by a CORS preflight that Supabase bills as a second invocation.
 * Other clients (tests, the browser preview) keep the SDK path.
 */
export async function invokeEdgeFunction<T = unknown>(
  client: EdgeClient | null | undefined,
  name: string,
  options: EdgeFunctionInvokeOptions,
): Promise<{ data: T | null; error: unknown }> {
  if (!client) return { data: null, error: new FunctionsFetchError(new Error("Supabase is not configured.")) };
  if (!supabase || (client as unknown) !== supabase || !isTauri()) {
    return client.functions.invoke<T>(name, {
      body: options.body,
      ...(options.signal ? { signal: options.signal } : {}),
      ...(options.timeout ? { timeout: options.timeout } : {}),
      ...(options.accessToken ? { headers: { Authorization: `Bearer ${options.accessToken}` } } : {}),
    });
  }
  return invokeNative<T>(name, options);
}

async function invokeNative<T>(name: string, options: EdgeFunctionInvokeOptions): Promise<{ data: T | null; error: unknown }> {
  try {
    options.signal?.throwIfAborted();
    const token = options.accessToken ?? (await supabase!.auth.getSession()).data.session?.access_token;
    options.signal?.throwIfAborted();
    const supabaseUrl = String(import.meta.env.VITE_SUPABASE_URL ?? "").replace(/\/+$/, "");
    const anonKey = String(import.meta.env.VITE_SUPABASE_ANON_KEY ?? "");
    const request = invoke<NativeResponse>("cloud_sync_http_post", {
      request: {
        url: `${supabaseUrl}/functions/v1/${name}`,
        // Without a session the SDK sends the public key as the bearer; keep that.
        bearerToken: token || anonKey,
        apikey: anonKey,
        bodyJson: options.body ?? {},
        timeoutMs: options.timeout ?? NATIVE_DEFAULT_TIMEOUT_MS,
      },
    });
    const response = await raceAbort(request, options.signal);
    const headers = new Headers();
    if (response.contentType) headers.set("Content-Type", response.contentType);
    if (response.retryAfter) headers.set("Retry-After", response.retryAfter);
    if (response.status < 200 || response.status >= 300) {
      return { data: null, error: new FunctionsHttpError(new Response(response.body, { status: response.status, headers })) };
    }
    return { data: parseBody(response.body, response.contentType) as T, error: null };
  } catch (error) {
    return { data: null, error: new FunctionsFetchError(error) };
  }
}

function parseBody(body: string, contentType: string | undefined): unknown {
  const type = (contentType ?? "").split(";")[0].trim().toLowerCase();
  if (type === "application/json" || type.endsWith("+json")) return body ? JSON.parse(body) : null;
  return body;
}

function raceAbort<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return promise;
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
    if (signal.aborted) return onAbort();
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

