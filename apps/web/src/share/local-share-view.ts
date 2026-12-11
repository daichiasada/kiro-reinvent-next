/**
 * T-056 adapter from the published SnapshotDoc to the existing read-only
 * viewer model. Pure and read-only: no storage, network, owner service, or
 * edit capability. The /share/ bundle may import this file.
 */

import type { SnapshotDay } from '../../../../services/shared/share-doc';
import type {
  ShareCategories,
  ShareItem,
  ShareItemStatus,
  ShareSnapshot,
  ShareSummary,
} from '../../../../services/shared/types';
import type { PublishedShare } from './local-share-contract';

function statusFromLabel(label: string): ShareItemStatus {
  if (label === '予定') return 'planned';
  if (label === '推定') return 'inferred';
  return 'confirmed';
}

function baseItem(
  id: string,
  kind: ShareItem['kind'],
  start: number,
  end: number,
  title: string,
): ShareItem {
  return {
    id,
    kind,
    start: Number.isFinite(start) ? start : 0,
    end: Number.isFinite(end) ? end : Number.isFinite(start) ? start : 0,
    status: 'confirmed',
    title,
    evidence: [],
  };
}

function sessionItems(day: SnapshotDay): ShareItem[] {
  return day.sessions.map((session) => {
    const item = baseItem(session.id, 'session', session.start, session.end, session.title);
    item.status = statusFromLabel(session.status);
    item.session = {
      eventId: session.id,
      title: session.title,
      titleJa: session.titleJa,
      code: session.code,
      typeLabel: session.typeLabel ?? '',
      level: 0,
      levelLabel: session.level,
      trackId: '',
      trackJa: session.track ?? '',
      room: session.room ?? '',
    };
    return item;
  });
}

function memoItems(day: SnapshotDay): ShareItem[] {
  return day.memos.map((memo) => {
    const item = baseItem(memo.id, 'memo', memo.at, memo.at, memo.title);
    if (memo.text) item.text = memo.text;
    return item;
  });
}

function photoItems(day: SnapshotDay, photos: Record<string, string>): ShareItem[] {
  return day.photos.map((photo) => {
    const item = baseItem(photo.id, 'photo', photo.at, photo.at, photo.title);
    if (photo.caption) item.text = photo.caption;
    const src = photos[photo.id];
    if (src) item.photo = src;
    return item;
  });
}

function placeItems(day: SnapshotDay): ShareItem[] {
  return day.places.map((place) => {
    const item = baseItem(place.id, place.kind, place.start, place.end, place.name);
    item.placeName = place.name;
    return item;
  });
}

function summaryItems(day: SnapshotDay): ShareSummary[] {
  return day.summaries.map((summary) => ({
    id: summary.id,
    at: summary.at,
    sessionId: summary.sessionId,
    place: summary.place,
    overview: summary.overview,
    points: [...summary.points],
    notes: [...summary.notes],
  }));
}

/**
 * The viewer already renders the old ShareSnapshot shape. Reusing it keeps a
 * single read-only rendering path for old fixture links and new local shares.
 * Extras (caption full text / conversations) stay on the SnapshotDoc and are
 * rendered by ShareApp from the local record.
 */
export function publishedShareToSnapshot(share: PublishedShare): ShareSnapshot {
  const items: ShareItem[] = [];
  const summaries: ShareSummary[] = [];
  for (const day of share.doc.days) {
    items.push(
      ...sessionItems(day),
      ...memoItems(day),
      ...photoItems(day, share.photos),
      ...placeItems(day),
    );
    summaries.push(...summaryItems(day));
  }
  const categories: ShareCategories = { ...share.doc.categories };
  return {
    schema: 'retranslate-timeline-export',
    version: 2,
    exportedAt: share.doc.publishedAt,
    timezone: share.doc.timezone,
    items,
    photos: { ...share.photos },
    metadata: {
      title: share.doc.title,
      description: share.doc.description,
      publishedAt: share.doc.publishedAt,
      period: share.doc.period,
      categories,
      summaries,
      index: [],
    },
    reference: null,
    source: 'v2',
  };
}

/** Caption/conversation extras that exist only on the new SnapshotDoc. */
export function publishedShareDay(share: PublishedShare, day: string): SnapshotDay | undefined {
  return share.doc.days.find((entry) => entry.date === day);
}