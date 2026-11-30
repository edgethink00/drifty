import { readInterventionLedger } from "../companion/interventionLedger";
import type { AutoCloseMode } from "../focus-session/focusSession";
import type { ChatLanguage } from "./chatCopy";
import type { ChatGuide } from "./chatOutcome";

export type ChatAutomaticCloseStatus = {
  readonly mode: AutoCloseMode;
  readonly phase: "focus" | "break" | null;
  readonly enabledNow: boolean;
  readonly quietHours: boolean;
  readonly trackingPaused: boolean;
};

type ProductIntent = ChatGuide | "automatic_close_status" | "automatic_close_reason" | "reels_close_reason";
type ProductAnswer = { readonly guide: ChatGuide; readonly answer: string };

const KO_EXPORT = /^(?:설정에서\s*)?(?:내\s*)?(?:활동\s*)?기록(?:을|은)?\s*(?:어떻게\s*)?(?:내보내\s*(?:줘|주세요|려면|는 법)?|내보낼\s*수\s*있(?:어|나요|습니까)|내보내기(?:\s*(?:어디(?:야|에 있어)|열어\s*(?:줘|주세요)))?)$/u;
const EN_EXPORT = /^(?:(?:how (?:do|can) i |can i |please )?export (?:my )?(?:activity|records|activity records|activity history)|open (?:the )?(?:activity |records )?export(?: dialog)?)$/i;
const KO_CLOSE = /^(?:(?:딴짓\s*)?자동\s*닫기(?:가|는)?\s*(?:뭐야|뭔가요|어떻게\s*(?:써|작동해)|설정\s*(?:열어\s*(?:줘|주세요)|어디(?:야|에 있어)))|(?:펫|고양이)(?:이|가)?\s*(?:인스타(?:그램)?\s*)?릴스(?:\s*탭)?(?:을|를|도)?\s*닫(?:아|아주나요|을 수 있어))$/u;
const EN_CLOSE = /^(?:what is automatic close|how does automatic close work|open automatic close settings|can (?:the (?:pet|cat)|drifty|automatic close) close (?:instagram )?reels)$/i;
const KO_STATUS = /^(?:(?:지금\s*)?(?:내\s*설정(?:에서|으로)\s*)?(?:딴짓\s*)?자동\s*닫기(?:가|는)?\s*(?:지금\s*)?(?:켜져\s*있(?:어|나요)|꺼져\s*있(?:어|나요)|적용돼|켜져|상태(?:를\s*알려줘)?)|내\s*설정(?:으로|에서)\s*지금\s*(?:인스타(?:그램)?\s*)?릴스(?:가|도|를)?\s*닫(?:혀|을 수 있어))$/u;
const EN_STATUS = /^(?:(?:is|does) (?:my )?automatic close (?:enabled|on|active|work)(?: (?:right )?now)?|will reels close (?:with my settings|right now))$/i;
const KO_REASON = /^(?:왜\s*(?:방금\s*)?(?:자동\s*닫기(?:가|는)?\s*안\s*(?:됐어|되었어|됐나요)|(?:인스타(?:그램)?\s*)?릴스(?:\s*탭)?(?:가|이)?\s*안\s*닫혔(?:어|나요))|(?:방금\s*)?자동\s*닫기(?:가|는)?\s*왜\s*안\s*(?:됐어|되었어|됐나요)|최근\s*자동\s*닫기\s*실패\s*이유)$/u;
const EN_REASON = /^(?:why (?:didn't|did not) (?:automatic close (?:run|work)|(?:instagram )?reels close)(?: just now)?|why did automatic close fail(?: just now)?)$/i;

export function chatProductIntent(question: string, lang: ChatLanguage): ProductIntent | undefined {
  if (lang !== "en" && lang !== "ko") return undefined;
  const text = question.trim().replace(/[?!.…]+$/u, "").replace(/[’]/g, "'").replace(/\s+/g, " ");
  if (KO_REASON.test(text) || EN_REASON.test(text)) return /릴스|reels/i.test(text) ? "reels_close_reason" : "automatic_close_reason";
  if (KO_STATUS.test(text) || EN_STATUS.test(text)) return "automatic_close_status";
  if (KO_EXPORT.test(text) || EN_EXPORT.test(text)) return "export_records";
  if (KO_CLOSE.test(text) || EN_CLOSE.test(text)) return "automatic_close";
  return undefined;
}

function automaticCloseStatus(state: ChatAutomaticCloseStatus | undefined, ko: boolean): string {
  if (!state) return ko ? "이 기기의 자동 닫기 상태를 확인할 수 없어요." : "I couldn't check Automatic close on this device.";
  if (state.mode === "off") return ko ? "이 기기의 딴짓 자동 닫기는 **꺼짐**이에요." : "Automatic close is **off** on this device.";
  const mode = state.mode === "session" ? (ko ? "세션 중에만" : "During sessions") : (ko ? "항상" : "Always");
  const heading = ko ? `이 기기의 딴짓 자동 닫기는 **${mode}** 모드예요.` : `Automatic close is set to **${mode}** on this device.`;
  if (state.trackingPaused) return heading + (ko ? " 지금은 기록이 일시 정지되어 적용되지 않아요." : " Tracking is paused right now.");
  if (state.quietHours) return heading + (ko ? " 지금은 조용한 시간이라 적용되지 않아요." : " Quiet hours are active right now.");
  if (!state.enabledNow) {
    if (state.phase === "break") return heading + (ko ? " 지금은 집중 세션의 휴식 시간이라 적용되지 않아요." : " The session is on a break right now.");
    if (state.mode === "session" && state.phase === null) return heading + (ko ? " 지금은 집중 세션이 없어 적용되지 않아요." : " No focus session is running right now.");
    return heading + (ko ? " 지금은 자동 닫기가 적용되지 않아요." : " Automatic close isn't active right now.");
  }
  return heading + (ko ? " 지금은 조건을 충족한 딴짓 탭에 적용돼요." : " It can act on distracting tabs that meet the conditions right now.");
}

function recentCloseReason(now: Date, ko: boolean): string | undefined {
  const recent = readInterventionLedger(undefined, now.getTime()).reverse().find((entry) => {
    const age = now.getTime() - Date.parse(entry.recordedAt);
    return age >= 0 && age <= 5 * 60_000 && (entry.kind === "extreme_nudge_result" || entry.kind === "extreme_nudge_error");
  });
  if (!recent || recent.result === "applied") return undefined;
  if (recent.reason === "pet_target_changed" || recent.reason === "pet_context_changed") {
    return ko ? "최근 5분 이내 시도에서 닫으려던 탭이나 앱이 바뀌어 닫기를 멈췄어요." : "In the latest attempt within five minutes, the tab or app changed before Drifty could close it.";
  }
  if (recent.reason === "pet_target_unverified") {
    return ko ? "최근 5분 이내 시도에서 닫으려던 탭이나 앱을 다시 확인할 수 없었어요." : "In the latest attempt within five minutes, Drifty couldn't confirm the tab or app to close.";
  }
  if (recent.reason === "pet_intercepted") {
    return ko ? "최근 5분 이내 시도에서 펫을 멈춰 탭이나 앱을 열어뒀어요." : "In the latest attempt within five minutes, the pet was stopped and the tab or app stayed open.";
  }
  return undefined;
}

export function answerChatProductIntent(intent: ProductIntent, lang: ChatLanguage, settings: ChatAutomaticCloseStatus | undefined, now: Date): ProductAnswer {
  const ko = lang === "ko";
  if (intent === "export_records") return {
    guide: "export_records",
    answer: ko
      ? "**설정 → 개인정보 및 데이터 → 기록 내보내기**에서 기간을 고르고 CSV 또는 JSON으로 저장할 수 있어요."
      : "Choose a date range and save a CSV or JSON file in **Settings → Privacy & Data → Export your records**.",
  };
  if (intent === "automatic_close_status") return { guide: "automatic_close", answer: automaticCloseStatus(settings, ko) };
  if (intent === "automatic_close_reason" || intent === "reels_close_reason") {
    const reason = intent === "automatic_close_reason" ? recentCloseReason(now, ko) : undefined;
    return {
      guide: "automatic_close",
      answer: reason ?? [
        ko ? "그때 닫히지 않은 이유는 확인할 수 없어요." : "I couldn't verify why it stayed open.",
        automaticCloseStatus(settings, ko),
      ].join("\n\n"),
    };
  }
  return {
    guide: "automatic_close",
    answer: ko
      ? "딴짓 자동 닫기가 켜져 있으면 지원 브라우저의 릴스 탭을 닫을 수 있어요. 릴스가 앞에 떠 있고, 연속 시청 60초와 딴짓 알림 시간 조건을 모두 충족해야 해요. 집중이나 중립으로 분류된 탭은 유지돼요."
      : "Automatic close can close a Reels tab in a supported browser when it's enabled. The tab must be in front, play continuously for at least 60 seconds, and meet the drift alert delay. Tabs labeled Focus or Neutral stay open.",
  };
}
