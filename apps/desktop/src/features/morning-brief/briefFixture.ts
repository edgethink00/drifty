import type { AgentThreadsResult, BriefDay } from "./briefTypes";

/** Made-up threads for the browser preview (?driftyPreview=1). */
export const PREVIEW_AGENT_THREADS: AgentThreadsResult = {
  threads: [
    {
      app: "codex",
      id: "preview-thread-1",
      title: "Garden planner reminders",
      folder: "garden-planner",
      host: "local",
      turns: [
        { ts: "2026-11-30T09:10:00Z", user: "Add watering reminders to the planner", agent: "Added the reminder model and the settings row. Left: the reminder copy and a test on a real calendar." },
      ],
    },
  ],
  sources: [{ host: "local", ok: true, threads: 1, message: null }],
};

const KOREAN_ITEMS: BriefDay["items"] = [
  {
    title: "알림 문구 쓰고 실제 캘린더에서 시험하기",
    why: "알림 기능은 끝났지만, 문구와 실제 캘린더 시험이 남았다고 에이전트가 정리했다.",
    openSignal: "알림 문구와 실제 캘린더 시험이 남았어요",
    prompt: "garden-planner에서 물 주기 알림 문구를 앱 말투에 맞게 쓰고, 실제 캘린더에 알림을 만드는 시험을 추가해줘. 문구와 시험 결과를 알려줘.",
    threads: [{ app: "codex", title: "가든 플래너 알림", folder: "garden-planner", host: "local", lastAgent: "…알림 모델과 설정 줄을 추가했어요. 남은 건 알림 문구와 실제 캘린더에서 알림이 만들어지는지 시험하는 일이에요." }],
    activity: ["알림 설정 — Garden Planner"],
  },
  {
    title: "가격 페이지 시안 세 개 중 하나 고르기",
    why: "A, B, C 세 시안을 만들었고, 대화는 어느 것을 남길지 묻는 데서 끝났다.",
    openSignal: "A, B, C 중 어느 걸로 갈까요?",
    waiting: "A, B, C 중 남길 시안 하나 고르기",
    prompt: "가든 플래너 가격 페이지 시안 A, B, C를 비교해서 하나를 추천하고, 가장 큰 이유 두 가지를 알려줘.",
    threads: [{ app: "claude", title: "가격 페이지 시안", folder: "garden-site", host: "local", lastAgent: "…세 시안 모두 리뷰 페이지에 올렸어요. A, B, C 중 어느 걸로 갈까요?" }],
    activity: ["Pricing — Figma"],
  },
  {
    title: "동기화 충돌을 겪은 베타 테스터에게 답장하기",
    why: "동기화 충돌 답장 초안을 쓰다가 보내지 않았다.",
    openSignal: "초안 저장, 아직 안 보냄",
    waiting: "저장된 답장 초안을 그대로 보내도 되는지 답하기",
    prompt: "동기화 뒤 같은 식물이 두 개 보였다는 베타 테스터에게 짧고 친절한 답장 초안을 써줘. 무슨 일이 있었고 무엇을 바꿨는지 설명해줘.",
    threads: [{ app: "codex", title: "동기화 충돌 제보", folder: "garden-planner", host: "home-mini", lastAgent: "…답장 초안을 저장해 뒀어요. 보내기 전에 한 번 확인해 주세요." }],
    activity: [],
  },
];

const KOREAN_DONE: NonNullable<BriefDay["done"]> = [
  { title: "물 주기 알림 모델과 설정 줄 추가", threads: [{ app: "codex", title: "가든 플래너 알림", folder: "garden-planner", host: "local" }], activity: [], apps: ["Visual Studio Code"] },
  { title: "가격 페이지 시안 A·B·C 리뷰 페이지에 올림", threads: [{ app: "claude", title: "가격 페이지 시안", folder: "garden-site", host: "local" }], activity: ["Pricing — Figma"], apps: ["Safari"] },
  { title: "동기화 충돌 원인 찾아 수정 머지", threads: [{ app: "codex", title: "동기화 충돌 제보", folder: "garden-planner", host: "home-mini" }], activity: [] },
];

const ENGLISH_DONE: NonNullable<BriefDay["done"]> = [
  { title: "Reminder model and settings row added", threads: [{ app: "codex", title: "Garden planner reminders", folder: "garden-planner", host: "local" }], activity: [], apps: ["Visual Studio Code"] },
  { title: "Pricing drafts A, B and C posted for review", threads: [{ app: "claude", title: "Pricing page drafts", folder: "garden-site", host: "local" }], activity: ["Pricing — Figma"], apps: ["Safari"] },
  { title: "Sync conflict cause found and fix merged", threads: [{ app: "codex", title: "Sync conflict report", folder: "garden-planner", host: "local" }], activity: [] },
];

/** When each preview piece of done work last moved on the source day. */
function withDoneTimes(done: NonNullable<BriefDay["done"]>, sourceDay: string): NonNullable<BriefDay["done"]> {
  const hours = ["10:40", "14:10", "20:05"];
  return done.map((entry, index) => {
    const at = new Date(sourceDay + "T" + hours[index % hours.length] + ":00").toISOString();
    return { ...entry, threads: entry.threads.map((thread) => ({ ...thread, lastAt: at })) };
  });
}

/**
 * A real standup for design review only: on the dev server, ?briefData=<URL of a BriefDay JSON>
 * replaces the preview list. Made from the person's own records, so it stays out of Git.
 */
/** Real standups for design review (?briefData=url|url, dev server only), each kept on its own day. */
export function previewBriefDataUrls(): readonly string[] {
  if (typeof window === "undefined" || !import.meta.env.DEV) return [];
  return (new URLSearchParams(window.location.search).get("briefData") ?? "").split("|").filter(Boolean);
}

/** Standups the review's "Make it" brings in for past days (?briefMakeData=url|url, dev server only). */
export function previewBriefMakeUrls(): readonly string[] {
  if (typeof window === "undefined" || !import.meta.env.DEV) return [];
  return (new URLSearchParams(window.location.search).get("briefMakeData") ?? "").split("|").filter(Boolean);
}

/** The review's "today" (?briefToday=2026-12-06); by default the newest standup's day. */
export function previewBriefToday(): string | null {
  if (typeof window === "undefined" || !import.meta.env.DEV) return null;
  const value = new URLSearchParams(window.location.search).get("briefToday");
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

/** A finished list for the browser preview and design review, in Korean or English. */
export function previewBriefDay(today: string, sourceDay: string, language: string = "en"): BriefDay {
  const english = englishPreviewDay(today, sourceDay);
  const items = language === "ko" ? KOREAN_ITEMS : english.items;
  return { ...english, items: withPreviewTimes(items, sourceDay), done: withDoneTimes(language === "ko" ? KOREAN_DONE : ENGLISH_DONE, sourceDay) };
}

/**
 * Real screenshots for design review only: on the dev server, ?briefShots=<folder URL>
 * points at 1.jpg, 2.jpg and 3.jpg. Without it the preview shows a person who has
 * screen recording off.
 */
function previewShotBase(): string | null {
  if (typeof window === "undefined" || !import.meta.env.DEV) return null;
  return new URLSearchParams(window.location.search).get("briefShots");
}

const PREVIEW_LOOKS: readonly { readonly apps: readonly string[]; readonly file: string; readonly window: string }[] = [
  { apps: ["Google Chrome", "Visual Studio Code"], file: "1.jpg", window: "notification/src/lib.rs · GitHub" },
  { apps: ["Safari"], file: "2.jpg", window: "Pricing › drifty" },
  { apps: ["Firefox", "Mail"], file: "3.jpg", window: "Issues · sync conflict · GitHub" },
];

/**
 * Real app icons for design review only: on the dev server, ?briefIcons=<folder URL>
 * points at <app-name>.png files. The app itself shows the icons it already loaded.
 */
export function previewAppIcons(extraApps: readonly string[] = []): Readonly<Record<string, string>> {
  if (typeof window === "undefined" || !import.meta.env.DEV) return {};
  const base = new URLSearchParams(window.location.search).get("briefIcons");
  if (!base) return {};
  const apps = [...new Set([...PREVIEW_LOOKS.flatMap((look) => look.apps), ...extraApps])];
  return Object.fromEntries(apps.map((app) => [app, base.replace(/\/?$/, "/") + app.toLowerCase().replace(/\s+/g, "-") + ".png"]));
}

/** Where each preview thread last moved on the source day, its apps and, for review, a real screenshot. */
function withPreviewTimes(items: BriefDay["items"], sourceDay: string): BriefDay["items"] {
  const hours = ["15:40", "11:05", "21:20"];
  const shots = previewShotBase();
  return items.map((item, index) => {
    const at = new Date(sourceDay + "T" + hours[index % hours.length] + ":00").toISOString();
    const look = PREVIEW_LOOKS[index % PREVIEW_LOOKS.length];
    return {
      ...item,
      apps: look.apps,
      ...(shots ? { screen: { url: shots.replace(/\/?$/, "/") + look.file, at, window: look.window } } : {}),
      threads: item.threads.map((thread) => ({ ...thread, lastAt: at })),
    };
  });
}

const at = (time: string) => { const [hours, minutes] = time.split(":").map(Number); return hours * 60 + minutes; };
/** A believable source day for the preview strip, matching the preview items' stop times. */
const PREVIEW_DAY_RUNS: BriefDay["dayRuns"] = ([
  ["09:12", "09:26", "communication"], ["09:28", "11:04", "workspace"], ["11:04", "11:18", "utility"],
  ["11:18", "12:40", "workspace"], ["12:44", "12:58", "communication"], ["13:02", "14:28", "workspace"],
  ["14:32", "15:00", "entertainment"], ["15:00", "15:42", "workspace"], ["18:30", "19:30", "workspace"],
  ["19:30", "19:46", "social_media"], ["19:46", "21:22", "workspace"],
] as const).map(([from, to, category]) => ({ from: at(from), to: at(to), category }));

function englishPreviewDay(today: string, sourceDay: string): BriefDay {
  return {
    day: today,
    sourceDay,
    generatedAt: new Date().toISOString(),
    provider: "codex",
    status: "ready",
    threadCount: 12,
    hasActivity: true,
    dayRuns: PREVIEW_DAY_RUNS,
    failedHosts: [],
    feedback: {},
    seenAt: null,
    items: [
      {
        title: "Write the reminder copy and test it on a real calendar",
        why: "The reminders work, but the agent said the copy and a real-calendar test are still left.",
        openSignal: "Left: the reminder copy and a test on a real calendar",
        prompt: "In garden-planner, write the copy for watering reminders in the planner's tone and add a test that creates a reminder in a real calendar. Hand back the copy and the test result.",
        threads: [{ app: "codex", title: "Garden planner reminders", folder: "garden-planner", host: "local" }],
        activity: ["Reminder settings — Garden Planner"],
      },
      {
        title: "Pick a pricing page layout from the three drafts",
        why: "Three layouts were drafted and the thread ends asking which one to keep.",
        openSignal: "Which of A, B or C should we keep?",
        waiting: "Pick the pricing draft to keep: A, B or C",
        prompt: "Compare pricing page drafts A, B and C for the garden planner and recommend one, with the two strongest reasons.",
        threads: [{ app: "claude", title: "Pricing page drafts", folder: "garden-site", host: "local" }],
        activity: ["Pricing — Figma"],
      },
      {
        title: "Answer the beta tester about sync conflicts",
        why: "A draft reply about sync conflicts was started but not sent.",
        openSignal: "Draft saved, not sent",
        waiting: "Say whether the saved draft can go out as it is",
        prompt: "Draft a short, friendly reply to a beta tester who saw two versions of the same plant after syncing. Explain what happened and what we changed.",
        threads: [{ app: "codex", title: "Sync conflict report", folder: "garden-planner", host: "local" }],
        activity: [],
      },
    ],
  };
}

