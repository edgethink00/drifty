import { useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { ModalCloseButton } from "../../components/ModalCloseButton";
import { ModalPresence } from "../../components/ModalPresence";
import { useModalDismiss } from "../../lib/useModalDismiss";
import { useOverlayDismiss } from "../../lib/useOverlayDismiss";
import { FeatureNewBadge } from "../discovery/FeatureNewBadge";
import { useLocalization } from "../localization/LocalizationContext";
import type { TranslationKey } from "../localization/translations";
import { PetModeCat } from "../pet-mode/PetModeCat";
import {
  isSeasonalPetAccessory,
  petAccessoryChipImage,
  usePetAccessory,
  type PetAccessoryId,
} from "../pet-mode/petAccessories";
import { getPetModeCoatSpec, getPetModeCoatStyle, type PetModeCoat } from "../pet-mode/petModeCoats";
import { petSkinRadioKey } from "./PetSkinDialog";
import "./pet-skin-picker.css";
import "./pet-accessory-picker.css";
import { PET_ACCESSORY_MENU_LABEL_KEYS as PET_ACCESSORY_LABEL_KEYS } from "../pet-mode/petAccessoryLabels";

/** Item chips shown in the row beside None; the rest open from More, like skins. */
export const PET_ACCESSORY_QUICK_SLOTS = 4;

/**
 * Items sit right under the skin they are worn over, on the same chips and
 * grey plate, but each chip shows the item alone: the Skin row answers which
 * cat, this row which item, and the preview above shows them together. Like
 * the skin row it keeps a fixed number of chips and opens the rest from More;
 * a worn item outside the quick chips takes the last one.
 */
export function PetAccessoryRow({ isNew, coat }: { readonly isNew: boolean; readonly coat: PetModeCoat }) {
  const { t } = useLocalization();
  const [{ shown, available }, setAccessory] = usePetAccessory();
  const [open, setOpen] = useState(false);
  if (available.length === 0) return null;
  const items = available.slice(0, PET_ACCESSORY_QUICK_SLOTS);
  if (shown && !items.includes(shown)) items[items.length - 1] = shown;
  const options: readonly (PetAccessoryId | null)[] = [null, ...items];
  const hasMore = available.length > PET_ACCESSORY_QUICK_SLOTS;
  return (
    <div data-setting-id="settings.pet.accessory" className="settings-row settings-row--pet-accessory">
      <div>
        <div className="lbl settings-block__title-with-badge">{t("settings.pet.accessory")}{isNew ? <FeatureNewBadge /> : null}</div>
      </div>
      <div className="ctrl">
        <div className="pet-skin-quick-row">
          <div className="pet-coat-picker" role="radiogroup" aria-label={t("settings.pet.accessory")} onKeyDown={petSkinRadioKey}>
            {options.map((id) => (
              <PetAccessoryChip key={id ?? "none"} id={id} selected={id === shown} onPick={() => setAccessory(id)} />
            ))}
          </div>
          {hasMore ? (
            <button type="button" className="pet-skin-more" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
              <span aria-hidden="true">···</span><span>{t("settings.pet.skinMore")}</span>
            </button>
          ) : null}
        </div>
      </div>
      {createPortal(<ModalPresence>{open ? (
        <PetAccessoryDialog coat={coat} shown={shown} available={available} onPick={setAccessory} onClose={() => setOpen(false)} />
      ) : null}</ModalPresence>, document.body)}
    </div>
  );
}

function PetAccessoryChip({ id, selected, onPick, describedBy }: {
  readonly id: PetAccessoryId | null;
  readonly selected: boolean;
  readonly onPick: () => void;
  readonly describedBy?: string;
}) {
  const { t } = useLocalization();
  const label = id ? t(PET_ACCESSORY_LABEL_KEYS[id]) : t("settings.pet.accessoryNone");
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      aria-label={label}
      aria-describedby={describedBy}
      title={label}
      tabIndex={selected ? 0 : -1}
      className={`pet-coat-swatch${selected ? " is-selected" : ""}`}
      data-accessory-option={id ?? "none"}
      onClick={onPick}
    >
      <span className="pet-coat-swatch__cat pet-accessory-chip__art" aria-hidden="true">
        {id ? <img src={petAccessoryChipImage(id)} alt="" draggable={false} /> : <PetAccessoryNoneMark />}
      </span>
      <span className="pet-coat-swatch__label">{label}</span>
    </button>
  );
}

function PetAccessoryNoneMark() {
  return (
    <svg viewBox="0 0 40 40" className="pet-accessory-chip__none">
      <circle cx="20" cy="20" r="11" fill="none" stroke="currentColor" strokeWidth="2.4" />
      <path d="M12.5 27.5 27.5 12.5" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Every item in the skin dialog's frame: the cat wearing the current pick on
 * the left, items grouped by season and everyday on the right. Picking puts
 * the item on at once, as the row does.
 */
function PetAccessoryDialog({ coat, shown, available, onPick, onClose }: {
  readonly coat: PetModeCoat;
  readonly shown: PetAccessoryId | null;
  readonly available: readonly PetAccessoryId[];
  readonly onPick: (id: PetAccessoryId | null) => void;
  readonly onClose: () => void;
}) {
  const { t } = useLocalization();
  useModalDismiss(onClose);
  const overlay = useOverlayDismiss(onClose);
  const spec = getPetModeCoatSpec(coat);
  const seasonal = available.filter(isSeasonalPetAccessory);
  const everyday = available.filter((id) => !isSeasonalPetAccessory(id));
  const groups: readonly { readonly key: string; readonly label: TranslationKey; readonly items: readonly (PetAccessoryId | null)[] }[] = [
    ...(seasonal.length > 0 ? [{ key: "season", label: "settings.pet.accessoryGroupSeason" as TranslationKey, items: seasonal }] : []),
    { key: "everyday", label: "settings.pet.accessoryGroupEveryday", items: [null, ...everyday] },
  ];
  return (
    <div className="auth-modal__overlay pet-skin-overlay" {...overlay}>
      <section className="modal-shell pet-skin-dialog pet-accessory-dialog" data-modal-variant="workspace" role="dialog" aria-modal="true"
        aria-label={t("settings.pet.accessory")} onClick={(event) => event.stopPropagation()}>
        <ModalCloseButton label={t("settings.proLooks.close")} onClick={onClose} />
        <div className="pet-skin-preview">
          <div className="pet-skin-preview__core">
            <div className="pet-skin-preview__art pet-accessory-dialog__stage" aria-hidden="true" style={{
              ...getPetModeCoatStyle(coat),
              "--pet-fur": spec.fur,
              "--pet-ink": spec.ink,
              "--pet-raster-filter": `url("#pet-mode-coat-${coat}")`,
            } as CSSProperties}>
              <div className="pet-accessory-dialog__cat">
                <PetModeCat coat={coat} phase="idle" facing="right" pawFrame={0} publishHitRegion={false} decorative accessory={shown} />
              </div>
            </div>
            <div className="pet-skin-preview__name" aria-live="polite">
              {shown ? t(PET_ACCESSORY_LABEL_KEYS[shown]) : t("settings.pet.accessoryNone")}
            </div>
          </div>
        </div>
        <div className="pet-skin-list">
          <div role="radiogroup" aria-label={t("settings.pet.accessory")} onKeyDown={petSkinRadioKey}>
            {groups.map((group) => (
              <div className="pet-skin-group" key={group.key}>
                <span className="pet-skin-group__name" id={`pet-accessory-group-${group.key}`}>{t(group.label)}</span>
                <div className="pet-skin-group__chips pet-accessory-dialog__chips">
                  {group.items.map((id) => (
                    <PetAccessoryChip key={id ?? "none"} id={id} selected={id === shown} onPick={() => onPick(id)}
                      describedBy={`pet-accessory-group-${group.key}`} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}

