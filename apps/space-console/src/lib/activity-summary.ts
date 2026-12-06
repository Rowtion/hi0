import type { ActivitySummaryI18n } from '@hi0/protocol';
import { tDynamic, type LocaleId } from '../i18n';

export interface LocalizableActivitySummary {
  summary?: string;
  summaryI18n?: ActivitySummaryI18n;
}

/**
 * Formats an MCP activity summary in the active UI locale.
 * Prefers structured `summaryI18n` sent by wland-hub so switching languages live
 * re-translates every recorded activity entry, Dynamic Island badge, and pointer label.
 */
export function formatActivitySummary(
  item: LocalizableActivitySummary | null | undefined,
  locale?: LocaleId,
): string {
  if (!item) return '';
  const fallback = item.summary ?? '';
  const spec = item.summaryI18n;
  if (spec && typeof spec.key === 'string' && spec.key.trim()) {
    return tDynamic(spec.key, fallback, spec.params, locale);
  }
  return fallback;
}
