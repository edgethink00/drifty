import { startFocusSession } from "./focusSession";

/**
 * Dev-server design review only: how the focus timer sits on the collapsed
 * macOS rail when the window has no title band. "current" is what ships.
 */
export const RAIL_FOCUS_TIMER_VARIANTS = ["current", "ring", "stack", "dial", "twoline", "time"] as const;

export type RailFocusTimerVariant = (typeof RAIL_FOCUS_TIMER_VARIANTS)[number];

export function resolveRailFocusTimerVariant(
  search = typeof window === "undefined" ? "" : window.location.search,
  isDev = import.meta.env.DEV,
): RailFocusTimerVariant {
  if (!isDev) return "current";
  const candidate = new URLSearchParams(search).get("railFocusVariant");
  return (RAIL_FOCUS_TIMER_VARIANTS as readonly string[]).includes(candidate ?? "")
    ? (candidate as RailFocusTimerVariant)
    : "current";
}

const REVIEW_SCENARIOS = {
  // Round 3 of 4 with 7:23 left, as in the reported screenshot.
  pomo: { mode: "pomodoro", minutes: 25, elapsedMs: (77 * 60 + 37) * 1000 },
  break: { mode: "pomodoro", minutes: 25, elapsedMs: 26 * 60 * 1000 },
  plain: { mode: "single", minutes: 60, elapsedMs: 15 * 60 * 1000 },
  long: { mode: "single", minutes: 120, elapsedMs: (36 * 60 + 15) * 1000 },
} as const;

/**
 * Dev-server design review only (?railFocusReview=pomo|break|plain|long):
 * opens the window without a title band, on the collapsed rail, with sample
 * data and a session running at a fixed point, so a review link shows the
 * timer as reported. Runs before the app reads its settings.
 */
export function seedRailFocusReview(
  search = typeof window === "undefined" ? "" : window.location.search,
  isDev = import.meta.env.DEV,
): void {
  if (!isDev) return;
  const scenario = new URLSearchParams(search).get("railFocusReview");
  if (!scenario || !(scenario in REVIEW_SCENARIOS)) return;
  const plan = REVIEW_SCENARIOS[scenario as keyof typeof REVIEW_SCENARIOS];
  try {
    window.localStorage.setItem("drifty.preview", "1");
    window.localStorage.setItem("drifty.dev.mode", "1");
    window.localStorage.setItem("drifty.dev.sidebarOnlyLayoutBeta", "1");
    window.localStorage.setItem("drifty.dev.teamsBeta", "1");
    window.localStorage.setItem("drifty.sidebar.collapsed", "1");
  } catch {
    return;
  }
  startFocusSession({ mode: plan.mode, minutes: plan.minutes, now: Date.now() - plan.elapsedMs });
}
