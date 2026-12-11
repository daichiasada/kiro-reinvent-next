import {
  buildLocationDayIndex,
  buildPhotoPoints,
  type LocationDay,
  type MapPhotoPoint,
  type PhotoPointResult,
} from '../../../../services/shared/location-history';
import { timelineDayKey } from '../../../../services/shared/timeline-view-model';
import { timelineBackup, timelineSupplement } from '../timeline/timeline-fixture';
import rawTimeline from '../../../../services/shared/fixtures/timeline.json';

/** GeoJSON-shaped offline map reference data (T-052). */
export interface MapFixture {
  bounds: { west: number; south: number; east: number; north: number };
  gridStep: number;
  geojson: {
    type: 'FeatureCollection';
    features: Array<{
      type: 'Feature';
      properties: { id: string; name: string };
      geometry: { type: 'Polygon'; coordinates: number[][][] };
    }>;
  };
}

const FALLBACK_MAP: MapFixture = {
  bounds: { west: -115.19, south: 36.105, east: -115.145, north: 36.145 },
  gridStep: 0.005,
  geojson: { type: 'FeatureCollection', features: [] },
};

const raw = rawTimeline as unknown as { timelineFixture?: { map?: MapFixture } };
export const mapFixture: MapFixture = raw.timelineFixture?.map ?? FALLBACK_MAP;

/**
 * T-052 map binding. It reuses the exact parsed backup and reference days as
 * the timeline, so the map and timeline always describe the same synthetic
 * records. No network, storage, device location, or user data is involved.
 */
export const locationDays: LocationDay[] = buildLocationDayIndex(
  timelineBackup.timeline.fixes,
  { extraDays: timelineSupplement.days },
);

/**
 * Test-only synthetic cap fixture. `?fixture=photo-cap` creates 520 visible
 * photos in memory so the 500-point cap and its note can be exercised without
 * bloating timeline.json or changing the owner timeline. It has no network,
 * storage, or user data.
 */
function capFixture(): PhotoPointResult {
  const base = Date.parse('2026-12-01T20:00:00Z');
  const all: MapPhotoPoint[] = Array.from({ length: 520 }, (_, index) => {
    const time = base + index * 60_000;
    return {
      id: `entry:cap-${index}`,
      entryId: `cap-${index}`,
      lat: 36.1215,
      lng: -115.1697,
      time,
      dayKey: timelineDayKey(time),
      source: 'takenPos' as const,
      alt: `合成キャップ写真 ${index}`,
      type: 'image/png',
    };
  }).sort((a, b) => b.time - a.time);
  return {
    points: all.slice(0, 500),
    total: all.length,
    cap: 500,
    capped: true,
  };
}

const isCapFixture =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('fixture') === 'photo-cap';

export const photoPointResult: PhotoPointResult = isCapFixture
  ? capFixture()
  : buildPhotoPoints(timelineBackup);
export const mapPhotoPoints: MapPhotoPoint[] = photoPointResult.points;
export const mapPhotoByEntryId = new Map(
  mapPhotoPoints.map((point) => [point.entryId, point] as const),
);
export { timelineBackup, timelineSupplement };