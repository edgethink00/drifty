import type { BriefConsent, BriefDay, BriefFeedback, BriefState } from "./briefTypes";

export const MORNING_BRIEF_STORAGE_KEY = "drifty.morningBrief.v1";
/** Lists are kept this many days, and the brief steps back as far. */
export const BRIEF_KEPT_DAYS = 14;
const KEPT_DAYS = BRIEF_KEPT_DAYS;
export const MAX_AUTOMATIC_ATTEMPTS = 2;

export const EMPTY_BRIEF_STATE: BriefState = { consent: null, introShownOn: null, days: [], attempts: null };

function isDay(value: unknown): value is BriefDay {
  if (!value || typeof value !== "object") return false;
  const day = value as Partial<BriefDay>;
  return typeof day.day === "string" && typeof day.sourceDay === "string" && Array.isArray(day.items)
    && (day.status === "ready" || day.status === "no_threads") && (day.provider === "codex" || day.provider === "claude" || day.provider === "cloud");
}

export function loadBriefState(storage: Pick<Storage, "getItem"> | null = globalThis.localStorage ?? null): BriefState {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(MORNING_BRIEF_STORAGE_KEY) ?? "null");
    if (!parsed || typeof parsed !== "object") return EMPTY_BRIEF_STATE;
    const raw = parsed as Record<string, unknown>;
    const consent: BriefConsent = raw.consent === "on" || raw.consent === "off" ? raw.consent : null;
    const attempts = raw.attempts && typeof raw.attempts === "object"
      && typeof (raw.attempts as { day?: unknown }).day === "string" && typeof (raw.attempts as { count?: unknown }).count === "number"
      ? raw.attempts as { day: string; count: number } : null;
    return {
      consent,
      introShownOn: typeof raw.introShownOn === "string" ? raw.introShownOn : null,
      days: Array.isArray(raw.days) ? raw.days.filter(isDay).slice(0, KEPT_DAYS) : [],
      attempts,
    };
  } catch {
    return EMPTY_BRIEF_STATE;
  }
}

/** Settings › Dev's old switch for the briefing, and Dev mode itself, which it needed (1.26). */
const BETA_KEY = "drifty.dev.morningBriefBeta";
const DEV_MODE_KEY = "drifty.dev.mode";

/**
 * Carries the choice made while the briefing was a Dev mode beta, once. A choice made with the beta
 * running stands, and a list opened there, which was on without a click, counts as one. Where the
 * beta had been switched off again, an earlier "on" is not taken up: the person is asked anew.
 */
export function adoptBriefBetaChoice(state: BriefState, storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null = globalThis.localStorage ?? null): BriefState {
  try {
    const beta = storage?.getItem(BETA_KEY) ?? null;
    if (!storage || beta === null) return state;
    const running = beta === "1" && storage.getItem(DEV_MODE_KEY) === "1";
    const raw = JSON.parse(storage.getItem(MORNING_BRIEF_STORAGE_KEY) ?? "null") as { firstOpened?: unknown } | null;
    const next: BriefState = running
      ? state.consent === null && raw?.firstOpened === true ? { ...state, consent: "on" } : state
      : state.consent === "on" ? { ...state, consent: null, introShownOn: null } : state;
    if (next !== state) saveBriefState(next, storage);
    storage.removeItem(BETA_KEY);
    return next;
  } catch {
    // Unreadable: nothing is taken as agreed.
    return state.consent === "on" ? { ...state, consent: null } : state;
  }
}

export function saveBriefState(state: BriefState, storage: Pick<Storage, "setItem"> | null = globalThis.localStorage ?? null): void {
  try {
    storage?.setItem(MORNING_BRIEF_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Without storage the list still shows for this session.
  }
}

export function briefForDay(state: BriefState, day: string): BriefDay | null {
  return state.days.find((entry) => entry.day === day) ?? null;
}

export function withBriefDay(state: BriefState, brief: BriefDay): BriefState {
  const others = state.days.filter((entry) => entry.day !== brief.day);
  return { ...state, days: [brief, ...others].sort((a, b) => b.day.localeCompare(a.day)).slice(0, KEPT_DAYS) };
}

export function withoutBriefDays(state: BriefState, days: readonly string[]): BriefState {
  return { ...state, days: state.days.filter((entry) => !days.includes(entry.day)) };
}

/**
 * Today's standup made again: it keeps when it was first seen and the person's marks on work
 * that comes back under the same title; positions move, so marks follow the titles.
 */
export function withRemade(previous: BriefDay | null, made: BriefDay): BriefDay {
  if (!previous || previous.day !== made.day) return made;
  const byTitle = new Map<string, BriefFeedback>();
  previous.items.forEach((item, index) => {
    const mark = previous.feedback[String(index + 1)];
    if (mark) byTitle.set(item.title, mark);
  });
  const feedback: Record<string, BriefFeedback> = {};
  made.items.forEach((item, index) => {
    const mark = byTitle.get(item.title);
    if (mark) feedback[String(index + 1)] = mark;
  });
  return { ...made, feedback, seenAt: previous.seenAt };
}

export function attemptsOn(state: BriefState, day: string): number {
  return state.attempts?.day === day ? state.attempts.count : 0;
}

export function withAttempt(state: BriefState, day: string): BriefState {
  return { ...state, attempts: { day, count: attemptsOn(state, day) + 1 } };
}

export function withFeedback(state: BriefState, day: string, position: number, feedback: BriefFeedback | null): BriefState {
  const brief = briefForDay(state, day);
  if (!brief) return state;
  const next = { ...brief.feedback };
  if (feedback) next[String(position)] = feedback;
  else delete next[String(position)];
  return withBriefDay(state, { ...brief, feedback: next });
}

export function withSeen(state: BriefState, day: string, at: string): BriefState {
  const brief = briefForDay(state, day);
  return brief && !brief.seenAt ? withBriefDay(state, { ...brief, seenAt: at }) : state;
}

