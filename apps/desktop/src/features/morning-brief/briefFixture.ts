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
    prompt: "가든 플래너 가격 페이지 시안 A, B, C를 비교해서 하나를 추천하고, 가장 큰 이유 두 가지를 알려줘.",
    threads: [{ app: "claude", title: "가격 페이지 시안", folder: "garden-site", host: "local", lastAgent: "…세 시안 모두 리뷰 페이지에 올렸어요. A, B, C 중 어느 걸로 갈까요?" }],
    activity: ["Pricing — Figma"],
  },
  {
    title: "동기화 충돌을 겪은 베타 테스터에게 답장하기",
    why: "동기화 충돌 답장 초안을 쓰다가 보내지 않았다.",
    openSignal: "초안 저장, 아직 안 보냄",
    prompt: "동기화 뒤 같은 식물이 두 개 보였다는 베타 테스터에게 짧고 친절한 답장 초안을 써줘. 무슨 일이 있었고 무엇을 바꿨는지 설명해줘.",
    threads: [{ app: "codex", title: "동기화 충돌 제보", folder: "garden-planner", host: "home-mini", lastAgent: "…답장 초안을 저장해 뒀어요. 보내기 전에 한 번 확인해 주세요." }],
    activity: [],
  },
];

/** A finished list for the browser preview and design review, in Korean or English. */
export function previewBriefDay(today: string, sourceDay: string, language: string = "en"): BriefDay {
  const english = englishPreviewDay(today, sourceDay);
  const items = language === "ko" ? KOREAN_ITEMS : english.items;
  return { ...english, items: withPreviewTimes(items, sourceDay) };
}

/** Drawn stand-ins for Drifty's screen recording in the browser preview: not real captures. */
function previewScreen(kind: "settings" | "design" | "mail", title: string): string {
  const frame = (body: string) => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400" font-family="-apple-system,Helvetica,sans-serif">'
    + '<rect width="640" height="400" rx="14" fill="#f4f3ef"/><rect width="640" height="40" rx="14" fill="#e7e5df"/><rect y="26" width="640" height="14" fill="#e7e5df"/>'
    + '<circle cx="22" cy="20" r="6" fill="#ef6a5e"/><circle cx="42" cy="20" r="6" fill="#f4be4f"/><circle cx="62" cy="20" r="6" fill="#61c454"/>'
    + '<text x="320" y="25" font-size="13" text-anchor="middle" fill="#55544e">' + title + '</text>' + body + '</svg>';
  const bodies = {
    settings: '<rect x="0" y="40" width="150" height="360" fill="#ebeae5"/>'
      + [70, 104, 138, 172].map((y, i) => '<rect x="20" y="' + y + '" width="' + (i === 1 ? 104 : 86) + '" height="12" rx="6" fill="' + (i === 1 ? "#5f7f31" : "#cfcdc6") + '"/>').join("")
      + '<text x="180" y="86" font-size="20" font-weight="600" fill="#1c1c19">Reminders</text>'
      + [120, 172, 224].map((y) => '<rect x="180" y="' + y + '" width="420" height="40" rx="10" fill="#fff"/><rect x="196" y="' + (y + 14) + '" width="180" height="12" rx="6" fill="#d9d7d0"/><rect x="548" y="' + (y + 10) + '" width="36" height="20" rx="10" fill="#5f7f31"/>').join("")
      + '<rect x="180" y="290" width="420" height="70" rx="10" fill="#fff" stroke="#e0ded7" stroke-dasharray="6 5"/><text x="196" y="331" font-size="14" fill="#a3a199">Reminder copy: TODO</text>',
    design: '<rect x="0" y="40" width="120" height="360" fill="#2c2c2c"/>' + [70, 100, 130].map((y) => '<rect x="16" y="' + y + '" width="80" height="10" rx="5" fill="#555"/>').join("")
      + ["A", "B", "C"].map((label, i) => {
        const x = 150 + i * 160;
        return '<rect x="' + x + '" y="90" width="140" height="250" rx="12" fill="#fff" stroke="' + (i === 1 ? "#7b61ff" : "#e5e3dc") + '" stroke-width="' + (i === 1 ? 2 : 1) + '"/>'
          + '<text x="' + (x + 16) + '" y="122" font-size="16" font-weight="700" fill="#1c1c19">' + label + '</text>'
          + '<rect x="' + (x + 16) + '" y="140" width="70" height="22" rx="4" fill="#ecebe6"/>'
          + [180, 200, 220].map((y) => '<rect x="' + (x + 16) + '" y="' + y + '" width="100" height="8" rx="4" fill="#dcdad3"/>').join("")
          + '<rect x="' + (x + 16) + '" y="290" width="108" height="30" rx="8" fill="' + (i === 1 ? "#7b61ff" : "#1c1c19") + '"/>';
      }).join(""),
    mail: '<rect x="0" y="40" width="200" height="360" fill="#ebeae5"/>'
      + [64, 112, 160, 208].map((y, i) => '<rect x="14" y="' + y + '" width="172" height="40" rx="8" fill="' + (i === 0 ? "#fff" : "#ebeae5") + '"/><rect x="26" y="' + (y + 10) + '" width="110" height="9" rx="4" fill="#b9b7b0"/><rect x="26" y="' + (y + 24) + '" width="140" height="7" rx="3" fill="#d4d2cb"/>').join("")
      + '<text x="226" y="86" font-size="18" font-weight="600" fill="#1c1c19">Re: Two copies after sync</text>'
      + '<rect x="226" y="100" width="90" height="20" rx="10" fill="#f4be4f"/><text x="271" y="114" font-size="11" text-anchor="middle" fill="#5b4708">Draft</text>'
      + [146, 166, 186, 216, 236].map((y, i) => '<rect x="226" y="' + y + '" width="' + [380, 350, 300, 360, 200][i] + '" height="9" rx="4" fill="#cfcdc6"/>').join("")
      + '<rect x="226" y="320" width="84" height="30" rx="8" fill="#1c1c19"/>',
  };
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(frame(bodies[kind]));
}

const PREVIEW_LOOKS: readonly { readonly apps: readonly string[]; readonly screen: "settings" | "design" | "mail"; readonly window: string }[] = [
  { apps: ["Garden Planner", "Visual Studio Code"], screen: "settings", window: "Garden Planner — Reminders" },
  { apps: ["Figma"], screen: "design", window: "Pricing — Figma" },
  { apps: ["Mail"], screen: "mail", window: "Mail — Drafts" },
];

/** Where each preview thread last moved on the source day, its apps and a drawn screen, for the visual layouts. */
function withPreviewTimes(items: BriefDay["items"], sourceDay: string): BriefDay["items"] {
  const hours = ["15:40", "11:05", "21:20"];
  return items.map((item, index) => {
    const at = new Date(sourceDay + "T" + hours[index % hours.length] + ":00").toISOString();
    const look = PREVIEW_LOOKS[index % PREVIEW_LOOKS.length];
    return {
      ...item,
      apps: look.apps,
      screen: { url: previewScreen(look.screen, look.window), at, window: look.window },
      threads: item.threads.map((thread) => ({ ...thread, lastAt: at })),
    };
  });
}

function englishPreviewDay(today: string, sourceDay: string): BriefDay {
  return {
    day: today,
    sourceDay,
    generatedAt: new Date().toISOString(),
    provider: "codex",
    status: "ready",
    threadCount: 12,
    hasActivity: true,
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
        prompt: "Compare pricing page drafts A, B and C for the garden planner and recommend one, with the two strongest reasons.",
        threads: [{ app: "claude", title: "Pricing page drafts", folder: "garden-site", host: "local" }],
        activity: ["Pricing — Figma"],
      },
      {
        title: "Answer the beta tester about sync conflicts",
        why: "A draft reply about sync conflicts was started but not sent.",
        openSignal: "Draft saved, not sent",
        prompt: "Draft a short, friendly reply to a beta tester who saw two versions of the same plant after syncing. Explain what happened and what we changed.",
        threads: [{ app: "codex", title: "Sync conflict report", folder: "garden-planner", host: "local" }],
        activity: [],
      },
    ],
  };
}

