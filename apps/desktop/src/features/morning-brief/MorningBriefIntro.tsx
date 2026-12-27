import { useEffect, useState } from "react";
import codexIcon from "../../assets/agent-tools/codex_light.svg";
import claudeIcon from "../../assets/agent-tools/claude-ai-icon.svg";
import driftyIcon from "../../assets/drifty-icon.png";
import { DISPLAY_LANGUAGES } from "../localization/languageCatalog";
import { useLocalization } from "../localization/LocalizationContext";
import { GuidePhrases } from "../onboarding/guideLineBreaks";
import { PROVIDER_NAMES } from "./MorningBriefParts";
import { Empty, GhostRibbon, NamedRibbon, StandupHeader, UseMark, categoryColor, useClock, usePlaceName, useSpan, useStandupCopy, type AppIconLookup } from "./MorningBriefStandup";
import type { BriefProvider, BriefRecord, BriefStretch } from "./briefTypes";
import type { MorningBriefController } from "./useMorningBrief";

/**
 * Where the introduction happens; the owner is choosing (?briefIntro=, dev server). All three draw
 * the person's own yesterday from this computer's records, with nothing sent before the choice.
 *   place   on the briefing's own page, whose right side it holds until the list is there
 *   window  the whole window, with yesterday running across it into today
 *   anchor  a small card under the Calendar's briefing button, the Calendar left as it is
 */
export const INTRO_LAYOUTS = ["place", "window", "anchor"] as const;
export type IntroLayout = (typeof INTRO_LAYOUTS)[number];

/** What makes it and what goes there, always on screen before the choice. */
function Maker({ provider }: { readonly provider: BriefProvider | null }) {
  const { t } = useLocalization();
  const name = provider ? PROVIDER_NAMES[provider] : "";
  const copy = provider === null
    ? { title: t("brief.intro.noneTitle"), body: t("brief.needsCli") }
    : provider === "cloud"
      ? { title: t("brief.intro.cloudTitle"), body: t("brief.intro.cloudBody") }
      : { title: t("brief.intro.cliTitle", { provider: name }), body: t("brief.intro.cliBody", { provider: name }) };
  const icon = provider === "codex" ? codexIcon : provider === "claude" ? claudeIcon : provider === "cloud" ? driftyIcon : null;
  return (
    <div className="mbn-maker">
      {icon ? <img src={icon} alt="" data-agent={provider} /> : null}
      <div><strong>{copy.title}</strong><p>{copy.body}</p></div>
    </div>
  );
}

function Actions({ on, provider, onEnable, onLater, onShow }: IntroActions & { readonly provider: BriefProvider | null }) {
  const { t } = useLocalization();
  return (
    <div className="mbn-actions">
      {provider === null ? null : (
        <button type="button" className="app-btn app-btn--primary morning-brief__initial" onClick={on ? onShow : onEnable}>
          {on ? t("brief.intro.show") : t("brief.intro.enable")}
        </button>
      )}
      <button type="button" className={"app-btn app-btn--quiet" + (provider === null ? " morning-brief__initial" : "")} onClick={onLater}>
        {on ? t("brief.intro.skip") : t("brief.intro.later")}
      </button>
    </div>
  );
}

function Words() {
  const { effectiveLanguage, t } = useLocalization();
  return (
    <div className="mbn-words">
      <h2><GuidePhrases text={t("brief.intro.title")} language={effectiveLanguage} /></h2>
      <p><GuidePhrases text={t("brief.intro.lead")} language={effectiveLanguage} /></p>
    </div>
  );
}

/** The day's first and last recorded minute, ending at the day's own end. */
function dayEnds(record: BriefRecord): readonly [number, number] | null {
  if (record.dayRuns.length === 0) return null;
  const from = Math.min(...record.dayRuns.map((run) => run.from));
  const to = Math.min(Math.max(...record.dayRuns.map((run) => run.to)), 24 * 60 + record.dayStartMinutes);
  return [from, Math.max(from + 60, to)];
}

/** Yesterday as one flat band, left to right. */
function DayBand({ record, ends }: { readonly record: BriefRecord; readonly ends: readonly [number, number] }) {
  const [from, to] = ends;
  const at = (minute: number) => ((Math.min(minute, to) - from) / (to - from)) * 100;
  return (
    <div className="mbn-band" aria-hidden="true">
      {record.dayRuns.map((run, index) => (
        <i key={index} style={{ left: at(run.from) + "%", width: Math.max(0.15, at(run.to) - at(run.from)) + "%", background: categoryColor(run.category) }} />
      ))}
    </div>
  );
}

/** The longest stretches whose names fit beside each other under the band, in the order they happened. */
export function stretchesThatFit(places: readonly { readonly at: number; readonly weight: number }[], room: number): number[] {
  const kept: number[] = [];
  places.map((_, index) => index).sort((a, b) => places[b].weight - places[a].weight).forEach((index) => {
    if (kept.every((other) => Math.abs(places[other].at - places[index].at) >= room)) kept.push(index);
  });
  return kept.sort((a, b) => places[a].at - places[b].at);
}

/** The share of the band one name takes. */
const NAME_ROOM = 25;

/** Yesterday across the window: its long stretches named over it, the night after it, then today begun and still open. */
function Horizon({ record, today, icons }: { readonly record: BriefRecord | null; readonly today: string; readonly icons: AppIconLookup }) {
  const { effectiveLanguage, t } = useLocalization();
  const locale = DISPLAY_LANGUAGES.find((entry) => entry.value === effectiveLanguage)?.locale ?? "en-US";
  const clock = useClock();
  const span = useSpan();
  const name = usePlaceName();
  const date = (day: string) => new Intl.DateTimeFormat(locale, { month: "long", day: "numeric", weekday: "short" }).format(new Date(day + "T12:00:00"));
  const ends = record ? dayEnds(record) : null;
  const midnight = record ? new Date(record.sourceDay + "T00:00:00").getTime() : 0;
  const place = (stretch: BriefStretch) => {
    if (!ends) return 0;
    const at = (((new Date(stretch.from).getTime() - midnight) / 60_000 - ends[0]) / (ends[1] - ends[0])) * 100;
    // One that began near the end is named against it.
    return Math.min(100 - NAME_ROOM, Math.max(0, at));
  };
  const stretches = record?.stretches ?? [];
  const shown = stretchesThatFit(stretches.map((stretch) => ({ at: place(stretch), weight: stretch.seconds })), NAME_ROOM);
  return (
    <div className="mbn-horizon">
      <div className="mbn-horizon__yesterday">
        <p className="mbn-horizon__day">{record ? date(record.sourceDay) : null}{record && record.seconds > 0 ? <em>{span(record.seconds)}</em> : null}</p>
        {record && ends ? <DayBand record={record} ends={ends} /> : <div className="mbn-band" aria-hidden="true" />}
        <ul className="mbn-horizon__names">
          {shown.map((index) => (
            <li key={index} data-end={place(stretches[index]) === 100 - NAME_ROOM || undefined} style={{ left: place(stretches[index]) + "%", width: NAME_ROOM + "%" }}>
              <strong><UseMark use={stretches[index]} icons={icons} />{name(stretches[index])}</strong>
              <em>{clock(stretches[index].from)}–{clock(stretches[index].to)}</em>
            </li>
          ))}
        </ul>
      </div>
      <span className="mbn-horizon__night" aria-hidden="true" />
      <div className="mbn-horizon__today">
        <p className="mbn-horizon__day">{date(today)}</p>
        <div className="mbn-band">
          <p className="mbn-horizon__next">
            <svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6" /></svg>
            {t("brief.standup.today")}
          </p>
        </div>
      </div>
    </div>
  );
}

type IntroActions = {
  /** Already on for this person (a CLI they connected in Drifty): shown once, with the briefing in place of the choice. */
  readonly on: boolean;
  readonly onEnable: () => void;
  readonly onLater: () => void;
  /** Already on: from the introduction to the briefing. */
  readonly onShow: () => void;
};

/** The introduction: what the briefing gives, what makes it and what is sent there, over the person's own yesterday. */
export function MorningBriefIntro({ layout, controller, icons, ...actions }: IntroActions & {
  readonly layout: IntroLayout;
  readonly controller: MorningBriefController;
  readonly icons: AppIconLookup;
}) {
  const s = useStandupCopy();
  const { t } = useLocalization();
  const { provider, readRecord, today } = controller;
  // This computer's own records only; no conversation is read and nothing is sent.
  useEffect(() => { readRecord(today); }, [readRecord, today]);
  const record = controller.recordFor(today);
  // It opens on its button; the focus ring waits until the person uses the keyboard.
  const [keyboard, setKeyboard] = useState(false);
  useEffect(() => {
    const mark = (event: KeyboardEvent) => { if (!event.metaKey && !event.ctrlKey) setKeyboard(true); };
    window.addEventListener("keydown", mark, true);
    return () => window.removeEventListener("keydown", mark, true);
  }, []);

  if (layout === "place") {
    return (
      <div className="mb-drawer mb-list sb sb--split mbn-place mbn" data-keyboard={keyboard || undefined} data-fit="fillRight">
        <StandupHeader morning={today} />
        <div className="sb-split">
          <section className="sb-pane sb-pane--yesterday">
            <h3 className="sb-pane__title">{s.yesterday}</h3>
            {!record ? <GhostRibbon /> : record.dayRuns.length > 0 ? <NamedRibbon record={record} icons={icons} /> : <Empty>{t("brief.day.noRecord")}</Empty>}
          </section>
          <section className="sb-pane sb-pane--today">
            <div className="mbn-stand">
              <Words />
              <Maker provider={provider} />
              <Actions provider={provider} {...actions} />
            </div>
          </section>
        </div>
      </div>
    );
  }
  if (layout === "window") {
    return (
      <div className="mbn mbn-window" data-keyboard={keyboard || undefined}>
        <div className="mbn-window__drag" data-tauri-drag-region aria-hidden="true" />
        <Words />
        <Horizon key={record ? "read" : "reading"} record={record} today={today} icons={icons} />
        <footer>
          <Maker provider={provider} />
          <Actions provider={provider} {...actions} />
        </footer>
      </div>
    );
  }
  const ends = record ? dayEnds(record) : null;
  return (
    <div className="mbn mbn-anchor" data-keyboard={keyboard || undefined}>
      {record && ends ? <DayBand record={record} ends={ends} /> : null}
      <Words />
      <Maker provider={provider} />
      <Actions provider={provider} {...actions} />
    </div>
  );
}
