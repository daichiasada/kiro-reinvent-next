/**
 * T-056 local reference-mode contract.
 *
 * This module is the only shared surface between the owner bundle (which
 * writes published snapshots) and the read-only /share/ bundle (which reads
 * them). It contains types and constants only: no storage, network, owner
 * state, or write API. Keep it that way so the share bundle stays read-only.
 */

import type { SnapshotDoc, SnapshotDocCounts } from '../../../../services/shared/share-doc';
import type { ShareCategories } from '../../../../services/shared/types';

/** localStorage key used by the owner publish path and the local reader. */
export const LOCAL_SHARE_STORE_KEY = 'reinvent-next.share.published.v1';
/** Same-origin dev/preview relay used to cross isolated browser contexts. */
export const LOCAL_SHARE_API_PATH = '/__local-share';

export const LOCAL_SHARE_NOT_AVAILABLE_JA =
  'この共有は利用できません。取り消されたか、期限が切れた可能性があります。';
export const LOCAL_SHARE_NOT_AVAILABLE_EN =
  'This share is not available. It may have been revoked or expired.';
export const LOCAL_SHARE_NOT_AVAILABLE_TEXT = `${LOCAL_SHARE_NOT_AVAILABLE_JA}\n${LOCAL_SHARE_NOT_AVAILABLE_EN}\n`;

export type PublishedShareState = 'active' | 'expired' | 'purge-pending' | 'revoked';

/**
 * A published, already-sanitized snapshot. This is the exact document the
 * read-only viewer and the local Markdown/llms endpoints serve. Photo bytes
 * are limited to validated thumbnails; no owner-private field is present.
 */
export interface PublishedShare {
  version: 1;
  id: string;
  title: string;
  description: string;
  createdAt: number;
  expiresAt: number | null;
  revokedAt: number | null;
  state: PublishedShareState;
  categories: ShareCategories;
  counts: SnapshotDocCounts;
  passcodeProtected: boolean;
  aiMarkdown: boolean;
  /** Relative same-origin URL path, e.g. `/share/<uuid>`. */
  url: string;
  indexUrl?: string;
  markdownUrl?: string;
  doc: SnapshotDoc;
  /** Safe photo item id -> validated image data URL. Never photoOriginal. */
  photos: Record<string, string>;
  markdown: string;
  llmsIndex: string;
  /** `index.md` and `<YYYY-MM-DD>.md` documents for the local AI routes. */
  documents: Record<string, string>;
}

export interface LocalShareStoreData {
  version: 1;
  shares: Record<string, PublishedShare>;
}

export interface LocalShareEnvelope {
  share: PublishedShare;
}

export function localShareApiPath(id: string): string {
  return `${LOCAL_SHARE_API_PATH}/${encodeURIComponent(id)}`;
}

export function localShareSyncPath(): string {
  return `${LOCAL_SHARE_API_PATH}/sync`;
}