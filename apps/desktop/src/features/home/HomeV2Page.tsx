import { useMemo } from "react";
import type { ActivitySegment, AppIconMap, ClassificationOptions } from "@drifty/domain";
import type { CompactHistoryLoad, CompactHistoryRange } from "../dashboard/compactHistoryCache";
import { useLocalization } from "../localization/LocalizationContext";
import type { AchievementItem } from "../achievements/useAchievements";
import { useHomeModel } from "./useHomeModel";
import { ConceptChat, ConceptFeed } from "./voiceConcepts";
import { CronusHome, PICKUP_CONCEPTS, PickupHome, TimingHome, type PickupConcept } from "./homePickup";
import { previewPhoneTimeBlocks } from "../phone-time/phoneFlowCells";
import { shiftIsoDate } from "@drifty/domain";
import type { HomeLang } from "./homeCards";
import { FlowDsHome } from "./homeFlowDs";
import { F7Home, F7_CONTENTS, F7_TONES, type F7Content, type F7Tone } from "./homeF7";
import { VOICE_VARIANTS, type VoiceVariant } from "./homeVoice";
import { STORY_VARIANTS, type StoryVariant } from "./homeStories";

/*
 * Home preview (owner review 2026-11-27): loads the records and draws the
 * Home built from the app's own parts and tokens (homeFlowDs). The earlier
 * explorations (A/B/C, F1–F5) live on as captures in the review file.
 * Dev-server preview only (?homePreview=1; ?homeAt=HH:MM pins the clock).
 */

const COPY = {
  ko: { nav: "홈", loading: "기록을 불러오는 중이에요", failed: "기록을 불러오지 못했어요" },
  en: { nav: "Home", loading: "Loading your records", failed: "Couldn't load your records" },
};

function previewClock(): string | null {
  if (typeof window === "undefined") return null;
  const clock = new URLSearchParams(window.location.search).get("homeAt");
  return clock && /^\d{1,2}:\d{2}$/.test(clock) ? clock : null;
}

function previewVoice(): VoiceVariant {
  if (typeof window === "undefined") return "q";
  const voice = new URLSearchParams(window.location.search).get("homeVoice") as VoiceVariant | null;
  return voice && VOICE_VARIANTS.includes(voice) ? voice : "q";
}

function previewConcept(): "c2" | "c5" | PickupConcept | null {
  if (typeof window === "undefined") return null;
  const concept = new URLSearchParams(window.location.search).get("homeConcept");
  return concept === "c2" || concept === "c5" ? concept : PICKUP_CONCEPTS.find((value) => value === concept) ?? null;
}

function previewStory(): StoryVariant | null {
  if (typeof window === "undefined") return null;
  const story = new URLSearchParams(window.location.search).get("homeStory") as StoryVariant | null;
  return story && STORY_VARIANTS.includes(story) ? story : null;
}

function previewLayout(): "flow6" | "flow7" {
  if (typeof window === "undefined") return "flow7";
  return new URLSearchParams(window.location.search).get("homeV2") === "flow6" ? "flow6" : "flow7";
}

function previewTone(): F7Tone {
  if (typeof window === "undefined") return "t1";
  const tone = new URLSearchParams(window.location.search).get("homeTone") as F7Tone | null;
  return tone && F7_TONES.includes(tone) ? tone : "t1";
}

function previewContent(): F7Content {
  if (typeof window === "undefined") return "c1";
  const content = new URLSearchParams(window.location.search).get("homeContent") as F7Content | null;
  return content && F7_CONTENTS.includes(content) ? content : "c1";
}

export type HomeV2PageProps = {
  readonly loadHistory: (range: CompactHistoryRange) => Promise<CompactHistoryLoad>;
  readonly recentSegments: readonly ActivitySegment[];
  readonly classificationOptions: ClassificationOptions;
  readonly startOfDayMinutes: number;
  readonly goalHours: number | null;
  readonly achievements: readonly AchievementItem[];
  readonly appIcons?: AppIconMap;
  readonly onOpenDay: () => void;
  readonly onOpenWeek: () => void;
  readonly onOpenAchievements: () => void;
  readonly onAsk: (question: string) => void;
};

export function HomeV2Page({ loadHistory, recentSegments, classificationOptions, startOfDayMinutes, goalHours, achievements, appIcons = {}, onOpenDay, onOpenWeek, onOpenAchievements, onAsk }: HomeV2PageProps) {
  const { effectiveLanguage } = useLocalization();
  const lang: HomeLang = effectiveLanguage === "ko" ? "ko" : "en";
  const clock = useMemo(previewClock, []);
  const voice = useMemo(previewVoice, []);
  const story = useMemo(previewStory, []);
  const layout = useMemo(previewLayout, []);
  const concept = useMemo(previewConcept, []);
  const tone = useMemo(previewTone, []);
  const content = useMemo(previewContent, []);
  const model = useHomeModel({ loadHistory, recentSegments, classificationOptions, startOfDayMinutes, goalHours, clock });

  if (!model || model === "failed") {
    return <div className="page hf"><p className="hf-sub">{model === "failed" ? COPY[lang].failed : COPY[lang].loading}</p></div>;
  }
  if (concept === "t1a" || concept === "t1b") return <TimingHome variant={concept === "t1a" ? "a" : "b"} model={model} lang={lang} appIcons={appIcons} phone={previewPhoneTimeBlocks(model.today, startOfDayMinutes)} phoneYesterday={previewPhoneTimeBlocks(shiftIsoDate(model.today, -1), startOfDayMinutes)} onOpenDay={onOpenDay} />;
  if (concept === "k1" || concept === "k2") return <CronusHome variant={concept === "k1" ? "a" : "b"} model={model} lang={lang} appIcons={appIcons} phone={previewPhoneTimeBlocks(model.today, startOfDayMinutes)} phoneYesterday={previewPhoneTimeBlocks(shiftIsoDate(model.today, -1), startOfDayMinutes)} onOpenDay={onOpenDay} />;
  if (concept && concept !== "c2" && concept !== "c5") return <PickupHome concept={concept} model={model} lang={lang} appIcons={appIcons} onOpenDay={onOpenDay} onOpenWeek={onOpenWeek} />;
  if (concept === "c2") return <ConceptChat model={model} lang={lang} appIcons={appIcons} onAsk={onAsk} />;
  if (concept === "c5") return <ConceptFeed model={model} lang={lang} appIcons={appIcons} onAsk={onAsk} onOpenDay={onOpenDay} />;
  if (layout === "flow7") return <F7Home tone={tone} content={content} model={model} lang={lang} appIcons={appIcons} achievements={achievements} onOpenDay={onOpenDay} onOpenWeek={onOpenWeek} onOpenAchievements={onOpenAchievements} onAsk={onAsk} />;
  return <FlowDsHome voice={voice} story={story} model={model} lang={lang} appIcons={appIcons} achievements={achievements} onOpenDay={onOpenDay} onOpenWeek={onOpenWeek} onOpenAchievements={onOpenAchievements} onAsk={onAsk} />;
}

/** The sidebar item for the preview, at the top of the list like the old Home. */
export function HomeNavItem({ active, collapsed, onOpen }: { readonly active: boolean; readonly collapsed: boolean; readonly onOpen: () => void }) {
  const { effectiveLanguage } = useLocalization();
  const label = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("homeConcept")?.startsWith("c") ? "Drifty" : COPY[effectiveLanguage === "ko" ? "ko" : "en"].nav;
  return (
    <button type="button" className={"nav-item" + (active ? " active" : "")} aria-current={active ? "page" : undefined} onClick={onOpen}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" width={18} height={18} aria-hidden="true">
        <path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1v-8.5Z" />
      </svg>
      <span>{label}</span>
      {collapsed ? <span className="nav-item__hover-label" aria-hidden="true">{label}</span> : null}
    </button>
  );
}
