// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  accessibilityPaneForVersion,
  rememberMacosMajorVersion,
  resetReportedMacosMajorVersion,
  useAccessibilityLimitedToSelectedApps,
  useAccessibilityPane,
} from "./accessibilityPaneName";

afterEach(resetReportedMacosMajorVersion);

describe("the System Settings permission pane", () => {
  it.each([
    [undefined, undefined, "accessibility"],
    [26, 6, "accessibility"],
    [27, undefined, "deviceControl"],
    [27, 0, "deviceControl"],
    [27, 2, "deviceControl"],
    [27, 3, "protectionOverride"],
    [28, 0, "protectionOverride"],
  ] as const)("maps macOS %s.%s to %s", (major, minor, pane) => {
    expect(accessibilityPaneForVersion(major, minor)).toBe(pane);
  });

  it("updates limited scope without changing the pane and clears it when upgraded", () => {
    const { result } = renderHook(() => [useAccessibilityPane(), useAccessibilityLimitedToSelectedApps()]);
    expect(result.current).toEqual(["accessibility", false]);
    act(() => rememberMacosMajorVersion(27, 3, true));
    expect(result.current).toEqual(["protectionOverride", true]);
    act(() => rememberMacosMajorVersion(27, 3, false));
    expect(result.current).toEqual(["protectionOverride", false]);
  });

  it("keeps the limit while access is missing, so a late tracker report is not shown as all apps", () => {
    const { result } = renderHook(() => useAccessibilityLimitedToSelectedApps());
    act(() => rememberMacosMajorVersion(27, 3, true));
    act(() => rememberMacosMajorVersion(27, 3));
    expect(result.current).toBe(true);
  });
});
