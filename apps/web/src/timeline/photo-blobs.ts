import { timelinePhotoImages } from './timeline-fixture';

/**
 * Converts the fixture's generated PNG data URLs into Blobs once, so the
 * timeline can exercise real `URL.createObjectURL` / `revokeObjectURL`
 * lifecycle code without a network request or real user photo.
 */
const cache = new Map<string, Blob>();

function dataUrlToBlob(dataUrl: string): Blob {
  const match = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(dataUrl);
  if (!match) return new Blob([], { type: 'application/octet-stream' });
  const type = match[1] || 'application/octet-stream';
  if (!match[2]) return new Blob([decodeURIComponent(match[3])], { type });
  const binary = atob(match[3]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type });
}

export function photoBlob(entryId: string): Blob {
  const cached = cache.get(entryId);
  if (cached) return cached;
  const dataUrl = timelinePhotoImages[entryId];
  const fallback = dataUrl ?? Object.values(timelinePhotoImages)[0] ?? '';
  const blob = dataUrlToBlob(fallback);
  cache.set(entryId, blob);
  return blob;
}