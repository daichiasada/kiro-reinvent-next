/**
 * T-056 owner-side local share store.
 *
 * Writes the sanitized published snapshot to localStorage and, when the
 * Vite dev/preview relay is running, mirrors it over same-origin HTTP so a
 * separate browser context can open the URL. This module is owner-only: the
 * /share/ bundle must never import it. The read-only half lives in
 * local-share-reader.ts and local-share-contract.ts.
 */

import { renderMarkdown } from '../../../../services/shared/share-doc';
import type { ShareRecord } from '../../../../services/shared/share-service';
import {
  LOCAL_SHARE_STORE_KEY,
  localShareSyncPath,
  type LocalShareStoreData,
  type PublishedShare,
} from './local-share-contract';

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function browserStorage(): Storage | undefined {
  try {
    return (globalThis as { localStorage?: Storage }).localStorage;
  } catch {
    return undefined;
  }
}

/** Convert the owner service record into the read-only published shape. */
export function toPublishedShare(share: ShareRecord): PublishedShare {
  const documents: Record<string, string> = {};
  if (share.aiMarkdown) {
    documents['index.md'] = share.markdown;
    for (const day of share.doc.days) {
      if (!DAY_RE.test(day.date)) continue;
      documents[`${day.date}.md`] = renderMarkdown(share.doc, {
        baseUrl: '/',
        indexId: share.id,
        day: day.date,
      });
    }
  }
  return {
    version: 1,
    id: share.id,
    title: share.title,
    description: share.description,
    createdAt: share.createdAt,
    expiresAt: share.expiresAt,
    revokedAt: share.revokedAt,
    state: share.state,
    categories: { ...share.categories },
    counts: { ...share.counts },
    passcodeProtected: share.passcodeProtected,
    aiMarkdown: share.aiMarkdown,
    url: share.url,
    indexUrl: share.indexUrl,
    markdownUrl: share.markdownUrl,
    doc: share.doc,
    photos: { ...share.photos },
    markdown: share.markdown,
    llmsIndex: share.llmsIndex,
    documents,
  };
}

export function persistPublishedShares(shares: readonly ShareRecord[]): PublishedShare[] {
  const records = shares.map(toPublishedShare);
  const data: LocalShareStoreData = {
    version: 1,
    shares: Object.fromEntries(records.map((record) => [record.id, record])),
  };
  try {
    browserStorage()?.setItem(LOCAL_SHARE_STORE_KEY, JSON.stringify(data));
  } catch {
    // Storage may be full or blocked. The relay and in-memory UI still work.
  }
  return records;
}

/**
 * Mirror the same records to the local dev/preview relay. A production static
 * host has no such endpoint, so failure is expected and intentionally quiet.
 */
export async function relayPublishedShares(
  records: readonly PublishedShare[],
): Promise<void> {
  try {
    const response = await fetch(localShareSyncPath(), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ version: 1, shares: records }),
      cache: 'no-store',
      credentials: 'same-origin',
      referrerPolicy: 'no-referrer',
    });
    // A static preview/production host may return 404/405; that is fine.
    void response;
  } catch {
    // No relay in a plain static deployment.
  }
}

/** Owner-side bridge used by the LocalShareService onChange observer. */
export async function syncLocalShares(shares: readonly ShareRecord[]): Promise<void> {
  const records = persistPublishedShares(shares);
  await relayPublishedShares(records);
}