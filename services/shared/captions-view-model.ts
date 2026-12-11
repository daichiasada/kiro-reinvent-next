/**
 * Pure view-model for the saved captions screen (T-051 captions half).
 *
 * Input is a `BackupReadResult` from `backup-reader.ts` plus the same
 * synthetic reference supplement used by the timeline view-model. Caption
 * runs are the operation-log `captions` rows joined to their saved
 * `oplog.texts` line list. Photos are resolved from `data.photoIds` against
 * the normal photo entries; hidden/trashed rows are excluded.
 *
 * The module has no DOM, network, storage, AWS, or clock dependency and never
 * mutates the reader output. Time-matching helpers are exported separately so
 * the web view can keep photo and transcript selection in sync.
 */

import type {
  BackupReadResult,
  CaptionLine,
  CaptionSummary,
  CaptionsOpData,
} from './types.js';
import type { TimelineSessionInput, TimelineStatus } from './timeline-view-model.js';

export interface CaptionPhoto {
  /** Stable row id (`entry:<id>`), matching the timeline photo id. */
  id: string;
  /** Raw backup entry id, used by the fixture image resolver. */
  entryId: string;
  blobKey?: string;
  type: string;
  alt: string;
  caption?: string;
  at: number;
}

export interface CaptionRun {
  /** Stable row id (`op:<id>`), matching the timeline caption row id. */
  id: string;
  opId: string;
  start: number;
  end: number;
  durationMs: number;
  status: TimelineStatus;
  lineCount: number;
  photoCount: number;
  hasSummary: boolean;
  firstLine?: CaptionLine;
  lines: CaptionLine[];
  summary?: CaptionSummary;
  photos: CaptionPhoto[];
  /** Explicit fixture link from `timeline.overrides[].linkEvent`. */
  sessionId?: string;
  sessionTitle?: string;
}

export interface CaptionsViewModel {
  /** Newest run first. */
  runs: CaptionRun[];
}

export interface CaptionsSupplement {
  sessions?: TimelineSessionInput[];
}

/**
 * Return the index of the item whose `at` is closest to `time`.
 * Empty input returns -1; ties choose the earlier item.
 */
export function nearestIndexByTime<T extends { at: number }>(
  items: readonly T[],
  time: number,
): number {
  let best = -1;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let i = 0; i < items.length; i++) {
    const distance = Math.abs(items[i].at - time);
    if (distance < bestDistance) {
      best = i;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * Indices for the nearest line and its immediate neighbours. This is the
 * "lines around this photo's time" window used by the captions detail.
 * Out-of-range edges are clamped; empty input returns [].
 */
export function captionLineWindowAtTime(
  lines: readonly { at: number }[],
  time: number,
  radius = 1,
): number[] {
  const nearest = nearestIndexByTime(lines, time);
  if (nearest < 0) return [];
  const safeRadius = Math.max(0, Math.floor(radius));
  const start = Math.max(0, nearest - safeRadius);
  const end = Math.min(lines.length - 1, nearest + safeRadius);
  const out: number[] = [];
  for (let i = start; i <= end; i++) out.push(i);
  return out;
}

/** Index of the photo whose capture time is closest to `time` (or -1). */
export function nearestPhotoIndexAtTime(
  photos: readonly { at: number }[],
  time: number,
): number {
  return nearestIndexByTime(photos, time);
}

function photoCaption(entry: BackupReadResult['entries'][number]): CaptionPhoto {
  const caption = entry.caption?.trim() || undefined;
  return {
    id: `entry:${entry.id}`,
    entryId: entry.id,
    blobKey: entry.photo?.$blob,
    type: entry.photo?.type ?? 'image/jpeg',
    alt: caption || '写真',
    caption,
    at: entry.takenAt ?? entry.at,
  };
}

/**
 * Build saved caption runs from validated backup data. The reader result is
 * treated as immutable; every output object is new.
 */
export function buildCaptionsViewModel(
  backup: BackupReadResult,
  supplement: CaptionsSupplement = {},
): CaptionsViewModel {
  const overrides = new Map(backup.timeline.overrides.map((override) => [override.id, override]));
  const trashed = new Set(backup.trash.map((row) => row.id));
  const entries = new Map(backup.entries.map((entry) => [entry.id, entry]));
  const sessions = new Map((supplement.sessions ?? []).map((session) => [session.id, session]));

  const runs: CaptionRun[] = [];
  for (const op of backup.oplog.ops) {
    if (op.kind !== 'captions') continue;
    const override = overrides.get(`op:${op.id}`);
    if (override?.hidden) continue;

    const text = backup.oplog.texts.find((item) => item.id === op.id);
    const data = op.data as CaptionsOpData;
    const start = override?.start ?? op.at;
    const end = Math.max(override?.end ?? op.end ?? op.updatedAt, start);
    const lines = text ? text.lines.map((line) => ({ ...line })) : [];
    const summary = text?.summary
      ? {
          ...text.summary,
          points: [...text.summary.points],
          notes: [...text.summary.notes],
        }
      : undefined;

    const seen = new Set<string>();
    const photos: CaptionPhoto[] = [];
    for (const photoId of data.photoIds ?? []) {
      if (seen.has(photoId)) continue;
      seen.add(photoId);
      const entry = entries.get(photoId);
      if (!entry || entry.kind !== 'photo') continue;
      if (trashed.has(entry.id)) continue;
      const photoOverride = overrides.get(`entry:${entry.id}`);
      if (photoOverride?.hidden) continue;
      const timeOverride = photoOverride?.start;
      const photo = photoCaption(entry);
      if (timeOverride !== undefined) photo.at = timeOverride;
      photos.push(photo);
    }
    photos.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

    const sessionId = override?.linkEvent ?? undefined;
    const session = sessionId ? sessions.get(sessionId) : undefined;

    runs.push({
      id: `op:${op.id}`,
      opId: op.id,
      start,
      end,
      durationMs: Math.max(0, end - start),
      status: op.approx ? 'inferred' : 'confirmed',
      lineCount: lines.length || data.lines,
      photoCount: photos.length,
      hasSummary: summary !== undefined,
      firstLine: lines[0],
      lines,
      summary,
      photos,
      sessionId,
      sessionTitle: session ? session.titleJa || session.title : undefined,
    });
  }

  runs.sort((a, b) => b.start - a.start || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { runs };
}
