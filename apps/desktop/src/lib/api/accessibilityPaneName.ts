import { useSyncExternalStore } from "react";

import type { TranslationKey } from "../../features/localization/translations";

export type AccessibilityPane = "accessibility" | "deviceControl" | "protectionOverride";
let reportedPane: AccessibilityPane = "accessibility";
let limitedToSelectedApps = false;

export const accessibilityPaneTitleKey = {
  accessibility: "settings.permissions.accessibility",
  deviceControl: "settings.permissions.deviceControl",
  protectionOverride: "settings.permissions.protectionOverride",
} as const satisfies Record<AccessibilityPane, TranslationKey>;

export const accessibilityRecoveryKey = {
  accessibility: "onboarding.permissions.accessibilityRecoveryBody",
  deviceControl: "onboarding.permissions.deviceControlRecoveryBody",
  protectionOverride: "settings.permissions.protectionOverrideSteps",
} as const satisfies Record<AccessibilityPane, TranslationKey>;
const listeners = new Set<() => void>();

export function accessibilityPaneForVersion(major?: number | null, minor?: number | null): AccessibilityPane {
  if (major == null || major < 27) return "accessibility";
  if (major > 27 || (minor ?? 0) >= 3) return "protectionOverride";
  return "deviceControl";
}

export function rememberMacosMajorVersion(major?: number | null, minor?: number | null, limited = false): void {
  const pane = accessibilityPaneForVersion(major, minor);
  const partial = pane === "protectionOverride" && limited;
  if (pane === reportedPane && partial === limitedToSelectedApps) return;
  reportedPane = pane;
  limitedToSelectedApps = partial;
  for (const listener of listeners) listener();
}

export function accessibilityPaneIsDeviceControl(major?: number | null, minor?: number | null): boolean {
  return accessibilityPaneForVersion(major, minor) === "deviceControl";
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useAccessibilityPane(): AccessibilityPane {
  return useSyncExternalStore(subscribe, () => reportedPane, () => "accessibility");
}

export function useAccessibilityLimitedToSelectedApps(): boolean {
  return useSyncExternalStore(subscribe, () => limitedToSelectedApps, () => false);
}

/** Tests start from a status that has not arrived yet. */
export function resetReportedMacosMajorVersion(): void {
  rememberMacosMajorVersion(null);
}
