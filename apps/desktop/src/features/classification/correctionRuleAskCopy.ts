import type { CorrectionRuleAsk } from "./correctionRuleAsk";

/** Draft copy, Korean and English only until a direction is picked. */
export function correctionRuleAskCopy(ask: CorrectionRuleAsk, category: string, productivity: string, count: number, korean: boolean) {
  const value = `${category} · ${productivity}`;
  if (!korean) {
    return {
      question: ask.replacesRule ? `Change the ${ask.name} rule to ${value}?` : `Always file ${ask.name} as ${value}?`,
      reach: count > 0 ? `Also updates ${count} past ${count === 1 ? "record" : "records"}` : null,
      accept: ask.replacesRule ? "Change rule" : "Always",
      decline: "Just this once",
      done: `${ask.name} is always ${value}`,
      doneReach: count > 0 ? `${count} past ${count === 1 ? "record" : "records"} updated` : null,
      undo: "Undo",
      always: `Always for ${ask.name}`,
      past: count > 0 ? `${count} past ${count === 1 ? "record" : "records"}` : null,
      saved: "Saved",
      failed: "Could not save. Try again.",
    };
  }
  const target = `${ask.name} ${ask.targetKind === "site" ? "사이트" : "앱"}`;
  return {
    question: ask.replacesRule
      ? `${target} 규칙을 ${withRo(value)} 바꿀까요?`
      : `${target}${ask.targetKind === "site" ? "를" : "을"} 항상 ${withRo(value)} 분류할까요?`,
    reach: count > 0 ? `지난 기록 ${count}개도 함께 바뀝니다` : null,
    accept: ask.replacesRule ? "규칙 변경" : "항상 적용",
    decline: "이번만",
    done: `${target}: 항상 ${value}`,
    doneReach: count > 0 ? `지난 기록 ${count}개 변경됨` : null,
    undo: "실행 취소",
    always: `${ask.name}에 항상 적용`,
    past: count > 0 ? `지난 기록 ${count}개 포함` : null,
    saved: "저장됨",
    failed: "저장하지 못했습니다. 다시 시도해 주세요.",
  };
}

/** 로 after a vowel or ㄹ, 으로 after any other final consonant. */
function withRo(word: string): string {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  const final = code >= 0 && code < 11_172 ? code % 28 : 0;
  return `${word}${final === 0 || final === 8 ? "로" : "으로"}`;
}
