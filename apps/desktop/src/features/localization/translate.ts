import { resolveInitialDisplayLanguage, type DisplayLanguage } from "./languagePreference";
import { ENGLISH_TRANSLATIONS, KOREAN_TRANSLATIONS, type TranslationKey } from "./translations";

type TranslationTable = Readonly<Record<TranslationKey, string>>;
type AdditionalLanguage = Exclude<DisplayLanguage, "en" | "ko">;

// Settings search uses both English and Korean regardless of the display language.
const translations: Partial<Record<DisplayLanguage, TranslationTable>> = {
  en: ENGLISH_TRANSLATIONS,
  ko: KOREAN_TRANSLATIONS,
};
const loaders: Record<AdditionalLanguage, () => Promise<TranslationTable>> = {
  es: () => import("./spanishTranslations").then((module) => module.SPANISH_TRANSLATIONS),
  ja: () => import("./locales/ja").then((module) => module.JAPANESE_TRANSLATIONS),
  "pt-BR": () => import("./locales/ptBR").then((module) => module.BRAZILIAN_PORTUGUESE_TRANSLATIONS),
  "zh-Hans": () => import("./locales/zhHans").then((module) => module.SIMPLIFIED_CHINESE_TRANSLATIONS),
  fr: () => import("./locales/fr").then((module) => module.FRENCH_TRANSLATIONS),
  de: () => import("./locales/de").then((module) => module.GERMAN_TRANSLATIONS),
};
const pending: Partial<Record<AdditionalLanguage, Promise<TranslationTable | undefined>>> = {};

export function isDisplayLanguageLoaded(language: DisplayLanguage): boolean {
  return translations[language] !== undefined;
}

export function loadDisplayLanguage(language: DisplayLanguage): Promise<TranslationTable | undefined> {
  if (language === "en") return Promise.resolve(ENGLISH_TRANSLATIONS);
  if (language === "ko") return Promise.resolve(KOREAN_TRANSLATIONS);

  const loaded = translations[language];
  if (loaded) return Promise.resolve(loaded);
  return pending[language] ??= loaders[language]()
    .then((table) => {
      translations[language] = table;
      return table;
    })
    .catch(() => undefined)
    .finally(() => { delete pending[language]; });
}

/** Start loading before the first render. The stored choice survives a missing chunk. */
export function preloadDisplayLanguage(): Promise<TranslationTable | undefined> {
  return loadDisplayLanguage(resolveInitialDisplayLanguage());
}

export function resolveLoadedDisplayLanguage(): DisplayLanguage {
  const language = resolveInitialDisplayLanguage();
  return isDisplayLanguageLoaded(language) ? language : "en";
}

export type TranslationParams = Readonly<Record<string, string | number>>;
export type Translate = (key: TranslationKey, params?: TranslationParams) => string;

export function interpolate(template: string, params?: TranslationParams): string {
  if (!params) return template;
  return template.replace(/\{\{(\w+)\}\}/gu, (match, key: string) => {
    const value = params[key];
    return value === undefined ? match : String(value);
  });
}

/**
 * A translator for code that runs outside React: event builders that produce
 * user-facing strings in the main window before they cross to a Companion
 * window, and defaults that depend on the current display language.
 */
export function translateFor(language: DisplayLanguage): Translate {
  const table = translations[language] ?? ENGLISH_TRANSLATIONS;
  return (key, params) => interpolate(table[key], params);
}
