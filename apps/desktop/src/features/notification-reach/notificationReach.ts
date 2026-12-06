import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { openSystemSettingsPane } from "../../lib/api/systemSettingsClient";
import {
  readNativeNotificationAuthorization,
  requestNativeNotificationAuthorization,
  type NativeNotificationAuthorization,
} from "../../lib/api/nativeNotificationClient";
import type { DayReviewNotificationContent } from "../companion/dayReviewNotification";

/**
 * Where Drifty asks for macOS notification permission, so the evening Day Review reaches people
 * (review branch, 2026-12-06). On Mac 1.25, 127 of the 196 installs that tried to send a review were
 * refused: macOS asks the first time Drifty posts a notification, which is the evening review itself or
 * a drift alert, with nothing on screen saying what the notification is for.
 *
 * Three options for the owner to compare:
 * - "onboarding" (B): setup's Permissions step gets a Notifications row that asks macOS in place.
 * - "intro" (C): the intro's last card shows what tonight's notification will say, in the person's
 *   own numbers, and asks when Finish is pressed with "Evening summary" on.
 * - the missed-review card (D, alongside either): when notifications are off, the next visit to the
 *   main window shows the review macOS refused, once, with a way to turn notifications on.
 * macOS asks only once per app; after a refusal only System Settings can turn notifications on.
 */
export type NotificationAskPlacement = "onboarding" | "intro" | "none";

/** The option this build ships. Development review overrides it with ?notificationReach=. */
export const NOTIFICATION_ASK_PLACEMENT: NotificationAskPlacement = "intro";

const PLACEMENTS: readonly NotificationAskPlacement[] = ["onboarding", "intro", "none"];
const PERMISSIONS: readonly NativeNotificationAuthorization[] = ["authorized", "denied", "notDetermined"];
const MISSED_REVIEW_KEY = "drifty.notificationReach.missedReview";
const MISSED_REVIEW_DONE_KEY = "drifty.notificationReach.missedReviewDone";

function readStorage(key: string): string | null {
  try { return window.localStorage.getItem(key); } catch { return null; }
}
function writeStorage(key: string, value: string): void {
  try { window.localStorage.setItem(key, value); } catch { /* session only */ }
}

function reviewParams(): URLSearchParams | null {
  if (!import.meta.env.DEV || typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search);
}

export function notificationAskPlacement(): NotificationAskPlacement {
  const requested = reviewParams()?.get("notificationReach");
  return PLACEMENTS.find((placement) => placement === requested) ?? NOTIFICATION_ASK_PLACEMENT;
}

/**
 * Development review: ?notificationPermission=notDetermined|denied|authorized stands in for macOS in a
 * browser. The answer given in the stand-in permission window lasts until the page reloads, so a reload
 * replays the flow from the start.
 */
function previewPermissionSeed(): NativeNotificationAuthorization | null {
  const requested = reviewParams()?.get("notificationPermission");
  return PERMISSIONS.find((value) => value === requested) ?? null;
}

export function isNotificationPermissionPreview(): boolean {
  return previewPermissionSeed() !== null;
}

/* The stand-in permission window: one pending request at a time, answered by the preview alert. */
type PreviewPrompt = { readonly resolve: (value: NativeNotificationAuthorization) => void };
let previewPrompt: PreviewPrompt | null = null;
let previewPermission: NativeNotificationAuthorization | null = null;
const previewListeners = new Set<() => void>();
function publishPreview(): void { for (const listener of previewListeners) listener(); }
function subscribePreview(listener: () => void): () => void {
  previewListeners.add(listener);
  return () => { previewListeners.delete(listener); };
}
function currentPreviewPermission(): NativeNotificationAuthorization | null {
  previewPermission ??= previewPermissionSeed();
  return previewPermission;
}
function setPreviewPermission(value: NativeNotificationAuthorization): void {
  previewPermission = value;
  publishPreview();
}

export function usePreviewPermissionPrompt(): { readonly open: boolean; readonly answer: (allowed: boolean) => void } {
  const open = useSyncExternalStore(subscribePreview, () => previewPrompt !== null, () => false);
  const answer = useCallback((allowed: boolean) => {
    const prompt = previewPrompt;
    previewPrompt = null;
    const value: NativeNotificationAuthorization = allowed ? "authorized" : "denied";
    setPreviewPermission(value);
    prompt?.resolve(value);
  }, []);
  return { open, answer };
}

/**
 * Development review: what happens today at the review time, when macOS asks with nothing on screen
 * about it. The review page calls it to show the "before" moment.
 */
export function openPreviewPermissionPrompt(): Promise<NativeNotificationAuthorization> {
  if (currentPreviewPermission() !== "notDetermined") return Promise.resolve(currentPreviewPermission() ?? "unavailable");
  return new Promise((resolve) => { previewPrompt = { resolve }; publishPreview(); });
}

/** Opens the stand-in for System Settings › Notifications: in review, notifications come on after a moment. */
function previewOpenSettings(): void {
  window.setTimeout(() => setPreviewPermission("authorized"), 1_600);
}

/**
 * Drifty's macOS notification permission, re-read whenever Drifty comes forward (the person may have
 * changed it in System Settings). null until the first read; "unavailable" on Windows and outside the app.
 */
export function useNotificationPermission() {
  const preview = useSyncExternalStore(subscribePreview, currentPreviewPermission, () => null);
  const [native, setNative] = useState<NativeNotificationAuthorization | null>(null);
  useEffect(() => {
    if (preview) return undefined;
    let cancelled = false;
    const read = () => { void readNativeNotificationAuthorization().then((value) => { if (!cancelled) setNative(value); }); };
    read();
    window.addEventListener("focus", read);
    return () => { cancelled = true; window.removeEventListener("focus", read); };
  }, [preview]);

  /** Shows macOS's own question when it has not been answered; otherwise returns the answer. */
  const request = useCallback(async (): Promise<NativeNotificationAuthorization> => {
    const current = currentPreviewPermission();
    if (current) {
      if (current !== "notDetermined") return current;
      return new Promise((resolve) => { previewPrompt = { resolve }; publishPreview(); });
    }
    const value = await requestNativeNotificationAuthorization();
    setNative(value);
    return value;
  }, []);

  const openSettings = useCallback(() => {
    if (currentPreviewPermission()) { previewOpenSettings(); return; }
    void openSystemSettingsPane("notifications").catch(() => false);
  }, []);

  return { authorization: preview ?? native, request, openSettings };
}

/** A review macOS refused to show: what the notification would have said, kept for the main window. */
export type MissedDayReview = DayReviewNotificationContent & { readonly day: string; readonly missedAt: string };

export function recordMissedDayReview(day: string, content: DayReviewNotificationContent, now = new Date()): void {
  const review: MissedDayReview = { day, title: content.title, body: content.body, missedAt: now.toISOString() };
  writeStorage(MISSED_REVIEW_KEY, JSON.stringify(review));
}

export function readMissedDayReview(): MissedDayReview | null {
  const params = reviewParams();
  if (params?.get("missedReview") === "1") return PREVIEW_MISSED_REVIEW();
  const raw = readStorage(MISSED_REVIEW_KEY);
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<MissedDayReview>;
    if (typeof value.day !== "string" || typeof value.title !== "string" || typeof value.body !== "string" || typeof value.missedAt !== "string") return null;
    return value as MissedDayReview;
  } catch { return null; }
}

function PREVIEW_MISSED_REVIEW(): MissedDayReview {
  const missedAt = new Date();
  missedAt.setDate(missedAt.getDate() - 1);
  missedAt.setHours(20, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  const day = missedAt.getFullYear() + "-" + pad(missedAt.getMonth() + 1) + "-" + pad(missedAt.getDate());
  const ko = typeof navigator !== "undefined" && navigator.language.startsWith("ko");
  return ko
    ? { day, title: "오늘 3시간 12분 집중했어요.", body: "어제보다 38분 더 집중 · 가장 길게 집중한 건 오후 2:10부터 1시간 4분", missedAt: missedAt.toISOString() }
    : { day, title: "Focused for 3h 12m today.", body: "38m more focus than yesterday · Longest focus 1h 4m from 2:10 PM", missedAt: missedAt.toISOString() };
}

export function isMissedReviewCardDone(): boolean {
  return reviewParams()?.get("missedReview") !== "1" && readStorage(MISSED_REVIEW_DONE_KEY) === "1";
}
export function markMissedReviewCardDone(): void {
  if (reviewParams()?.get("missedReview") === "1") return;
  writeStorage(MISSED_REVIEW_DONE_KEY, "1");
}

/** The review card shows a refused review for two days at most: it is about the person's recent day. */
const MISSED_REVIEW_MAX_AGE_MS = 2 * 86_400_000;

export type MissedReviewCardInput = {
  readonly review: MissedDayReview | null;
  readonly authorization: NativeNotificationAuthorization | null;
  readonly dayReviewEnabled: boolean;
  readonly done: boolean;
  readonly now: Date;
};

/** Whether the main window's corner may show the refused review. The app still holds it while another card or dialog is up. */
export function missedReviewCardDue(input: MissedReviewCardInput): boolean {
  if (!input.review || input.done || !input.dayReviewEnabled) return false;
  if (input.authorization !== "denied") return false;
  const age = input.now.getTime() - Date.parse(input.review.missedAt);
  return Number.isFinite(age) && age >= 0 && age <= MISSED_REVIEW_MAX_AGE_MS;
}
