import { useState } from "react";
import type { AppIconMap } from "@drifty/domain";
import { ModalPresence } from "../../components/ModalPresence";
import { useLocalization } from "../localization/LocalizationContext";
import { topCard, type HomeLang } from "./homeCards";
import { VoiceDetail, voiceCopy } from "./homeVoice";
import { useHomeModel, type HomeModelInputs } from "./useHomeModel";
import { ConceptMarks, ConceptMoment, ConceptSheet } from "./voiceConcepts";
import "./home-ds.css";
import "./your-day-voice.css";

/*
 * Drifty's sentence on Your Day (owner review 2026-12-02): instead of a
 * separate Home, Your Day stays the first screen and Drifty says one thing
 * about today on it; the evidence opens in the standard dialog. Three places
 * to compare: y1 above the page, y2 at the top of the timeline column, y3 as
 * a line under the page title. Dev-server preview only (?yourDayVoice=…).
 */

export type YourDayVoicePlacement = "y1" | "y2" | "y3" | "c1" | "c3" | "c4";
export const YOUR_DAY_VOICE_PLACEMENTS: readonly YourDayVoicePlacement[] = ["y1", "y2", "y3", "c1", "c3", "c4"];

export function YourDayVoice({ placement, appIcons, onAsk, onOpenDay = () => undefined, ...inputs }: HomeModelInputs & {
  readonly placement: YourDayVoicePlacement; readonly appIcons: AppIconMap; readonly onAsk: (q: string) => void; readonly onOpenDay?: () => void;
}) {
  const { effectiveLanguage } = useLocalization();
  const lang: HomeLang = effectiveLanguage === "ko" ? "ko" : "en";
  const model = useHomeModel(inputs);
  const [open, setOpen] = useState(false);
  if (!model || model === "failed") return null;
  if (placement === "c1") return <ConceptMoment model={model} lang={lang} appIcons={appIcons} onAsk={onAsk} onOpenDay={onOpenDay} />;
  if (placement === "c3") return <ConceptSheet model={model} lang={lang} appIcons={appIcons} onAsk={onAsk} />;
  if (placement === "c4") return <ConceptMarks model={model} lang={lang} appIcons={appIcons} onAsk={onAsk} />;
  const c = voiceCopy(lang);
  const card = topCard(model, lang);
  const dialog = (
    <ModalPresence onDismiss={() => setOpen(false)}>
      {open ? <VoiceDetail card={card} model={model} c={c} appIcons={appIcons} onAsk={onAsk} onClose={() => setOpen(false)} /> : null}
    </ModalPresence>
  );
  if (placement === "y3") {
    return (
      <div className="ydv-line">
        <button type="button" className="ydv-line__open" onClick={() => setOpen(true)} aria-haspopup="dialog">
          <span className="ydv-line__who">Drifty</span>
          <span className="ydv-line__text">{card.title}</span>
          <span className="ydv-line__more">{c.details} →</span>
        </button>
        {dialog}
      </div>
    );
  }
  return (
    <section className={"ydv ydv--" + placement} aria-label={card.kicker}>
      <button type="button" className="ydv__open" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <span className="ydv__text">
          <span className="ydv__title">{card.title}</span>
          {card.body ? <span className="ydv__body">{card.body}</span> : null}
        </span>
        <span className="ydv__more">{c.details} →</span>
      </button>
      {dialog}
    </section>
  );
}
