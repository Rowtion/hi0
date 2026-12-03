import { useCallback, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import zhHans from './locales/zh-Hans';
import zhHant from './locales/zh-Hant';
import en from './locales/en';
import ja from './locales/ja';
import ko from './locales/ko';
import fr from './locales/fr';
import de from './locales/de';
import es from './locales/es';
import it from './locales/it';
import ptBR from './locales/pt-BR';
import ru from './locales/ru';
import {
  DEFAULT_LOCALE,
  FALLBACK_LOCALE,
  SUPPORTED_LOCALES,
  detectBrowserLocale,
  normalizeLocale,
  type LocaleId,
  type LocaleOption,
  type MessageDict,
  type MessageVars,
} from './types';

export {
  DEFAULT_LOCALE,
  FALLBACK_LOCALE,
  SUPPORTED_LOCALES,
  detectBrowserLocale,
  normalizeLocale,
  type LocaleId,
  type LocaleOption,
  type MessageDict,
  type MessageVars,
};

export type MessageKey = keyof typeof zhHans;

const STORAGE_KEY = 'hi0.locale';

// Bundle all 11 locales statically into the local desktop app so language switching
// is instant (0ms), works 100% offline, and never hits stale-hash dynamic chunk 404s
// if dist/ is rebuilt while Hi0 is running.
const DICTIONARIES: Record<LocaleId, MessageDict> = {
  'zh-Hans': zhHans,
  'zh-Hant': zhHant,
  en,
  ja,
  ko,
  fr,
  de,
  es,
  it,
  'pt-BR': ptBR,
  ru,
};

const pluralRulesCache = new Map<LocaleId, Intl.PluralRules>();

interface I18nSnapshot {
  locale: LocaleId;
  version: number;
  loading: boolean;
}

function resolveInitialLocale(): LocaleId {
  if (typeof window === 'undefined') return DEFAULT_LOCALE;
  try {
    const stored = normalizeLocale(window.localStorage.getItem(STORAGE_KEY));
    if (stored) return stored;
  } catch {
    // Ignore restricted storage environments
  }
  return DEFAULT_LOCALE;
}

let currentSnapshot: I18nSnapshot = {
  locale: resolveInitialLocale(),
  version: 0,
  loading: false,
};

const listeners = new Set<() => void>();

function emitChange(): void {
  for (const listener of listeners) {
    listener();
  }
}

function updateSnapshot(patch: Partial<I18nSnapshot>): void {
  currentSnapshot = {
    ...currentSnapshot,
    ...patch,
    version: currentSnapshot.version + 1,
  };
  emitChange();
}

function syncEnvironmentLocale(locale: LocaleId): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = locale;
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, locale);
    } catch {
      // Ignore storage errors
    }
    try {
      const nativeBridge = (window as Window & { hi0Native?: { setLocale?: (loc: string) => void } }).hi0Native;
      nativeBridge?.setLocale?.(locale);
    } catch {
      // Non-fatal if shell bridge does not support setLocale
    }
  }
}

export async function preloadLocale(locale: LocaleId): Promise<MessageDict> {
  return DICTIONARIES[locale] ?? DICTIONARIES[FALLBACK_LOCALE];
}

export function getLocale(): LocaleId {
  return currentSnapshot.locale;
}

export async function setLocale(
  next: LocaleId | string,
  options?: { persist?: boolean },
): Promise<LocaleId> {
  const normalized = normalizeLocale(next) ?? DEFAULT_LOCALE;

  updateSnapshot({ locale: normalized, loading: false });
  syncEnvironmentLocale(normalized);

  if (options?.persist && typeof fetch === 'function') {
    void fetch('/api/system/preferences', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ language: normalized }),
    }).catch(() => {
      // Non-fatal while booting or offline
    });
  }

  return normalized;
}

function interpolate(template: string, vars?: MessageVars): string {
  if (!vars) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (_, name: string) => {
    const val = vars[name];
    return val === undefined || val === null ? '' : String(val);
  });
}

function lookupRaw(key: string, locale: LocaleId): string | undefined {
  const primary = DICTIONARIES[locale];
  if (primary && Object.prototype.hasOwnProperty.call(primary, key)) {
    return primary[key];
  }
  const fallbackEn = DICTIONARIES[FALLBACK_LOCALE];
  if (fallbackEn && Object.prototype.hasOwnProperty.call(fallbackEn, key)) {
    return fallbackEn[key];
  }
  const fallbackZh = DICTIONARIES[DEFAULT_LOCALE];
  if (fallbackZh && Object.prototype.hasOwnProperty.call(fallbackZh, key)) {
    return fallbackZh[key];
  }
  return undefined;
}

/**
 * Translate a strongly typed message key using the active locale.
 * Fallback order: active locale -> English -> zh-Hans -> key.
 */
export function t(key: MessageKey, vars?: MessageVars, localeOverride?: LocaleId): string {
  const locale = localeOverride ?? currentSnapshot.locale;
  const raw = lookupRaw(key, locale) ?? key;
  return interpolate(raw, vars);
}

/**
 * Translate a dynamic string key (for catalog/record keys) with fallback text.
 */
export function tDynamic(key: string, fallback: string, vars?: MessageVars, localeOverride?: LocaleId): string {
  const locale = localeOverride ?? currentSnapshot.locale;
  const raw = lookupRaw(key, locale) ?? fallback;
  return interpolate(raw, vars);
}

function getPluralRules(locale: LocaleId): Intl.PluralRules {
  let cached = pluralRulesCache.get(locale);
  if (!cached) {
    cached = new Intl.PluralRules(locale);
    pluralRulesCache.set(locale, cached);
  }
  return cached;
}

/**
 * Plural-aware translation powered by native Intl.PluralRules (supports Russian one/few/many/other, etc.).
 * Looks up `${baseKey}_${category}`, then `${baseKey}_other`, then `${baseKey}`.
 */
export function tp(
  baseKey: string,
  count: number,
  vars?: MessageVars,
  localeOverride?: LocaleId,
): string {
  const locale = localeOverride ?? currentSnapshot.locale;
  const category = getPluralRules(locale).select(count);
  const raw =
    lookupRaw(`${baseKey}_${category}`, locale) ??
    lookupRaw(`${baseKey}_other`, locale) ??
    lookupRaw(baseKey, locale) ??
    baseKey;
  return interpolate(raw, { count, ...vars });
}

export function formatDate(
  value: Date | number,
  options?: Intl.DateTimeFormatOptions,
  localeOverride?: LocaleId,
): string {
  const locale = localeOverride ?? currentSnapshot.locale;
  try {
    return new Intl.DateTimeFormat(locale, options).format(value);
  } catch {
    return new Date(value).toLocaleDateString();
  }
}

export function formatTime(
  value: Date | number,
  options?: Intl.DateTimeFormatOptions,
  localeOverride?: LocaleId,
): string {
  const locale = localeOverride ?? currentSnapshot.locale;
  try {
    return new Intl.DateTimeFormat(locale, options ?? { hour: '2-digit', minute: '2-digit' }).format(value);
  } catch {
    return new Date(value).toLocaleTimeString();
  }
}

export function formatNumber(
  value: number,
  options?: Intl.NumberFormatOptions,
  localeOverride?: LocaleId,
): string {
  const locale = localeOverride ?? currentSnapshot.locale;
  try {
    return new Intl.NumberFormat(locale, options).format(value);
  } catch {
    return String(value);
  }
}

export function formatRelativeTime(
  value: number,
  unit: Intl.RelativeTimeFormatUnit,
  options?: Intl.RelativeTimeFormatOptions,
  localeOverride?: LocaleId,
): string {
  const locale = localeOverride ?? currentSnapshot.locale;
  try {
    return new Intl.RelativeTimeFormat(locale, options ?? { numeric: 'auto' }).format(value, unit);
  } catch {
    return `${value} ${unit}`;
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): I18nSnapshot {
  return currentSnapshot;
}

export interface I18nContextValue {
  locale: LocaleId;
  loading: boolean;
  locales: readonly LocaleOption[];
  setLocale: (next: LocaleId | string, options?: { persist?: boolean }) => Promise<LocaleId>;
  t: (key: MessageKey, vars?: MessageVars) => string;
  tDynamic: (key: string, fallback: string, vars?: MessageVars) => string;
  tp: (baseKey: string, count: number, vars?: MessageVars) => string;
  formatDate: (value: Date | number, options?: Intl.DateTimeFormatOptions) => string;
  formatTime: (value: Date | number, options?: Intl.DateTimeFormatOptions) => string;
  formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string;
  formatRelativeTime: (
    value: number,
    unit: Intl.RelativeTimeFormatUnit,
    options?: Intl.RelativeTimeFormatOptions,
  ) => string;
}

export function useI18n(): I18nContextValue {
  const snap = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  const boundSetLocale = useCallback(
    (next: LocaleId | string, options?: { persist?: boolean }) => setLocale(next, options),
    [],
  );

  return useMemo<I18nContextValue>(
    () => ({
      locale: snap.locale,
      loading: snap.loading,
      locales: SUPPORTED_LOCALES,
      setLocale: boundSetLocale,
      t: (key, vars) => t(key, vars, snap.locale),
      tDynamic: (key, fallback, vars) => tDynamic(key, fallback, vars, snap.locale),
      tp: (baseKey, count, vars) => tp(baseKey, count, vars, snap.locale),
      formatDate: (value, options) => formatDate(value, options, snap.locale),
      formatTime: (value, options) => formatTime(value, options, snap.locale),
      formatNumber: (value, options) => formatNumber(value, options, snap.locale),
      formatRelativeTime: (value, unit, options) => formatRelativeTime(value, unit, options, snap.locale),
    }),
    [snap.locale, snap.loading, snap.version, boundSetLocale],
  );
}

export function I18nProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    const initial = getLocale();
    syncEnvironmentLocale(initial);

    let cancelled = false;
    void fetch('/api/system/preferences')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { ok?: boolean; preferences?: { language?: string } } | null) => {
        if (cancelled || !data?.ok) return;
        const serverLocale = normalizeLocale(data.preferences?.language);
        if (serverLocale && serverLocale !== getLocale()) {
          void setLocale(serverLocale, { persist: false });
        }
      })
      .catch(() => {
        // Ignore while booting
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return <>{children}</>;
}
