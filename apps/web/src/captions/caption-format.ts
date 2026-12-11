/** Shared display formatting for saved caption runs (America/Los_Angeles). */

const DATE = new Intl.DateTimeFormat('ja-JP', {
  timeZone: 'America/Los_Angeles',
  month: 'numeric',
  day: 'numeric',
  weekday: 'short',
});

const TIME = new Intl.DateTimeFormat('ja-JP', {
  timeZone: 'America/Los_Angeles',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const SECOND = new Intl.DateTimeFormat('ja-JP', {
  timeZone: 'America/Los_Angeles',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

export function formatCaptionDate(epochMs: number): string {
  const parts = DATE.formatToParts(new Date(epochMs));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('month')}月${get('day')}日(${get('weekday')})`;
}

export function formatCaptionTime(epochMs: number): string {
  return TIME.format(new Date(epochMs));
}

export function formatCaptionTimeWithSeconds(epochMs: number): string {
  return SECOND.format(new Date(epochMs));
}

export function formatCaptionDuration(durationMs: number): string {
  return `${Math.max(1, Math.round(durationMs / 60_000))}分`;
}

export function captionFirstLine(line?: { en: string; ja: string }): string {
  if (!line) return '保存された行はありません';
  return line.ja || line.en || '—';
}
