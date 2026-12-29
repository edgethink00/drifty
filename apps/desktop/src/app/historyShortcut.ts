/** ⌘[ and ⌘] step back and forward through the window's pages, as in Safari and Finder. */
export type HistoryShortcutDirection = "back" | "forward";

type HistoryShortcutKeyEvent = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey" | "isComposing">;

export function historyShortcutDirection(event: HistoryShortcutKeyEvent): HistoryShortcutDirection | null {
  if (!event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.isComposing) return null;
  if (event.key === "[") return "back";
  if (event.key === "]") return "forward";
  return null;
}

/** Alt+Left and Alt+Right on Windows, as in Explorer and browsers. */
export function windowsHistoryShortcutDirection(event: HistoryShortcutKeyEvent): HistoryShortcutDirection | null {
  if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing) return null;
  if (event.key === "ArrowLeft") return "back";
  if (event.key === "ArrowRight") return "forward";
  return null;
}

/** Text fields keep the keys, so editing shortcuts never turn into navigation. */
export function isEditableShortcutTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

