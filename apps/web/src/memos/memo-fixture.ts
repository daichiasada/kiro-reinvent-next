import { parseBackup } from '../../../../services/shared/backup-reader';
import {
  buildMemoReportDetail,
  buildMemoReportList,
  type MemoReportDetail,
  type MemoReportSummary,
} from '../../../../services/shared/memo-view';
import rawMemos from '../../../../services/shared/fixtures/memos.json';
import { registerPhotoImages } from '../timeline/photo-blobs';

/**
 * T-053 synthetic memo backup. Reports/entries are read through the shared
 * read-only backup reader; `memoFixture.photoImages` is unknown fixture-only
 * image data (the old backup format stores blobs separately). No network,
 * storage, AWS, or real user data.
 */
const raw = rawMemos as unknown as {
  memoFixture?: { photoImages?: Record<string, string> };
};

export const memoPhotoImages: Record<string, string> = raw.memoFixture?.photoImages ?? {};

// The memo screen reuses the timeline's PhotoGrid/PhotoGallery and object-URL
// lifecycle, so its synthetic thumbnails use the same resolver.
registerPhotoImages(memoPhotoImages);

export const memoBackup = parseBackup(rawMemos);
export const memoReports: MemoReportSummary[] = buildMemoReportList(memoBackup);

export function memoReportDetail(reportId: string): MemoReportDetail | undefined {
  return buildMemoReportDetail(memoBackup, reportId);
}