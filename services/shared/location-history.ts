/**
 * Pure location-history and photo-map helpers (T-052).
 *
 * The owner's location fixes are local data: they are not subject to the
 * 24-hour team-sharing window. This module groups fixes by Las Vegas calendar
 * day, finds the nearest fix for a photo time, and resolves map photo points
 * from a nearby fix (15 minutes) or the photo's own EXIF `takenPos`.
 *
 * The module has no DOM, network, storage, AWS, or clock dependency. It never
 * mutates the reader output. Hidden and trashed photos are excluded before
 * any position is resolved. The photo result is capped at 500 entries,
 * newest first, so the map cannot grow without bound.
 */

import type { BackupReadResult, GeoPoint, TimelineFix } from './types.js';
import {
  TIMELINE_TIME_ZONE,
  effectiveEntryTime,
  timelineDayKey,
  timelineDayLabel,
} from './timeline-view-model.ts';

export const LOCATION_TIME_ZONE = TIMELINE_TIME_ZONE;
export const PHOTO_FIX_MAX_DELTA_MS = 15 * 60_000;
export const PHOTO_POINT_CAP = 500;

export interface LocationDay {
  /** Las Vegas calendar day, YYYY-MM-DD. */
  key: string;
  label: string;
  fixCount: number;
  hasFixes: boolean;
  firstFix?: number;
  lastFix?: number;
}

export interface LocationDayOptions {
  /** Extra days to offer (for example an intentionally empty day). */
  extraDays?: readonly string[];
}

/**
 * Build the day selector for location history. Days with fixes are included
 * automatically; `extraDays` lets the UI offer a day that has no fixes so the
 * empty state is reachable. Days are sorted ascending.
 */
export function buildLocationDayIndex(
  fixes: readonly TimelineFix[],
  options: LocationDayOptions = {},
): LocationDay[] {
  const counts = new Map<string, { count: number; first: number; last: number }>();
  for (const fix of fixes) {
    if (!Number.isFinite(fix.ts)) continue;
    const key = timelineDayKey(fix.ts);
    const current = counts.get(key);
    if (current) {
      current.count += 1;
      current.first = Math.min(current.first, fix.ts);
      current.last = Math.max(current.last, fix.ts);
    } else {
      counts.set(key, { count: 1, first: fix.ts, last: fix.ts });
    }
  }

  const keys = new Set<string>(counts.keys());
  for (const day of options.extraDays ?? []) keys.add(day);

  return [...keys].sort().map((key) => {
    const entry = counts.get(key);
    return {
      key,
      label: timelineDayLabel(key),
      fixCount: entry?.count ?? 0,
      hasFixes: (entry?.count ?? 0) > 0,
      firstFix: entry?.first,
      lastFix: entry?.last,
    };
  });
}

/** Fixes for one Las Vegas day, oldest first with a stable id tie-break. */
export function fixesForDay(
  fixes: readonly TimelineFix[],
  dayKey: string,
): TimelineFix[] {
  return fixes
    .map((fix, index) => ({ fix, index }))
    .filter(({ fix }) => timelineDayKey(fix.ts) === dayKey)
    .sort((a, b) => a.fix.ts - b.fix.ts || a.index - b.index)
    .map(({ fix }) => ({ ...fix }));
}

/**
 * Nearest fix to `ts` within `maxDeltaMs` (15 minutes by default). A tie goes
 * to the earlier fix so the result is deterministic. Returns undefined when
 * no fix is close enough; callers must not widen the window silently.
 */
export function nearestFixWithin(
  fixes: readonly TimelineFix[],
  ts: number,
  maxDeltaMs: number = PHOTO_FIX_MAX_DELTA_MS,
): TimelineFix | undefined {
  let best: TimelineFix | undefined;
  let bestDelta = Number.POSITIVE_INFINITY;
  for (const fix of fixes) {
    if (!Number.isFinite(fix.ts)) continue;
    const delta = Math.abs(fix.ts - ts);
    if (delta > maxDeltaMs) continue;
    if (
      delta < bestDelta ||
      (delta === bestDelta && best !== undefined && fix.ts < best.ts)
    ) {
      best = fix;
      bestDelta = delta;
    }
  }
  return best ? { ...best } : undefined;
}

export type PhotoPointSource = 'fix' | 'takenPos';

export interface MapPhotoPoint {
  /** Stable row id (`entry:<id>`). */
  id: string;
  entryId: string;
  lat: number;
  lng: number;
  /** Effective photo time (manual > takenAt > at). */
  time: number;
  dayKey: string;
  source: PhotoPointSource;
  placeId?: string;
  caption?: string;
  alt: string;
  type: string;
}

export interface PhotoPointOptions {
  /** Maximum points returned, newest first. Defaults to 500. */
  cap?: number;
  /** Nearby-fix window. Defaults to 15 minutes. */
  maxFixDeltaMs?: number;
}

export interface PhotoPointResult {
  /** Capped, newest-first points. */
  points: MapPhotoPoint[];
  /** Number of positioned visible photos before the cap. */
  total: number;
  cap: number;
  /** True when `total` exceeded the cap and points were dropped. */
  capped: boolean;
}

function validPoint(point: GeoPoint | undefined): point is GeoPoint {
  return (
    !!point &&
    Number.isFinite(point.lat) &&
    Number.isFinite(point.lng) &&
    Math.abs(point.lat) <= 90 &&
    Math.abs(point.lng) <= 180
  );
}

/**
 * Resolve visible photo entries into map points. A nearby fix wins because it
 * is the owner's recorded track; EXIF `takenPos` is the fallback for photos
 * without a close fix. Photos with neither are omitted entirely. Hidden and
 * trashed entries never reach the map, even when they have coordinates.
 */
export function buildPhotoPoints(
  backup: BackupReadResult,
  options: PhotoPointOptions = {},
): PhotoPointResult {
  const cap = Math.max(0, Math.floor(options.cap ?? PHOTO_POINT_CAP));
  const maxFixDeltaMs = options.maxFixDeltaMs ?? PHOTO_FIX_MAX_DELTA_MS;
  const overrides = new Map(backup.timeline.overrides.map((override) => [override.id, override]));
  const trashed = new Set(backup.trash.map((row) => row.id));
  const positioned: MapPhotoPoint[] = [];

  for (const entry of backup.entries) {
    if (entry.kind !== 'photo' || trashed.has(entry.id)) continue;
    const override = overrides.get(`entry:${entry.id}`);
    if (override?.hidden) continue;

    const time = effectiveEntryTime(entry, override);
    const fix = nearestFixWithin(backup.timeline.fixes, time.start, maxFixDeltaMs);
    let lat: number;
    let lng: number;
    let source: PhotoPointSource;
    let placeId: string | undefined;

    if (fix) {
      lat = fix.lat;
      lng = fix.lng;
      source = 'fix';
      placeId = fix.placeId;
    } else if (validPoint(entry.takenPos)) {
      lat = entry.takenPos.lat;
      lng = entry.takenPos.lng;
      source = 'takenPos';
    } else {
      continue;
    }

    const caption = entry.caption?.trim() || undefined;
    positioned.push({
      id: `entry:${entry.id}`,
      entryId: entry.id,
      lat,
      lng,
      time: time.start,
      dayKey: timelineDayKey(time.start),
      source,
      placeId,
      caption,
      alt: caption || '写真',
      type: entry.photo?.type ?? 'image/jpeg',
    });
  }

  positioned.sort(
    (a, b) => b.time - a.time || (a.entryId < b.entryId ? -1 : a.entryId > b.entryId ? 1 : 0),
  );

  return {
    points: positioned.slice(0, cap),
    total: positioned.length,
    cap,
    capped: positioned.length > cap,
  };
}

export interface PhotoCluster {
  /** Stable cell id at this zoom level. */
  id: string;
  lat: number;
  lng: number;
  count: number;
  /** Member entry ids, in the input (newest-first) order. */
  pointIds: string[];
}

/**
 * Small deterministic grid clustering for the offline SVG map. It plays the
 * same role as MapLibre's GeoJSON cluster source: nearby points collapse into
 * one rendered circle, and the caller decides whether to zoom or open the
 * cluster. `cellSize` is in degrees; the UI derives it from the zoom level.
 */
export function clusterPhotoPoints(
  points: readonly MapPhotoPoint[],
  cellSize: number,
): PhotoCluster[] {
  if (!Number.isFinite(cellSize) || cellSize <= 0) {
    return points.map((point) => ({
      id: `point:${point.entryId}`,
      lat: point.lat,
      lng: point.lng,
      count: 1,
      pointIds: [point.entryId],
    }));
  }

  interface Bucket {
    latSum: number;
    lngSum: number;
    pointIds: string[];
  }
  const buckets = new Map<string, Bucket>();
  for (const point of points) {
    if (!Number.isFinite(point.lat) || !Number.isFinite(point.lng)) continue;
    const latCell = Math.floor(point.lat / cellSize);
    const lngCell = Math.floor(point.lng / cellSize);
    const key = `${latCell}:${lngCell}`;
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.latSum += point.lat;
      bucket.lngSum += point.lng;
      bucket.pointIds.push(point.entryId);
    } else {
      buckets.set(key, {
        latSum: point.lat,
        lngSum: point.lng,
        pointIds: [point.entryId],
      });
    }
  }

  return [...buckets.entries()]
    .map(([key, bucket]) => ({
      id: `cluster:${key}`,
      lat: bucket.latSum / bucket.pointIds.length,
      lng: bucket.lngSum / bucket.pointIds.length,
      count: bucket.pointIds.length,
      pointIds: bucket.pointIds,
    }))
    .sort((a, b) => b.count - a.count || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}