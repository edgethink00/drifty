import { useEffect, useMemo, type ReactNode } from "react";
import { LocalizationProvider, type LocalizationController } from "./LocalizationContext";
import { DISPLAY_LANGUAGE_STORAGE_KEY, resolveInitialDisplayLanguage } from "./languagePreference";
import { translateFor } from "./translate";
import { useLoadedDisplayLanguage } from "./useLoadedDisplayLanguage";
import { parseCategoryNameOverrideKey, withCategoryNameOverrides } from "./categoryNameOverrides";
import { useCategoryNameOverrideKey, useCustomCategoryColorVariables, useProductivityLevelStyles } from "../settings/categoryCustomizationStore";

/** Auxiliary windows follow the main window's preference without writing it back. */
export function AuxiliaryLocalizationProvider({ children }: { readonly children: ReactNode }) {
  const [language, setLanguage] = useLoadedDisplayLanguage();
  const categoryNameKey = useCategoryNameOverrideKey();
  useCustomCategoryColorVariables();
  useProductivityLevelStyles();
  useEffect(() => {
    const updateLanguage = (event: StorageEvent) => {
      if (event.key === DISPLAY_LANGUAGE_STORAGE_KEY || event.key === null) {
        setLanguage(resolveInitialDisplayLanguage());
      }
    };
    const followSystemLanguage = () => setLanguage(resolveInitialDisplayLanguage());
    window.addEventListener("storage", updateLanguage);
    window.addEventListener("languagechange", followSystemLanguage);
    return () => {
      window.removeEventListener("storage", updateLanguage);
      window.removeEventListener("languagechange", followSystemLanguage);
    };
  }, [setLanguage]);
  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dataset.locale = language;
  }, [language]);
  const controller = useMemo<LocalizationController>(() => ({
    effectiveLanguage: language,
    setDisplayLanguage: () => undefined,
    t: withCategoryNameOverrides(translateFor(language), parseCategoryNameOverrideKey(categoryNameKey)),
  }), [categoryNameKey, language]);
  return <LocalizationProvider controller={controller}>{children}</LocalizationProvider>;
}
