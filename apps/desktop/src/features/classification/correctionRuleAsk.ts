import {
  classifyActivityDetailed,
  isBrowserActivity,
  type ActivityCategory,
  type ActivitySegment,
  type ClassificationRule,
  type ClassificationRuleInput,
  type ProductivityLabel,
} from "@drifty/domain";
import { classificationRuleTargetForSegment } from "./classificationCorrection";

/**
 * After a calendar correction, whether to offer a rule for the whole app or
 * site. A correction alone changes only its own records, so the next ones go
 * back to the AI.
 */
export type CorrectionRuleAskVariant = "panel" | "notice" | "switch";

export type CorrectionRuleAsk = {
  readonly key: string;
  readonly targetKind: ClassificationRuleInput["targetKind"];
  readonly targetValue: string;
  readonly name: string;
  readonly category: ActivityCategory;
  readonly productivity: ProductivityLabel;
  readonly segmentIds: readonly string[];
  /** The app already has a rule that says something else. */
  readonly replacesRule: boolean;
};

type CorrectedValues = {
  readonly segment: ActivitySegment;
  readonly category: ActivityCategory;
  readonly productivity: ProductivityLabel;
};

const STORAGE_KEY = "drifty.correctionRuleAsk.v1";
/** Used for many things, so one correction says little about the next visit. */
const MIXED_USE_CATEGORIES = new Set<ActivityCategory>(["communication", "social_media", "entertainment"]);
const MIXED_USE_NAMES = new Set(["chatgpt", "chatgpt.com", "claude", "claude.ai", "gemini.google.com", "google.com"]);
/** Sites the built-in rules leave to the AI because one visit can be work and the next leisure. */
const MIXED_USE_SITES = ["x.com", "twitter.com", "reddit.com", "linkedin.com", "facebook.com", "instagram.com", "threads.net", "threads.com", "tiktok.com", "youtube.com", "naver.com"];

export function correctionRuleAskFor(
  values: readonly CorrectedValues[],
  rules: readonly ClassificationRule[],
  declined: ReadonlySet<string> = readDeclinedCorrectionRules(),
): CorrectionRuleAsk | null {
  const total = secondsOf(values);
  // A block often mixes apps ("Hub, Aside and KakaoTalk"): ask about the one
  // that fills most of the corrected time, and only when it does.
  const lead = longestGroup(values, (item) => {
    const target = classificationRuleTargetForSegment(item.segment);
    return target ? targetKey(target) : null;
  });
  if (!lead || secondsOf(lead.items) * 2 < total) return null;
  const { key } = lead;
  const segment = lead.items[0]!.segment;
  const target = classificationRuleTargetForSegment(segment)!;
  const { category, productivity } = longestGroup(lead.items, (item) => `${item.category}:${item.productivity}`)!.items[0]!;
  if (category === "unknown" || declined.has(key) || isMixedUse(segment, target.targetKind)) return null;
  const rule = rules.find((item) => item.enabled && item.matchScope !== "detail" && targetKey(item) === key);
  if (rule && rule.category === category && rule.productivity === productivity) return null;
  return {
    key,
    ...target,
    name: target.targetKind === "site" ? target.targetValue : segment.appName.trim(),
    category,
    productivity,
    segmentIds: values.map((item) => item.segment.id),
    replacesRule: Boolean(rule),
  };
}

function secondsOf(values: readonly CorrectedValues[]): number {
  return values.reduce((sum, item) => sum + item.segment.durationSeconds, 0);
}

function longestGroup(values: readonly CorrectedValues[], keyOf: (item: CorrectedValues) => string | null) {
  const groups = new Map<string, CorrectedValues[]>();
  for (const item of values) {
    const key = keyOf(item);
    if (key) groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups].map(([key, items]) => ({ key, items })).sort((a, b) => secondsOf(b.items) - secondsOf(a.items))[0] ?? null;
}

/** Whether a calendar block is the app or site a rule would cover. */
export function isCorrectionRuleTarget(ask: CorrectionRuleAsk, item: { readonly appName: string; readonly bundleId?: string | null; readonly siteDomain?: string | null }): boolean {
  const site = item.siteDomain?.trim();
  const value = ask.targetKind === "site" ? site : site ? null : item.bundleId?.trim() || item.appName.trim();
  return value?.toLocaleLowerCase() === ask.targetValue.trim().toLocaleLowerCase();
}

export function correctionRuleInput(ask: CorrectionRuleAsk): ClassificationRuleInput {
  return {
    targetKind: ask.targetKind, targetValue: ask.targetValue, matchScope: "surface",
    detailKind: null, detailValue: null,
    category: ask.category, productivity: ask.productivity, enabled: true, confidence: 1,
  };
}

/** "Just this once" settles it for that app; letting the question pass does not. */
export function declineCorrectionRule(key: string): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...new Set([...readDeclinedCorrectionRules(), key])]));
  } catch { /* Without storage it may ask again. */ }
}

export function readDeclinedCorrectionRules(): ReadonlySet<string> {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "[]");
    return new Set(Array.isArray(stored) ? stored.filter((item): item is string => typeof item === "string") : []);
  } catch {
    return new Set();
  }
}

function isMixedUse(segment: ActivitySegment, kind: ClassificationRuleInput["targetKind"]): boolean {
  // A browser without a site is only the browser.
  if (kind === "app" && isBrowserActivity(segment)) return true;
  const name = (kind === "site" ? segment.siteDomain ?? "" : segment.appName).trim().toLocaleLowerCase().replace(/^www\./, "");
  if (MIXED_USE_NAMES.has(name)) return true;
  if (kind === "site" && MIXED_USE_SITES.some((site) => name === site || name.endsWith(`.${site}`))) return true;
  const { classification: _stored, ...unclassified } = segment;
  return MIXED_USE_CATEGORIES.has(classifyActivityDetailed(unclassified, { includeAiClassifications: false }).category);
}

function targetKey(target: { readonly targetKind: string; readonly targetValue: string }): string {
  return `${target.targetKind}:${target.targetValue.trim().toLocaleLowerCase()}`;
}

/** Review builds only: ?driftyPreview=1&correctionAsk=panel|notice|switch. */
export function correctionRuleAskVariant(): CorrectionRuleAskVariant | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  if (params.get("driftyPreview") !== "1") return null;
  const value = params.get("correctionAsk");
  return value === "panel" || value === "notice" || value === "switch" ? value : null;
}
