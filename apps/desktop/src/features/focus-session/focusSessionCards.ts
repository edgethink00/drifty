import { formatLocalizedCompactDurationFromSeconds, formatStartOfDayOptionLabel, localeForDisplayLanguage } from "../../lib/formatting";
import type { CompanionPillMilestoneEvent } from "../companion/CompanionPillMoment";
import { splitCompanionSession, type CompanionMomentRange, type CompanionMomentSlice } from "../companion/companionMomentArt";
import type { DisplayLanguage } from "../localization/languagePreference";
import type { Translate } from "../localization/translate";
import { sessionPhases, type FocusSessionSummary } from "./focusSession";

function clockLabel(timestamp: number, language: DisplayLanguage): string {
  const date = new Date(timestamp);
  return formatStartOfDayOptionLabel(date.getHours() * 60 + date.getMinutes(), localeForDisplayLanguage(language));
}

/**
 * A pomodoro has started (owner review 2026-12-27): one match per round with
 * the first one lit, when it all ends, and End for a start by mistake.
 */
export function buildFocusStartCard(options: {
  readonly focusMinutes: number;
  readonly rounds: number;
  /** When the whole session ends. */
  readonly endsAt: number;
  readonly language: DisplayLanguage;
  readonly translate: Translate;
  readonly now?: number;
}): CompanionPillMilestoneEvent {
  const now = options.now ?? Date.now();
  return {
    kind: "milestone",
    id: "focus-start-" + now,
    milestoneKind: "session",
    tier: 1,
    title: options.translate("focus.card.startTitle"),
    subtitle: options.translate("focus.card.startBody", {
      minutes: options.focusMinutes, rounds: options.rounds, time: clockLabel(options.endsAt, options.language),
    }),
    destination: null,
    frame: "card",
    art: { kind: "match", rounds: options.rounds },
    choices: [{ id: "focusEnd", label: options.translate("focus.card.choiceEnd") }],
    generatedAt: new Date(now).toISOString(),
  };
}

/**
 * The Companion cards of a focus session (owner review 2026-11-19/20). The
 * menu bar and the title bar already show the time left and the round, so a
 * card only marks the change: a break is a teal card with its one choice,
 * Skip break; the next round is the same card in the accent with no choice.
 * The round dots are the only progress mark.
 */
export function buildFocusBreakCard(options: {
  readonly round: number;
  readonly rounds: number;
  readonly breakMinutes: number;
  /** When the break ends and the next round starts. */
  readonly endsAt: number;
  readonly language: DisplayLanguage;
  readonly translate: Translate;
  readonly now?: number;
}): CompanionPillMilestoneEvent {
  const now = options.now ?? Date.now();
  return {
    kind: "milestone",
    id: "focus-break-" + now,
    milestoneKind: "session",
    tier: 1,
    title: options.translate("focus.card.breakTitle", { minutes: options.breakMinutes }),
    subtitle: options.translate("focus.card.breakBody", { time: clockLabel(options.endsAt, options.language) }),
    destination: null,
    frame: "card",
    tone: "rest",
    progress: { done: options.round, total: options.rounds },
    choices: [{ id: "focusSkipBreak", label: options.translate("focus.card.choiceSkip") }],
    generatedAt: new Date(now).toISOString(),
  };
}

export function buildFocusRoundCard(options: {
  readonly round: number;
  readonly rounds: number;
  /** When this round ends. */
  readonly endsAt: number;
  readonly language: DisplayLanguage;
  readonly translate: Translate;
  readonly now?: number;
}): CompanionPillMilestoneEvent {
  const now = options.now ?? Date.now();
  return {
    kind: "milestone",
    id: "focus-round-" + now,
    milestoneKind: "session",
    tier: 1,
    title: options.translate("focus.card.roundTitle"),
    subtitle: options.translate("focus.card.roundBody", { round: options.round, rounds: options.rounds, time: clockLabel(options.endsAt, options.language) }),
    destination: null,
    frame: "card",
    progress: { done: options.round, total: options.rounds },
    generatedAt: new Date(now).toISOString(),
  };
}

/**
 * One line of result, the session drawn round by round (or in equal parts
 * without rounds), and "오늘 보기" as its one action. slices is null when the
 * record could not be read; the card then goes without its chart.
 */
export function buildFocusSummaryCard(done: FocusSessionSummary, language: DisplayLanguage, translate: Translate, slices: readonly CompanionMomentSlice[] | null = null, now = Date.now()): CompanionPillMilestoneEvent {
  const duration = (seconds: number) => formatLocalizedCompactDurationFromSeconds(Math.max(60, seconds), language);
  const elapsed = (done.endedAt - done.startedAt) / 1000;
  const total = duration(done.endedEarly ? elapsed : done.plannedSeconds);
  const focus = done.focusSeconds === null ? null : duration(done.focusSeconds);
  const parts = focus === null ? [] : [done.mode === "pomodoro" ? focus : translate("focus.card.doneFocus", { total: focus })];
  parts.push(done.mode === "pomodoro"
    ? translate("focus.card.doneRounds", { rounds: focusRounds(done).length })
    : done.endedEarly
      ? translate("focus.card.endedEarly", { elapsed: total })
      : translate("focus.card.doneSingle", { total }));
  if (done.alerts > 0) parts.push(translate("focus.card.doneAlerts", { count: done.alerts }));
  if (done.closes > 0) parts.push(translate("focus.card.doneCloses", { count: done.closes }));
  return {
    kind: "milestone",
    id: "focus-done-" + done.id,
    milestoneKind: "session",
    tier: done.endedEarly ? 1 : 2,
    title: translate("focus.card.doneTitle"),
    subtitle: parts.join(" · "),
    destination: "dashboard",
    frame: "card",
    art: slices?.some((slice) => slice.focus > 0 || slice.drift > 0)
      ? { kind: "session", numbered: done.mode === "pomodoro", slices }
      : null,
    statSeconds: done.focusSeconds,
    generatedAt: new Date(now).toISOString(),
  };
}

function focusRounds(done: FocusSessionSummary) {
  return sessionPhases(done.mode, done.anchorAt ?? done.startedAt, done.startedAt + done.plannedSeconds * 1000, done.endedAt, done.plan)
    .filter((phase) => phase.kind === "focus");
}

/** The parts the summary card draws: a pomodoro's focus rounds, or equal parts of a single session. */
export function focusSummaryRanges(done: FocusSessionSummary): CompanionMomentRange[] {
  if (done.mode !== "pomodoro") return splitCompanionSession(done.startedAt, done.endedAt);
  return focusRounds(done).map((phase) => ({ start: Math.max(phase.start, done.startedAt), end: Math.min(phase.end, done.endedAt) }));
}
