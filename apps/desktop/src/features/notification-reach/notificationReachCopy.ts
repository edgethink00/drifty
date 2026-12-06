import type { DisplayLanguage } from "../localization/languagePreference";

/** Korean and English copy for the review options; other display languages read the English. */
const COPY = {
  en: {
    permissionRowTitle: "Notifications",
    permissionRowDescription: (time: string) => "Sums up your day in one notification at " + time + ".",
    permissionRowDenied: "Notifications are off for Drifty in macOS.",
    allow: "Allow",
    allowInSettings: "Allow in Settings",
    introBody: (time: string) => "Drifty tracks while you work and sums up your day in one notification at " + time + ".",
    introToggle: "Evening summary",
    introToggleOn: "Finish, and macOS asks to allow notifications.",
    introToggleOff: "Off for now. You can turn it on in Settings.",
    bannerTime: (time: string) => time,
    previewTag: "Preview · stand-in for the macOS window",
    promptTitle: "“Drifty” Notifications",
    promptBody: "Notifications may include alerts, sounds and icon badges. These can be configured in System Settings.",
    promptAllow: "Allow",
    promptDeny: "Don't Allow",
    missedLabel: (when: string) => "Not sent " + when,
    missedToday: (time: string) => "tonight at " + time,
    missedYesterday: (time: string) => "last night at " + time,
    missedNote: "Notifications are off for Drifty. Turn them on to get tonight's.",
    missedWaiting: "Turn on Drifty in System Settings › Notifications. This card notices when you do.",
    missedOn: "Notifications are on",
    missedOnBody: (time: string) => "Your day arrives at " + time + " from tonight.",
    turnOn: "Turn on notifications",
    reopen: "Open Settings again",
    dismiss: "No thanks",
    cardLabel: "Evening summary that was not sent",
  },
  ko: {
    permissionRowTitle: "알림",
    permissionRowDescription: (time: string) => "매일 " + time + "에 하루를 알림 한 줄로 정리해 드려요.",
    permissionRowDenied: "macOS에서 Drifty 알림이 꺼져 있어요.",
    allow: "허용",
    allowInSettings: "설정에서 허용",
    introBody: (time: string) => "시작이나 정지 없이 작업하는 동안 기록돼요. 매일 " + time + "에 하루를 알림 한 줄로 정리해 드려요.",
    introToggle: "저녁 요약 알림",
    introToggleOn: "마침을 누르면 macOS가 알림을 허용할지 물어요.",
    introToggleOff: "저녁 요약을 보내지 않아요. 설정에서 다시 켤 수 있어요.",
    bannerTime: (time: string) => time,
    previewTag: "미리보기 · macOS가 띄우는 창의 모형",
    promptTitle: "“Drifty” 알림",
    promptBody: "알림에는 경고, 사운드 및 아이콘 배지가 포함될 수 있습니다. 이 항목은 시스템 설정에서 구성할 수 있습니다.",
    promptAllow: "허용",
    promptDeny: "허용 안 함",
    missedLabel: (when: string) => when + "에 보내지 못한 알림",
    missedToday: (time: string) => "오늘 " + time,
    missedYesterday: (time: string) => "어제 " + time,
    missedNote: "Drifty 알림이 꺼져 있어요. 켜면 오늘 저녁부터 받을 수 있어요.",
    missedWaiting: "시스템 설정 › 알림에서 Drifty를 켜 주세요. 켜지면 여기서 바로 알아요.",
    missedOn: "알림이 켜졌어요",
    missedOnBody: (time: string) => "오늘부터 " + time + "에 하루를 보내드릴게요.",
    turnOn: "알림 켜기",
    reopen: "설정 다시 열기",
    dismiss: "괜찮아요",
    cardLabel: "보내지 못한 저녁 요약",
  },
} as const;

export type NotificationReachCopy = (typeof COPY)["en"] | (typeof COPY)["ko"];

export function notificationReachCopy(language: DisplayLanguage): NotificationReachCopy {
  return language === "ko" ? COPY.ko : COPY.en;
}

/** "저녁 8시" / "8 PM": the review time as the copy names it. */
export function eveningTimeLabel(reviewMinute: number, language: DisplayLanguage): string {
  const hour = Math.floor(reviewMinute / 60) % 24;
  const minute = reviewMinute % 60;
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  if (language === "ko") {
    const half = hour < 12 ? "오전" : hour < 18 ? "오후" : "저녁";
    return half + " " + hour12 + "시" + (minute ? " " + minute + "분" : "");
  }
  return hour12 + (minute ? ":" + String(minute).padStart(2, "0") : "") + " " + (hour < 12 ? "AM" : "PM");
}
