import {
  buildMemoHtml,
  buildMemoJson,
  buildMemoMarkdown,
  isSafeMemoImageDataUrl,
  memoExportContentType,
  memoExportFilename,
  type MemoExportFormat,
} from '../../../../services/shared/memo-export';
import type { MemoReportDetail } from '../../../../services/shared/memo-view';
import { memoPhotoImages } from './memo-fixture';

/** Longest edge for HTML thumbnails. Fixture PNGs are 64px; real photos are
 * downscaled before embedding so the downloaded HTML stays small. */
export const MEMO_HTML_THUMBNAIL_MAX = 48;
const JPEG_QUALITY = 0.82;
const REVOKE_DELAY_MS = 1000;

/**
 * Blob -> object URL -> temporary anchor download. The URL is always revoked
 * after the browser has had a chance to start the download.
 */
export function downloadBlob(filename: string, type: string, content: BlobPart): void {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('image decode failed'));
    image.src = dataUrl;
  });
}

/**
 * Downscale a data-URL image to a small raster thumbnail for HTML export.
 * Already-small images are kept as-is; failures fall back to the original
 * data URL (still self-contained, but without a size guarantee).
 */
export async function thumbnailDataUrl(
  dataUrl: string,
  max = MEMO_HTML_THUMBNAIL_MAX,
): Promise<string> {
  if (!isSafeMemoImageDataUrl(dataUrl)) return '';
  try {
    const image = await loadImage(dataUrl);
    const width = image.naturalWidth;
    const height = image.naturalHeight;
    if (!width || !height || (width <= max && height <= max)) return dataUrl;
    const scale = Math.min(max / width, max / height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d');
    if (!context) return dataUrl;
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', JPEG_QUALITY);
  } catch {
    return dataUrl;
  }
}

export async function memoHtmlPhotoMap(
  detail: MemoReportDetail,
): Promise<Record<string, string>> {
  const photos: Record<string, string> = {};
  for (const entry of detail.entries) {
    if (entry.kind !== 'photo') continue;
    const source = memoPhotoImages[entry.id];
    if (!source) continue;
    const thumbnail = await thumbnailDataUrl(source);
    if (thumbnail) photos[entry.id] = thumbnail;
  }
  return photos;
}

export async function downloadMemoExport(
  detail: MemoReportDetail,
  format: MemoExportFormat,
): Promise<void> {
  const filename = memoExportFilename(detail, format);
  const type = memoExportContentType(format);
  if (format === 'markdown') {
    downloadBlob(filename, type, buildMemoMarkdown(detail));
    return;
  }
  if (format === 'json') {
    downloadBlob(filename, type, buildMemoJson(detail));
    return;
  }
  const photos = await memoHtmlPhotoMap(detail);
  downloadBlob(filename, type, buildMemoHtml(detail, { photos }));
}