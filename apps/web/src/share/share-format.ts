import type { ShareCategory, ShareState } from '../../../../services/shared/share-service';
import type { ShareTokenViewState } from '../../../../services/shared/share-service';

export const CATEGORY_LABELS: Record<ShareCategory, string> = {
  sessions: 'セッション',
  photos: '写真',
  memos: 'メモ',
  summaries: '字幕の要約',
  places: '場所',
  history: '会話の履歴',
  captionText: '字幕の全文',
};

export const SHARE_STATE_LABELS: Record<ShareState, string> = {
  active: '有効',
  expired: '期限切れ',
  'purge-pending': '削除待ち',
  revoked: '取り消し済み',
};

export const TOKEN_STATE_LABELS: Record<ShareTokenViewState, string> = {
  active: '有効',
  expired: '期限切れ',
  revoked: '取り消し済み',
  blocked: 'ブロック中',
};

export const EXPIRY_OPTIONS = [
  { value: 'none', label: '期限なし' },
  { value: '1', label: '1日' },
  { value: '7', label: '7日' },
  { value: '30', label: '30日' },
] as const;

export type ExpiryValue = (typeof EXPIRY_OPTIONS)[number]['value'];

export function expiryToTimestamp(value: ExpiryValue, now: number): number | null {
  if (value === 'none') return null;
  const days = Number(value);
  return now + days * 24 * 60 * 60 * 1000;
}

const DATE_TIME = new Intl.DateTimeFormat('ja-JP', {
  timeZone: 'Asia/Tokyo',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function formatDateTime(value: number): string {
  return Number.isFinite(value) ? DATE_TIME.format(new Date(value)) : '不明';
}

export function expiryLabel(expiresAt: number | null): string {
  return expiresAt === null ? '期限なし' : `${formatDateTime(expiresAt)} まで`;
}

export function passcodeHint(passcode: string): string {
  if (!passcode) return '任意。設定する場合は 8 文字以上を推奨します。';
  if (passcode.length < 8) return `8 文字以上を推奨します（現在 ${passcode.length} 文字）。`;
  return `8 文字以上です（${passcode.length} 文字）。`;
}

/** Turn a same-origin relative share path into a copyable absolute local URL. */
export function absoluteShareUrl(url: string): string {
  try {
    return new URL(url, window.location.origin).href;
  } catch {
    return url;
  }
}
