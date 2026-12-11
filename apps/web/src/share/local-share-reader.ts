/**
 * T-056 read-only local share reader.
 *
 * Imported by the /share/ bundle. It performs no writes and has no owner
 * dependencies: no storage writes, no app state, no DB, no AWS. The owner
 * publish path writes through local-share-store.ts instead.
 */

import {
  LOCAL_SHARE_STORE_KEY,
  LOCAL_SHARE_NOT_AVAILABLE_JA,
  LOCAL_SHARE_NOT_AVAILABLE_EN,
  type LocalShareEnvelope,
  type LocalShareStoreData,
  type PublishedShare,
  type PublishedShareState,
} from './local-share-contract';

export type LocalShareAvailability = 'active' | 'revoked' | 'expired' | 'passcode';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Minimal structural validation for data crossing the local store/relay. */
export function parsePublishedShare(value: unknown): PublishedShare | null {
  if (!isRecord(value) || value.version !== 1) return null;
  if (typeof value.id !== 'string' || !/^[A-Za-z0-9-]{1,128}$/.test(value.id)) return null;
  if (typeof value.title !== 'string' || typeof value.createdAt !== 'number') return null;
  if (!isRecord(value.doc) || !Array.isArray(value.doc.days)) return null;
  if (!isRecord(value.categories) || !isRecord(value.counts)) return null;
  if (typeof value.url !== 'string' || !value.url.startsWith('/share/')) return null;
  if (typeof value.passcodeProtected !== 'boolean' || typeof value.aiMarkdown !== 'boolean') {
    return null;
  }
  return value as unknown as PublishedShare;
}

function parseStore(raw: string | null): LocalShareStoreData | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.version !== 1 || !isRecord(parsed.shares)) return null;
    const shares: Record<string, PublishedShare> = {};
    for (const [id, value] of Object.entries(parsed.shares)) {
      const share = parsePublishedShare(value);
      if (share && share.id === id) shares[id] = share;
    }
    return { version: 1, shares };
  } catch {
    return null;
  }
}

/**
 * Read a share written by the owner publish path in this browser profile.
 * Returns undefined for an unknown id or malformed storage.
 */
export function readLocalShare(id: string): PublishedShare | undefined {
  try {
    const storage = (globalThis as { localStorage?: Storage }).localStorage;
    if (!storage) return undefined;
    return parseStore(storage.getItem(LOCAL_SHARE_STORE_KEY))?.shares[id];
  } catch {
    return undefined;
  }
}

export function parseLocalShareEnvelope(value: unknown): PublishedShare | null {
  if (!isRecord(value)) return null;
  const envelope = value as unknown as LocalShareEnvelope;
  return parsePublishedShare(envelope.share);
}

/** Revocation/expiry is evaluated at read time, not trusted from the record. */
export function localShareAvailability(
  share: Pick<PublishedShare, 'state' | 'expiresAt' | 'revokedAt' | 'passcodeProtected'>,
  now = Date.now(),
): LocalShareAvailability {
  if (share.revokedAt !== null || share.state === 'revoked') return 'revoked';
  if (share.state === 'purge-pending') return 'revoked';
  if (share.expiresAt !== null && now >= share.expiresAt) return 'expired';
  if (share.state === 'expired') return 'expired';
  if (share.passcodeProtected) return 'passcode';
  return 'active';
}

export function localShareNotAvailableMessage(): string {
  return `${LOCAL_SHARE_NOT_AVAILABLE_JA}\n${LOCAL_SHARE_NOT_AVAILABLE_EN}`;
}

export function isPublishedShareState(value: unknown): value is PublishedShareState {
  return value === 'active' || value === 'expired' || value === 'purge-pending' || value === 'revoked';
}