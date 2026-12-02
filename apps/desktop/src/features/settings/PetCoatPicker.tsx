import { isLookPending } from "../pro-looks/proLooks";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ModalPresence } from "../../components/ModalPresence";
import { PET_MODE_QUICK_COATS, createPetModeCustomCoat } from "../pet-mode/petModeCoats";
import { PetSkinDialog, PetSkinSwatch, petSkinRadioKey } from "./PetSkinDialog";
import { Toggle } from "../../components/Toggle";
import { SettingsSelect } from "./SettingsSelect";
import {
  PET_MODE_SIZES,
  type PetModeCoat,
  type PetModeSize,
} from "../pet-mode/petModeData";
import { usePetPresenceMode, type PetPresenceMode } from "../pet-mode/petPresenceMode";
import { petAccessoryChipImage, usePetAccessory, type PetAccessoryId } from "../pet-mode/petAccessories";
import { clipPetName, normalizePetName, usePetName } from "../pet-mode/petName";
import { useLocalization } from "../localization/LocalizationContext";
import type { TranslationKey } from "../localization/translations";
import { ProLookRowNote } from "../pro-looks/ProLookViews";
import { FeatureNewBadge } from "../discovery/FeatureNewBadge";
import { useProLooks } from "../pro-looks/useProLooksController";

export { localizedPetCoatLabel } from "../pro-looks/proLookCatalog";
export { PetCoatSwatchCat } from "./PetCoatSwatchCat";

// Power and style are separate controls on purpose: the account menu already
// presents the pet as an on/off checkbox. Presence stays disabled while off so
// that choice is visibly preserved; appearance stays editable because the
// preview still shows the dormant cat.
const PET_PRESENCE_MODES: ReadonlyArray<{
  readonly value: PetPresenceMode;
  readonly labelKey: TranslationKey;
  readonly descriptionKey: TranslationKey;
}> = [
  { value: "always", labelKey: "settings.pet.presenceAlways", descriptionKey: "settings.pet.presenceAlwaysDescription" },
  { value: "drift_only", labelKey: "settings.pet.presenceDriftOnly", descriptionKey: "settings.pet.presenceDriftOnlyDescription" },
];

export function PetSettings({
  enabled,
  onEnabledChange,
  coat,
  onCoatChange,
  size,
  onSizeChange,
  accessoryNew = false,
}: {
  readonly enabled: boolean;
  readonly onEnabledChange: (enabled: boolean) => void;
  readonly coat: PetModeCoat;
  readonly onCoatChange: (coat: PetModeCoat) => void;
  readonly size: PetModeSize;
  readonly onSizeChange: (size: PetModeSize) => void;
  /** Marks the Accessory row as new for this visit. */
  readonly accessoryNew?: boolean;
}) {
  const { t } = useLocalization();
  const [presenceMode, setPresenceMode] = usePetPresenceMode();
  // Plain options, matching every other settings select. The row description
  // below the label carries the current choice's sentence instead.
  const presenceOptions = PET_PRESENCE_MODES.map((option) => ({
    value: option.value,
    label: t(option.labelKey),
  }));
  const description = PET_PRESENCE_MODES.find((option) => option.value === presenceMode)?.descriptionKey
    ?? "settings.pet.presenceAlwaysDescription";
  return (
    <>
      <div data-setting-id="settings.pet.show" className="settings-row settings-row--pet-mode settings-row--group-start" role="group" aria-label={t("settings.pet.title")}>
        <div>
          {/* The block heading already says "Desktop pet"; this row names the
              action, matching "Drift alerts / Show drift alerts" next door and
              the account menu's own "Show pet". */}
          <div className="lbl">{t("settings.pet.show")}</div>
        </div>
        <div className="ctrl">
          <Toggle checked={enabled} onChange={onEnabledChange} ariaLabel={t("settings.pet.toggleAria")} />
        </div>
      </div>
      <PetNameRow />
      <div data-setting-id="settings.pet.presence" className={`settings-row settings-row--pet-presence${enabled ? "" : " settings-row--disabled"}`}>
        <label>
          <div className="lbl">{t("settings.pet.presence")}</div>
          <div className="desc">{t(description)}</div>
        </label>
        <div className="ctrl">
          <SettingsSelect
            ariaLabel={t("settings.pet.presence")}
            value={presenceMode}
            options={presenceOptions}
            disabled={!enabled}
            onChange={setPresenceMode}
          />
        </div>
      </div>
      {/* Keep appearance editable so the dormant preview can still be dressed. */}
      <PetCoatPicker value={coat} onChange={onCoatChange} />
      <PetAccessoryRow isNew={accessoryNew} />
      <PetSizePicker value={size} onChange={onSizeChange} />
    </>
  );
}

const PET_ACCESSORY_LABEL_KEYS: Readonly<Record<PetAccessoryId, TranslationKey>> = {
  "santa-hat": "settings.pet.accessoryNames.santa-hat",
};

/** Item chips shown in the row beside None; more items will open a picker like More skins. */
export const PET_ACCESSORY_QUICK_SLOTS = 4;

/**
 * Items sit right under the skin they are worn over, on the same chips and
 * grey plate, but each chip shows the item alone: the Skin row answers which
 * cat, this row which item, and the preview above shows them together. The
 * row exists only while something can be worn.
 */
function PetAccessoryRow({ isNew }: { readonly isNew: boolean }) {
  const { t } = useLocalization();
  const [{ shown, available }, setAccessory] = usePetAccessory();
  if (available.length === 0) return null;
  // Like the skin row: a worn item outside the quick slots takes the last one.
  const items = available.slice(0, PET_ACCESSORY_QUICK_SLOTS);
  if (shown && !items.includes(shown)) items[items.length - 1] = shown;
  const options: readonly (PetAccessoryId | null)[] = [null, ...items];
  return (
    <div data-setting-id="settings.pet.accessory" className="settings-row settings-row--pet-accessory">
      <div>
        <div className="lbl settings-block__title-with-badge">{t("settings.pet.accessory")}{isNew ? <FeatureNewBadge /> : null}</div>
      </div>
      <div className="ctrl">
        <div className="pet-coat-picker" role="radiogroup" aria-label={t("settings.pet.accessory")} onKeyDown={petSkinRadioKey}>
          {options.map((id) => {
            const label = id ? t(PET_ACCESSORY_LABEL_KEYS[id]) : t("settings.pet.accessoryNone");
            const selected = id === shown;
            return (
              <button
                key={id ?? "none"}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={label}
                title={label}
                tabIndex={selected ? 0 : -1}
                className={`pet-coat-swatch${selected ? " is-selected" : ""}`}
                data-accessory-option={id ?? "none"}
                onClick={() => setAccessory(id)}
              >
                <span className="pet-coat-swatch__cat pet-accessory-chip__art" aria-hidden="true">
                  {id ? <img src={petAccessoryChipImage(id)} alt="" draggable={false} /> : <PetAccessoryNoneMark />}
                </span>
                <span className="pet-coat-swatch__label">{label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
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
 * The cat's name, for people who skipped naming it in the intro or turned it on here. Like
 * appearance it stays editable while the cat is off. Enter or leaving the field saves; Escape
 * restores the saved name; an empty field removes the name.
 */
function PetNameRow() {
  const { t } = useLocalization();
  const inputId = useId();
  const [name, setName] = usePetName();
  const [draft, setDraft] = useState(name);
  const editing = useRef(false);
  const cancelled = useRef(false);
  useEffect(() => { if (!editing.current) setDraft(name); }, [name]);
  const finish = () => {
    editing.current = false;
    if (cancelled.current) {
      cancelled.current = false;
      setDraft(name);
      return;
    }
    const next = normalizePetName(draft);
    setDraft(next);
    if (next !== name) setName(next);
  };
  return (
    <div data-setting-id="settings.pet.name" className="settings-row settings-row--pet-name">
      <label htmlFor={inputId}>
        <div className="lbl">{t("petName.settingsLabel")}</div>
        <div className="desc">{t("petName.settingsDescription")}</div>
      </label>
      <div className="ctrl">
        <input
          id={inputId}
          className="settings-input"
          type="text"
          value={draft}
          autoComplete="off"
          spellCheck={false}
          placeholder={t("petName.settingsPlaceholder")}
          onFocus={() => { editing.current = true; }}
          onChange={(event) => setDraft(clipPetName(event.target.value))}
          onBlur={finish}
          onKeyDown={(event) => {
            if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
            if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); cancelled.current = true; event.currentTarget.blur(); }
          }}
        />
      </div>
    </div>
  );
}

function PetSizePicker({
  value,
  onChange,
  disabled = false,
}: {
  readonly value: PetModeSize;
  readonly onChange: (size: PetModeSize) => void;
  readonly disabled?: boolean;
}) {
  const { t } = useLocalization();
  return (
    <div data-setting-id="settings.pet.size" className={`settings-row settings-row--pet-size${disabled ? " settings-row--disabled" : ""}`}>
      <div>
        <div className="lbl">{t("settings.pet.size")}</div>
      </div>
      <div className="ctrl">
        <div className="settings-mode-switch settings-mode-switch--compact" role="radiogroup" aria-label={t("settings.pet.size")} aria-disabled={disabled}>
          {PET_MODE_SIZES.map((size) => (
            <button
              key={size}
              type="button"
              className={`settings-mode-option${size === value ? " is-active" : ""}`}
              role="radio"
              aria-checked={size === value}
              disabled={disabled}
              onClick={() => onChange(size)}
            >
              <span>{size}%</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

// Five representative skins plus More keep the row stable as the catalog grows.
// Picking a skin outside the representatives replaces only the fifth slot.
export function PetCoatPicker({ value, onChange, disabled = false }: {
  readonly value: PetModeCoat;
  readonly onChange: (coat: PetModeCoat) => void;
  readonly disabled?: boolean;
}) {
  const { t } = useLocalization();
  const looks = useProLooks();
  const latestLooks = useRef(looks);
  latestLooks.current = looks;
  useEffect(() => () => {
    const current = latestLooks.current;
    if (current?.popover?.look.kind === "coat") current.closePopover();
  }, []);
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState<PetModeCoat>(() => value.startsWith("custom-") ? value : createPetModeCustomCoat(18,74));
  useEffect(() => {
    if (value.startsWith("custom-")) setCustom(value);
  }, [value]);
  // The pending account/Pro flow now owns the try-on; close only the picker.
  const unlock = () => { looks?.unlock(); setOpen(false); };
  const slots: PetModeCoat[] = [...PET_MODE_QUICK_COATS];
  if (!slots.includes(value)) slots[4] = value;
  const pick = (coat: PetModeCoat) => looks ? looks.pick({ kind: "coat", id: coat }) : onChange(coat);
  const close = () => { looks?.closePopover(); setOpen(false); };
  return (
    <div data-setting-id="settings.pet.coat" className={`settings-row settings-row--pet-coat${disabled ? " settings-row--disabled" : ""}`}>
      <div><div className="lbl">{t("settings.pet.coat")}</div></div>
      <div className="ctrl">
        <div className="pet-skin-quick-row">
          <div className="pet-coat-picker" role="radiogroup" aria-label={t("settings.pet.coat")} aria-disabled={disabled} onKeyDown={petSkinRadioKey}>
            {slots.map(coat => {
              const locked = looks?.isLocked({ kind: "coat", id: coat }) ?? false;
              return <PetSkinSwatch key={coat} coat={coat} selected={value === coat} trying={false} locked={locked} disabled={disabled}
                tabIndex={value === coat ? 0 : -1}
                onPick={() => { pick(coat); if (locked || (looks && isLookPending({ kind: "coat", id: coat }, looks.access) && coat !== value && coat !== looks.keptCoat)) setOpen(true); }} />;
            })}
          </div>
          <button type="button" className="pet-skin-more" aria-haspopup="dialog" aria-expanded={open} disabled={disabled} onClick={() => setOpen(true)}>
            <span aria-hidden="true">···</span><span>{t("settings.pet.skinMore")}</span>
          </button>
        </div>
        {looks ? <ProLookRowNote looks={looks} kind="coat" /> : null}
      </div>
      {createPortal(<ModalPresence>{open ? <PetSkinDialog value={value} custom={custom} onCustomChange={setCustom} onPick={pick} onClose={close} onUnlock={unlock} looks={looks} /> : null}</ModalPresence>, document.body)}
    </div>
  );
}
