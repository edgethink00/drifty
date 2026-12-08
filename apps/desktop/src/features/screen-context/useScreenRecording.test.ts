// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import type { ScreenCapturePreferences } from "@drifty/domain";
import { ScreenContextClient, type ScreenContextInvoke } from "./screenContextClient";
import { renderHook, waitFor } from "@testing-library/react";
import { requestScreenRecordingPermission, turnOnScreenRecordingAfterTrackingStarts, useScreenRecordingStartup } from "./useScreenRecording";
import { screenRecordingUsed } from "./screenRecordingSignals";

const LEASE = "a9db1b29-80fb-4104-9272-46e0845a4774";
const clients: ScreenContextClient[] = [];
afterEach(() => { clients.splice(0).forEach((client) => client.dispose()); screenRecordingUsed.set(false); window.localStorage.clear(); });

function fixture(notReadyTimes: number, initial: Partial<ScreenCapturePreferences> = {}, native: { granted?: boolean; configured?: boolean; general?: boolean } = {}) {
  let preferences: ScreenCapturePreferences = { enabled: false, replayEnabled: false, visibleTextEnabled: false, ocrEnabled: false, allowedApps: [], intervalSeconds: 10, ...initial };
  let refusals = notReadyTimes;
  const status = () => ({ preferences, preferencesInvalid: false, captureEnabled: preferences.enabled, helperInstalled: true, globalPaused: false,
    generalCaptureSupported: native.general ?? false, ocrSupported: true, supportedApps: [{ id: "textedit", name: "TextEdit" }], paused: false, running: false, preparing: false,
    accepted: 0, dropped: 0, lastFailure: null, lastAcceptedAtMs: null });
  const invoke = vi.fn<ScreenContextInvoke>(async (command, args) => {
    if (command === "screen_context_revoke_account") return;
    if (command === "screen_context_bind_account") return { leaseId: LEASE, value: { mode: "local", expiresAtMs: Date.now() + 900_000 } };
    if (command === "screen_context_get_status") return { leaseId: LEASE, value: status() };
    if (command === "screen_context_permission_status") return { granted: native.granted ?? false };
    if (command === "screen_context_request_permission") return { leaseId: LEASE, value: { granted: native.granted ?? false } };
    if (command === "screen_context_was_configured") return native.configured ?? false;
    if (command === "screen_context_configure") {
      if (refusals > 0) { refusals -= 1; throw "screen_context_tracker_not_ready"; }
      preferences = args?.preferences as ScreenCapturePreferences;
      return { leaseId: LEASE, value: status() };
    }
    throw new Error("unexpected command " + command);
  });
  const client = new ScreenContextClient(invoke, true); client.setAccount(null); clients.push(client);
  return { client, invoke, preferences: () => preferences };
}

it("saves the onboarding choice once the tracker is ready, retrying a not-ready start", async () => {
  const { client, invoke, preferences } = fixture(2);
  await turnOnScreenRecordingAfterTrackingStarts(client, 5, 1);
  expect(invoke.mock.calls.filter(([command]) => command === "screen_context_configure")).toHaveLength(3);
  expect(invoke.mock.calls.filter(([command]) => command === "screen_context_configure").slice(-1)[0]?.[1]).toMatchObject({ resume: true });
  expect(preferences()).toMatchObject({ enabled: true, replayEnabled: true, visibleTextEnabled: true, ocrEnabled: false, allowedApps: ["textedit"] });
});

it("gives up quietly when tracking never becomes ready, leaving recording off", async () => {
  const { client, preferences } = fixture(10);
  await turnOnScreenRecordingAfterTrackingStarts(client, 3, 1);
  expect(preferences().enabled).toBe(false);
});

it("leaves recording that is already on as it is", async () => {
  const { client, invoke } = fixture(0, { enabled: true, replayEnabled: true, allowedApps: ["textedit"] });
  await turnOnScreenRecordingAfterTrackingStarts(client, 3, 1);
  expect(invoke.mock.calls.some(([command]) => command === "screen_context_configure")).toBe(false);
});

it("turns recording on at startup after Drifty's Allow when macOS now allows it and it was never set up", async () => {
  const { client, preferences } = fixture(0, {}, { granted: true, configured: false });
  renderHook(() => useScreenRecordingStartup(client, { mac: true, trackingRunning: true }));
  await waitFor(() => expect(preferences().enabled).toBe(true));
  expect(screenRecordingUsed.get()).toBe(true);
});

it.each([false, true])("starts on a pre-existing macOS grant with configured=%s", async (configured) => {
  const { client, invoke, preferences } = fixture(0, {}, { granted: true, configured, general: true });
  renderHook(() => useScreenRecordingStartup(client, { mac: true, trackingRunning: true }));
  await waitFor(() => expect(preferences().enabled).toBe(true));
  expect(invoke.mock.calls.find(([command]) => command === "screen_context_get_status")?.[1]).toMatchObject({ passive: true });
  expect(invoke.mock.calls.filter(([command]) => command === "screen_context_configure")).toHaveLength(1);
  expect(invoke.mock.calls.some(([command]) => command === "screen_context_request_permission")).toBe(false);
});

it("picks up a grant from System Settings while tracking is already running", async () => {
  const permission = { granted: false };
  const { client, invoke, preferences } = fixture(0, {}, permission);
  renderHook(() => useScreenRecordingStartup(client, { mac: true, trackingRunning: true }));
  await waitFor(() => expect(invoke.mock.calls.filter(([command]) => command === "screen_context_permission_status")).toHaveLength(1));
  expect(preferences().enabled).toBe(false);
  permission.granted = true;
  window.dispatchEvent(new Event("focus"));
  await waitFor(() => expect(preferences().enabled).toBe(true));
  expect(invoke.mock.calls.some(([command]) => command === "screen_context_request_permission")).toBe(false);
});

it("shares one pending native permission request across entry points", async () => {
  const { client, invoke } = fixture(0, {}, { granted: true });
  const first = requestScreenRecordingPermission(client);
  const second = requestScreenRecordingPermission(client);
  expect(first).toBe(second);
  await expect(second).resolves.toBe(true);
  expect(invoke.mock.calls.filter(([command]) => command === "screen_context_request_permission")).toHaveLength(1);
});

it("does nothing without the permission, before tracking runs or on Windows", async () => {
  for (const [granted, mac, trackingRunning] of [[false, true, true], [true, true, false], [true, false, true]] as const) {
    const { client, invoke } = fixture(0, {}, { granted, configured: false });
    const view = renderHook(() => useScreenRecordingStartup(client, { mac, trackingRunning }));
    await waitFor(() => expect(invoke.mock.calls.some(([command]) => command === "screen_context_was_configured")).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(invoke.mock.calls.some(([command]) => command === "screen_context_configure")).toBe(false);
    view.unmount();
  }
});


it("starts native general recording with same-image OCR and no document allowlist", async () => {
  const { client, preferences } = fixture(0, {}, { general: true });
  await turnOnScreenRecordingAfterTrackingStarts(client, 1, 1);
  expect(preferences()).toMatchObject({ scope: "active_display_scene", enabled: true, replayEnabled: true,
    ocrEnabled: true, visibleTextEnabled: false, allowedApps: [] });
});

it("resumes a previously disabled Mac recorder with the OS grant and keeps its saved retention", async () => {
  const { client, invoke, preferences } = fixture(0, { enabled: false, replayEnabled: true, allowedApps: ["textedit"], retention: "week", maxStorageGb: 5 },
    { granted: true, configured: true, general: true });
  renderHook(() => useScreenRecordingStartup(client, { mac: true, trackingRunning: true }));
  await waitFor(() => expect(preferences().enabled).toBe(true));
  expect(preferences()).toMatchObject({ scope: "active_display_scene", replayEnabled: true, retention: "week", maxStorageGb: 5 });
  expect(invoke.mock.calls.find(([command]) => command === "screen_context_configure")?.[1]).toMatchObject({ resume: true });
});
