/**
 * Canonical IETF BCP 47 language tags for Hi0 OS (11 locales).
 * Uses script subtags (zh-Hans / zh-Hant) and pure W3C Autonyms —
 * strictly decoupled from country/region labels and country flags.
 */
export type LocaleId =
  | 'zh-Hans'
  | 'zh-Hant'
  | 'en'
  | 'ja'
  | 'ko'
  | 'fr'
  | 'de'
  | 'es'
  | 'it'
  | 'pt-BR'
  | 'ru';

export interface LocaleOption {
  id: LocaleId;
  /** Pure W3C Autonym — language name in its own native script, never tied to country/flag. */
  autonym: string;
}

export const SUPPORTED_LOCALES: readonly LocaleOption[] = [
  { id: 'zh-Hans', autonym: '简体中文' },
  { id: 'zh-Hant', autonym: '繁體中文' },
  { id: 'en', autonym: 'English' },
  { id: 'ja', autonym: '日本語' },
  { id: 'ko', autonym: '한국어' },
  { id: 'fr', autonym: 'Français' },
  { id: 'de', autonym: 'Deutsch' },
  { id: 'es', autonym: 'Español' },
  { id: 'it', autonym: 'Italiano' },
  { id: 'pt-BR', autonym: 'Português (Brasil)' },
  { id: 'ru', autonym: 'Русский' },
] as const;

export const DEFAULT_LOCALE: LocaleId = 'en';
export const FALLBACK_LOCALE: LocaleId = 'en';

const SUPPORTED_LOCALE_SET = new Set<string>(SUPPORTED_LOCALES.map((l) => l.id));

const LEGACY_LOCALE_MAP: Record<string, LocaleId> = {
  'zh-CN': 'zh-Hans',
  'zh-SG': 'zh-Hans',
  'zh-Hans-CN': 'zh-Hans',
  'zh-Hans-SG': 'zh-Hans',
  'zh-TW': 'zh-Hant',
  'zh-HK': 'zh-Hant',
  'zh-MO': 'zh-Hant',
  'zh-Hant-TW': 'zh-Hant',
  'zh-Hant-HK': 'zh-Hant',
  'zh-Hant-MO': 'zh-Hant',
  'en-US': 'en',
  'en-GB': 'en',
  'en-AU': 'en',
  'en-CA': 'en',
  'ja-JP': 'ja',
  'ko-KR': 'ko',
  'fr-FR': 'fr',
  'fr-CA': 'fr',
  'de-DE': 'de',
  'de-AT': 'de',
  'de-CH': 'de',
  'es-ES': 'es',
  'es-MX': 'es',
  'es-419': 'es',
  'it-IT': 'it',
  'pt-PT': 'pt-BR',
  'pt': 'pt-BR',
  'ru-RU': 'ru',
};

export function normalizeLocale(value: unknown): LocaleId | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().replace(/_/g, '-');
  if (!trimmed) return null;
  if (SUPPORTED_LOCALE_SET.has(trimmed)) return trimmed as LocaleId;
  if (trimmed in LEGACY_LOCALE_MAP) return LEGACY_LOCALE_MAP[trimmed];
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('zh-hant') ||
    lower === 'zh-tw' ||
    lower === 'zh-hk' ||
    lower === 'zh-mo' ||
    lower.startsWith('zh-tw-') ||
    lower.startsWith('zh-hk-') ||
    lower.startsWith('zh-mo-')
  ) {
    return 'zh-Hant';
  }
  if (lower.startsWith('zh')) return 'zh-Hans';
  const base = lower.split('-')[0];
  if (base === 'pt') return 'pt-BR';
  if (SUPPORTED_LOCALE_SET.has(base)) return base as LocaleId;
  return null;
}

export function detectBrowserLocale(): LocaleId {
  if (typeof navigator === 'undefined') return DEFAULT_LOCALE;
  const candidates: string[] = [];
  if (Array.isArray(navigator.languages)) {
    candidates.push(...navigator.languages);
  }
  if (typeof navigator.language === 'string') {
    candidates.push(navigator.language);
  }
  for (const tag of candidates) {
    const matched = normalizeLocale(tag);
    if (matched) return matched;
  }
  return FALLBACK_LOCALE;
}

export type MessageVars = Record<string, string | number | boolean | null | undefined>;
export type MessageDict = Record<string, string>;
