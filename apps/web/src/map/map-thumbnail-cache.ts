import { photoBlob } from '../timeline/photo-blobs';

/**
 * Bounded LRU for map thumbnail object URLs.
 *
 * Pins and clusters never create image URLs: only a thumbnail that is about
 * to be shown does. Entries with no live `<img>` are the eviction candidates,
 * so a long browsing session cannot grow object URLs without bound. The
 * factory takes the URL functions for testability; the app uses the shared
 * browser-backed instance below.
 */
export interface ThumbnailCache {
  acquire(entryId: string): string;
  release(entryId: string): void;
  clear(): void;
  size(): number;
}

interface CacheEntry {
  url: string;
  refs: number;
}

export function createThumbnailCache(
  maxEntries = 48,
  create: (entryId: string) => string = (entryId) => URL.createObjectURL(photoBlob(entryId)),
  revoke: (url: string) => void = (url) => URL.revokeObjectURL(url),
): ThumbnailCache {
  const entries = new Map<string, CacheEntry>();
  const limit = Math.max(1, Math.floor(maxEntries));

  const evictIfNeeded = () => {
    while (entries.size > limit) {
      let candidate: string | undefined;
      for (const [id, entry] of entries) {
        if (entry.refs === 0) {
          candidate = id;
          break;
        }
      }
      if (candidate === undefined) return;
      const entry = entries.get(candidate)!;
      revoke(entry.url);
      entries.delete(candidate);
    }
  };

  return {
    acquire(entryId: string): string {
      const existing = entries.get(entryId);
      if (existing) {
        existing.refs += 1;
        // Refresh LRU order.
        entries.delete(entryId);
        entries.set(entryId, existing);
        return existing.url;
      }
      const url = create(entryId);
      entries.set(entryId, { url, refs: 1 });
      evictIfNeeded();
      return url;
    },
    release(entryId: string): void {
      const entry = entries.get(entryId);
      if (!entry) return;
      entry.refs = Math.max(0, entry.refs - 1);
      if (entry.refs === 0) evictIfNeeded();
    },
    clear(): void {
      for (const entry of entries.values()) revoke(entry.url);
      entries.clear();
    },
    size(): number {
      return entries.size;
    },
  };
}

export const mapThumbnailCache = createThumbnailCache();