// @vitest-environment jsdom

import { createClient } from "@supabase/supabase-js";
import * as Sentry from "@sentry/react";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createSentryBrowserOptions } from "./sentry";
import { createSentryBeforeSend } from "./sentryReportPolicy";

const PRIVATE_TEXT = "Morgan secret plan";
const DAY_MS = 24 * 60 * 60 * 1000;

// Runs the real SDK and Supabase integration; only the network is replaced.
const sent: Sentry.ErrorEvent[] = [];
let beforeSend = createSentryBeforeSend();

beforeAll(() => {
  vi.stubEnv("MODE", "production");
  vi.stubEnv("VITE_SENTRY_DSN", "https://public@example.ingest.sentry.io/1");
  Sentry.init({
    ...createSentryBrowserOptions(),
    beforeSend: (event, hint) => beforeSend(event, hint),
    transport: () => ({
      send: async ([, items]) => {
        sent.push(items[0][1] as Sentry.ErrorEvent);
        return {};
      },
      flush: async () => true,
    }),
  });
});

beforeEach(() => {
  sent.length = 0;
  beforeSend = createSentryBeforeSend();
});

afterAll(async () => {
  await Sentry.close();
  vi.unstubAllEnvs();
});

function supabaseAnswering(respond: () => Promise<Response>) {
  return createClient("https://project.supabase.co", "anon", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: respond },
  });
}

async function report(error: unknown) {
  Sentry.captureException(error);
  await Sentry.flush(1_000);
}

const exceptionText = () => sent.map((event) => event.exception?.values?.map(({ type, value }) => `${type}: ${value}`));

describe("interface error reports", () => {
  it("keeps the code of a server error and none of the server's text", async () => {
    const body = { message: `invalid input "${PRIVATE_TEXT}"`, details: PRIVATE_TEXT, hint: PRIVATE_TEXT, code: "22P02" };
    const client = supabaseAnswering(async () => Response.json(body, { status: 400 }));

    const { error } = await client.from("user_excluded_apps").upsert({ apps: [PRIVATE_TEXT] });
    await Sentry.flush(1_000);

    expect(error?.message).toContain(PRIVATE_TEXT);
    expect(exceptionText()).toEqual([["ServerError: Server request failed (22P02)"]]);
    expect(JSON.stringify(sent)).not.toContain("Morgan");
  });

  it("does not report a request that never reached the server", async () => {
    const client = supabaseAnswering(async () => { throw new TypeError("Load failed"); });

    const { error } = await client.from("profiles").insert({ handle: "morgan" });
    await Sentry.flush(1_000);

    expect(error?.message).toBe("TypeError: Load failed");
    expect(sent).toEqual([]);
  });

  it("reports a server failure that carries no code without its page text", async () => {
    const client = supabaseAnswering(async () => new Response(`<html>${PRIVATE_TEXT}</html>`, { status: 502 }));

    await client.from("profiles").insert({ handle: "morgan" });
    await Sentry.flush(1_000);

    expect(exceptionText()).toEqual([["ServerError: Server request failed"]]);
    expect(JSON.stringify(sent)).not.toMatch(/morgan/i);
  });

  it("sends neither the keys nor the values of a rejected object", async () => {
    await report({ [PRIVATE_TEXT]: 3, windows: [{ caption: PRIVATE_TEXT }], code: "E_LOAD" });

    expect(exceptionText()).toEqual([["RejectedObject: Rejected with an object (E_LOAD)"]]);
    expect(JSON.stringify(sent)).not.toContain("Morgan");
  });

  it("does not describe the element a rejected event came from", async () => {
    const image = document.createElement("img");
    image.alt = PRIVATE_TEXT;
    image.title = PRIVATE_TEXT;
    document.body.append(image);
    const rejected = await new Promise<Event>((resolve) => {
      image.addEventListener("error", resolve);
      image.dispatchEvent(new Event("error"));
    });

    await report(rejected);

    expect(exceptionText()).toEqual([["RejectedObject: Rejected with an object"]]);
    expect(JSON.stringify(sent)).not.toContain("Morgan");
  });

  it("removes addresses of other sites and keeps the app's own", async () => {
    await report("could not read https://docs.example.com/d/morgan-plan from http://127.0.0.1:1420/assets/app.js");

    expect(exceptionText()).toEqual([["Error: could not read [url] from http://127.0.0.1:1420/assets/app.js"]]);
  });

  it("hides quoted data and keeps the code named in an engine message", async () => {
    const failure = new SyntaxError(`Unexpected token 'M', "${PRIVATE_TEXT}"... is not valid JSON`);
    await report(Object.assign(failure, {
      cause: new Error(`Unexpected app state: {"caption":"say \\"${PRIVATE_TEXT}\\""}`),
    }));
    await report(new TypeError("undefined is not an object (evaluating 'row.segments')"));

    expect(JSON.stringify(sent)).not.toContain("Morgan");
    expect(exceptionText()[1]).toEqual(["TypeError: undefined is not an object (evaluating 'row.segments')"]);
  });

  it.each([["MacIntel", "macOS"], ["Win32", "Windows"]])("names the operating system on %s and sends no other context", async (platform, name) => {
    vi.stubGlobal("__TAURI_INTERNALS__", {});
    vi.spyOn(window.navigator, "platform", "get").mockReturnValue(platform);
    await report("failed");
    vi.restoreAllMocks();
    vi.unstubAllGlobals();

    expect(sent[0].contexts).toEqual({ os: { name } });
  });

  it("sends the same failure once a day and then says how often it repeated", async () => {
    let time = 0;
    beforeSend = createSentryBeforeSend({ now: () => time });
    for (let index = 0; index < 5; index += 1) await report("tracker stopped");
    expect(sent).toHaveLength(1);

    time = DAY_MS;
    await report("tracker stopped");
    expect(sent).toHaveLength(2);
    expect(sent[1].extra).toMatchObject({ unreportedRepeats: 4 });
  });

  it("stops at ten different failures a day and resumes the next day", async () => {
    let time = 0;
    beforeSend = createSentryBeforeSend({ now: () => time });
    for (let index = 0; index < 15; index += 1) await report(`failure ${index}`);
    expect(sent).toHaveLength(10);

    time = DAY_MS;
    await report("failure 14");
    expect(sent).toHaveLength(11);
    expect(sent[10].extra).toMatchObject({ unreportedRepeats: 1 });
  });
});
