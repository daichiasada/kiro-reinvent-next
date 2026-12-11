import { parseShareEnvelope, parseShareSnapshot } from '../../../../services/shared/share-reader';
import type { ShareSnapshot } from '../../../../services/shared/types';

/** Error shown to the reader; always carries a safe, human-readable reason. */
export class ShareLoadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ShareLoadError';
  }
}

export type ShareFetch = typeof fetch;

/**
 * Loads one old share snapshot through an injected fetch function.
 *
 * - `/share-api/<id>` returns the v1 inline envelope or the v2 URL envelope.
 * - A v2 URL is fetched with credentials omitted and no referrer, then
 *   re-validated as untrusted input before anything is rendered.
 *
 * No AWS SDK, auth, storage, or global fetch is used here; callers may supply
 * a fixture fetch (test/dev) or a same-origin fetch wrapper (production).
 */
export async function loadShareSnapshot(
  shareId: string,
  fetchImpl: ShareFetch,
): Promise<ShareSnapshot> {
  let response: Response;
  try {
    response = await fetchImpl(`/share-api/${encodeURIComponent(shareId)}`, {
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    });
  } catch {
    throw new ShareLoadError('共有を読み込めませんでした。ネットワークを確認してください。');
  }
  if (!response.ok) {
    throw new ShareLoadError('共有を読み込めませんでした。しばらくしてから開き直してください。');
  }

  let envelopeJson: unknown;
  try {
    envelopeJson = await response.json();
  } catch {
    throw new ShareLoadError('共有データの形式が正しくありません。');
  }
  const envelope = parseShareEnvelope(envelopeJson);
  if (!envelope.ok) throw new ShareLoadError(envelope.reason);
  if (envelope.source === 'v1') return envelope.snapshot;

  let payload: Response;
  try {
    payload = await fetchImpl(envelope.url, {
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
  } catch {
    throw new ShareLoadError('共有の内容を読み込めませんでした。');
  }
  if (!payload.ok) {
    throw new ShareLoadError(
      '共有の内容を読み込めませんでした。取り消されたか、期限が切れた可能性があります。',
    );
  }
  let payloadJson: unknown;
  try {
    payloadJson = await payload.json();
  } catch {
    throw new ShareLoadError('共有データの形式が正しくありません。');
  }
  const parsed = parseShareSnapshot(payloadJson, { source: 'v2' });
  if (!parsed.ok) throw new ShareLoadError(parsed.reason);
  return parsed.snapshot;
}

/**
 * Share ids are UUIDs in the old production links. Fixture mode is test-only
 * and accepts a short safe name so Playwright can use readable URLs.
 */
export function shareIdFromHash(hash: string, fixtureMode: boolean): string | null {
  const match = fixtureMode ? /^#([A-Za-z0-9_-]{1,128})$/.exec(hash) : /^#([0-9a-f-]{36})$/i.exec(hash);
  return match?.[1] ?? null;
}
