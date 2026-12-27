import type { AgentThreadsResult, BriefDay, BriefRecord } from "./briefTypes";

type ReviewUse = { readonly kind: "app" | "site"; readonly name: string; readonly app: string };
/** What a design review's morning file carries of its day's own record (made outside Git from the person's records). */
type ReviewLocal = {
  readonly totalSeconds: number;
  readonly usage: readonly (ReviewUse & { readonly seconds: number })[];
  readonly stretches: readonly (ReviewUse & { readonly from: string; readonly to: string; readonly minutes: number; readonly title?: string })[];
};

/**
 * Design review only: a review morning's record in the app's own shape, from the record its file
 * carries; a file without one gives the ribbon alone.
 */
export function reviewBriefRecord(entry: BriefDay | null | undefined): BriefRecord | null {
  if (!entry) return null;
  const local = (entry as BriefDay & { readonly local?: ReviewLocal }).local;
  const site = (use: ReviewUse) => (use.kind === "site" ? use.name : "");
  const runs = entry.dayRuns ?? [];
  return {
    sourceDay: entry.sourceDay,
    dayStartMinutes: entry.dayStartMinutes ?? 240,
    dayRuns: runs,
    seconds: local?.totalSeconds ?? runs.reduce((sum, run) => sum + (run.to - run.from) * 60, 0),
    uses: (local?.usage ?? []).slice(0, 3).map((use) => ({ app: use.app, site: site(use), seconds: use.seconds })),
    stretches: (local?.stretches ?? []).map((stretch) => ({ app: stretch.app, site: site(stretch), seconds: stretch.minutes * 60, from: stretch.from, to: stretch.to, title: stretch.title })),
  };
}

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
    threads: [{ app: "codex", title: "가든 플래너 알림", folder: "garden-planner", host: "local", lastAgent: "…알림 모델과 설정 줄을 추가했어요. 남은 건 알림 문구와 실제 캘린더에서 알림이 만들어지는지 시험하는 일이에요." }],
    activity: ["알림 설정 — Garden Planner"],
  },
  {
    title: "가격 페이지 시안 세 개 중 하나 고르기",
    why: "A, B, C 세 시안을 만들었고, 대화는 어느 것을 남길지 묻는 데서 끝났다.",
    openSignal: "A, B, C 중 어느 걸로 갈까요?",
    threads: [{ app: "claude", title: "가격 페이지 시안", folder: "garden-site", host: "local", lastAgent: "…세 시안 모두 리뷰 페이지에 올렸어요. A, B, C 중 어느 걸로 갈까요?" }],
    activity: ["Pricing — Figma"],
  },
  {
    title: "동기화 충돌을 겪은 베타 테스터에게 답장하기",
    why: "동기화 충돌 답장 초안을 쓰다가 보내지 않았다.",
    openSignal: "초안 저장, 아직 안 보냄",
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

/** A finished list for the browser preview and design review, in Korean or English. */
export function previewBriefDay(today: string, sourceDay: string, language: string = "en"): BriefDay {
  const english = englishPreviewDay(today, sourceDay);
  const items = language === "ko" ? KOREAN_ITEMS : english.items;
  const sample = { ...english, items: withPreviewTimes(items, sourceDay), done: withDoneTimes(language === "ko" ? KOREAN_DONE : ENGLISH_DONE, sourceDay), local: previewLocal(sourceDay) };
  return sample;
}

/** What led the preview day's long stretches, for the ribbon before its list is made. */
function previewLocal(sourceDay: string): ReviewLocal {
  const time = (value: string) => new Date(sourceDay + "T" + value + ":00").toISOString();
  const stretch = (kind: ReviewUse["kind"], name: string, app: string, from: string, to: string, minutes: number) => ({ kind, name, app, from: time(from), to: time(to), minutes });
  return {
    totalSeconds: (PREVIEW_DAY_RUNS ?? []).reduce((sum, run) => sum + (run.to - run.from) * 60, 0),
    usage: [
      { kind: "app", name: "Visual Studio Code", app: "Visual Studio Code", seconds: 14_520 },
      { kind: "app", name: "Figma", app: "Figma", seconds: 4_020 },
      { kind: "site", name: "youtube.com", app: "Google Chrome", seconds: 1_740 },
    ],
    stretches: [
      stretch("app", "Visual Studio Code", "Visual Studio Code", "09:28", "11:04", 96),
      stretch("app", "Figma", "Figma", "13:02", "14:28", 86),
      stretch("app", "Visual Studio Code", "Visual Studio Code", "18:30", "21:22", 152),
    ],
  };
}

const PREVIEW_APPS: readonly (readonly string[])[] = [["Google Chrome", "Visual Studio Code"], ["Safari"], ["Firefox", "Mail"]];

/**
 * Real app and site icons for design review only: on the dev server, ?briefIcons=<folder URL>
 * points at <app-name>.png and site-<domain>.png files, the site ones under "site:<domain>". The
 * app itself shows the icons it already loaded and the site icons it cached.
 */
export function previewAppIcons(extraApps: readonly string[] = [], sites: readonly string[] = []): Readonly<Record<string, string>> {
  if (typeof window === "undefined" || !import.meta.env.DEV) return {};
  const base = new URLSearchParams(window.location.search).get("briefIcons");
  if (!base) return {};
  const folder = base.replace(/\/?$/, "/");
  const apps = [...new Set([...PREVIEW_APPS.flat(), ...extraApps])];
  return {
    ...Object.fromEntries(apps.map((app) => [app, folder + app.toLowerCase().replace(/\s+/g, "-") + ".png"])),
    ...Object.fromEntries([...new Set(sites)].map((site) => ["site:" + site, folder + "site-" + site + ".png"])),
  };
}

/** Where each preview thread last moved on the source day, and its apps. */
function withPreviewTimes(items: BriefDay["items"], sourceDay: string): BriefDay["items"] {
  const hours = ["15:40", "11:05", "21:20"];
  return items.map((item, index) => {
    const at = new Date(sourceDay + "T" + hours[index % hours.length] + ":00").toISOString();
    return {
      ...item,
      apps: PREVIEW_APPS[index % PREVIEW_APPS.length],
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
        threads: [{ app: "codex", title: "Garden planner reminders", folder: "garden-planner", host: "local" }],
        activity: ["Reminder settings — Garden Planner"],
      },
      {
        title: "Pick a pricing page layout from the three drafts",
        why: "Three layouts were drafted and the thread ends asking which one to keep.",
        openSignal: "Which of A, B or C should we keep?",
        threads: [{ app: "claude", title: "Pricing page drafts", folder: "garden-site", host: "local" }],
        activity: ["Pricing — Figma"],
      },
      {
        title: "Answer the beta tester about sync conflicts",
        why: "A draft reply about sync conflicts was started but not sent.",
        openSignal: "Draft saved, not sent",
        threads: [{ app: "codex", title: "Sync conflict report", folder: "garden-planner", host: "local" }],
        activity: [],
      },
    ],
  };
}

