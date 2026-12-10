/**
 * Drifty's Qwen 3.5 4B classifier adapters answer every activity with the
 * same written confidence, so the drift alarm's confidence gate never opens on
 * them. The probability of the first token of each result's "intent" value is
 * an informative signal instead: when it is at least 0.9 for a non-work
 * intent, the result's confidence is raised to that probability. Every other
 * result keeps the confidence the model wrote.
 */

export const LOCAL_INTENT_ALERT_PROBABILITY = 0.9;

const WORK_INTENTS = new Set(["work_execution", "work_support"]);
const ID_THEN_INTENT = /"id"\s*:\s*"?([^",}]+)"?\s*,[^{}]*?"intent"\s*:\s*"/g;

/** First-token probability of each result's intent, keyed by result id. */
export function intentProbabilitiesById(content: unknown): Map<string, number> {
  const probabilities = new Map<string, number>();
  if (!Array.isArray(content) || content.length === 0) return probabilities;
  const starts: number[] = [];
  const tokenProbabilities: number[] = [];
  let text = "";
  for (const entry of content) {
    if (!entry || typeof entry !== "object") return new Map();
    const { token, logprob } = entry as { token?: unknown; logprob?: unknown };
    if (typeof token !== "string" || typeof logprob !== "number" || !Number.isFinite(logprob)) return new Map();
    starts.push(text.length);
    text += token;
    tokenProbabilities.push(Math.exp(logprob));
  }
  for (const match of text.matchAll(ID_THEN_INTENT)) {
    const valueStart = (match.index ?? 0) + match[0].length;
    const tokenIndex = lastIndexAtOrBefore(starts, valueStart);
    const id = match[1]?.trim();
    if (id && tokenIndex >= 0 && !probabilities.has(id)) probabilities.set(id, tokenProbabilities[tokenIndex]!);
  }
  return probabilities;
}

export function withIntentProbabilityConfidence<T>(results: readonly T[], probabilities: ReadonlyMap<string, number>): T[] {
  if (probabilities.size === 0) return [...results];
  return results.map((result) => {
    if (!result || typeof result !== "object") return result;
    const record = result as { id?: unknown; segmentId?: unknown; intent?: unknown; confidence?: unknown };
    const id = typeof record.id === "string" ? record.id : typeof record.segmentId === "string" ? record.segmentId : null;
    const probability = id === null ? undefined : probabilities.get(id);
    if (probability === undefined || probability < LOCAL_INTENT_ALERT_PROBABILITY) return result;
    if (typeof record.intent !== "string" || WORK_INTENTS.has(record.intent)) return result;
    const written = typeof record.confidence === "number" && Number.isFinite(record.confidence) ? record.confidence : 0;
    return { ...result, confidence: Math.max(written, Math.floor(probability * 100) / 100) };
  });
}

function lastIndexAtOrBefore(sorted: readonly number[], value: number): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sorted[middle]! <= value) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}
