import { dateRange, offsetTimestamp, type ChatDateRange } from "./chatDates";

// These are whole-month overview requests. Named apps, projects, a second period
// and requests for particular hours go through the model's normal tool selection.
const KOREAN_OVERVIEW = /^(?:지난\s*달|저번\s*달|전월)\s*(?:내\s*)?(?:전체\s*)?(?:활동|기록|사용\s*시간)(?:을|를|이|은|는)?\s*(?:모두\s*|전부\s*|전체\s*)?(?:비교|요약|정리|회고|보여)(?:해\s*줘|해\s*주세요|\s*줘|\s*주세요)?[?.! ]*$/u;
const ENGLISH_OVERVIEW = /^(?:(?:last|previous) month(?:'s)? (?:activity|records|usage|time)(?: (?:overview|summary|recap))?|(?:summarize|review|compare|show)(?: me)? (?:all )?(?:my )?(?:activity|records|usage|time) (?:(?:from|for|in) )?(?:last|the previous) month)[?.! ]*$/i;

export function previousMonthOverview(question: string, referenceTime: string): ChatDateRange | undefined {
  const text = question.trim().replace(/\s+/g, " ");
  if (!KOREAN_OVERVIEW.test(text) && !ENGLISH_OVERVIEW.test(text)) return undefined;

  // If a retry's saved local time came from a different zone, preserve the
  // original date in the model prompt instead of looking up a guessed range.
  const now = new Date(referenceTime);
  if (!Number.isFinite(now.getTime()) || offsetTimestamp(now) !== referenceTime) return undefined;
  return dateRange(
    new Date(now.getFullYear(), now.getMonth() - 1, 1),
    new Date(now.getFullYear(), now.getMonth(), 1),
  );
}

export function completeMonthSummary(text: string, range: ChatDateRange): "available" | "empty" | undefined {
  try {
    const result = JSON.parse(text);
    const data = result?.data;
    if (result?.ok !== true || data?.totalsComplete !== true || Date.parse(result.query?.start) !== Date.parse(range.from)
      || Date.parse(result.query?.end) !== Date.parse(range.to) || typeof data.recordedSeconds !== "number"
      || !Number.isFinite(data.recordedSeconds) || data.recordedSeconds < 0) return undefined;
    return data.recordedSeconds === 0 ? "empty" : "available";
  } catch {
    return undefined;
  }
}
