import { formatDate, formatTime, t } from '../i18n';

/** Format persisted message timestamps in the reader's local timezone. */
export function messageTime(value?: string): { day: string; time: string } | null {
  if (!value) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    day: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    time: formatTime(date, { hour: '2-digit', minute: '2-digit' }),
  };
}

export function messageDay(value: string, now = new Date()): string {
  const day = messageTime(value);
  if (!day) return '';
  const today = messageTime(now.toISOString())!.day;
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (day.day === today) return t('chat.time.today');
  if (day.day === messageTime(yesterday.toISOString())!.day) return t('chat.time.yesterday');
  const date = new Date(value);
  return formatDate(date, { year: 'numeric', month: 'long', day: 'numeric' });
}
